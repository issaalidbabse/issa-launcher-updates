import UIKit
import WebKit
import CryptoKit

// Minimal native shell for Issa's car game, SPLIT delivery:
// the IPA is small (game code + audio only). On first launch the full
// realistic textures (Poly Haven CC0, listed in www/assets-manifest.json)
// download with a native loading bar into Application Support and are
// cached; later launches go straight to the game. 2.7GB single bundles
// black-screened on Issa's iPhone, so textures arrive by download instead.
// The game is served over issa://app/... ; assets/* resolves cache-first,
// then the bundled www folder.

struct Manifest: Decodable {
    struct Entry: Decodable {
        let local: String
        let slug: String
        let keys: [String]
        let res: String
        let fmt: String
    }
    let files: [Entry]
}

struct RemoteFile {
    let local: String
    let url: URL
    let size: Int64
    let md5: String?
}

enum AssetStore {
    static var cacheDir: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("IssaCarGame/assets", isDirectory: true)
    }
    static var markerURL: URL {
        cacheDir.deletingLastPathComponent().appendingPathComponent("assets-complete.json")
    }
    static func isComplete(manifestCount: Int) -> Bool {
        guard let data = try? Data(contentsOf: markerURL),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let count = obj["count"] as? Int, count == manifestCount else { return false }
        return true
    }
}

final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    private let root: URL
    private var stopped = Set<ObjectIdentifier>()

    init(root: URL) { self.root = root }

    private func mime(_ ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json", "webmanifest": return "application/json; charset=utf-8"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "gif": return "image/gif"
        case "svg": return "image/svg+xml"
        case "wav": return "audio/wav"
        case "mp3": return "audio/mpeg"
        case "m4a": return "audio/mp4"
        case "ogg": return "audio/ogg"
        case "mp4": return "video/mp4"
        case "hdr": return "application/octet-stream"
        case "txt": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }

    private func resolve(_ rel: String) -> URL? {
        // Downloaded textures live in the cache: assets/<name> -> cache/<name>.
        if rel.hasPrefix("assets/") {
            let name = String(rel.dropFirst("assets/".count))
            if !name.contains("/") {
                let cached = AssetStore.cacheDir.appendingPathComponent(name).standardizedFileURL
                if cached.path.hasPrefix(AssetStore.cacheDir.standardizedFileURL.path),
                   FileManager.default.fileExists(atPath: cached.path) {
                    return cached
                }
            }
        }
        let file = root.appendingPathComponent(rel).standardizedFileURL
        guard file.path.hasPrefix(root.standardizedFileURL.path),
              FileManager.default.fileExists(atPath: file.path) else { return nil }
        return file
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else {
            task.didFailWithError(URLError(.badURL)); return
        }
        var rel = url.path
        if rel.hasPrefix("/") { rel.removeFirst() }
        if rel.isEmpty { rel = "index.html" }
        rel = rel.removingPercentEncoding ?? rel
        guard let file = resolve(rel),
              let handle = try? FileHandle(forReadingFrom: file) else {
            let resp = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1",
                                       headerFields: ["Content-Type": "text/plain"])!
            task.didReceive(resp)
            task.didReceive(Data("not found".utf8))
            task.didFinish()
            return
        }
        let size = (try? handle.seekToEnd()) ?? 0
        var start: UInt64 = 0
        var end: UInt64 = size > 0 ? size - 1 : 0
        var status = 200
        if let range = task.request.value(forHTTPHeaderField: "Range"),
           range.hasPrefix("bytes="), size > 0 {
            let parts = range.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false)
            if parts.count == 2 {
                if let s = UInt64(parts[0]) { start = min(s, size - 1) }
                if let e = UInt64(parts[1]) { end = min(e, size - 1) }
                if parts[0].isEmpty, let suffix = UInt64(parts[1]), suffix > 0 {
                    start = size > suffix ? size - suffix : 0
                    end = size - 1
                }
                status = 206
            }
        }
        let length = size == 0 ? 0 : (end - start + 1)
        var headers = [
            "Content-Type": mime(file.pathExtension),
            "Content-Length": "\(length)",
            "Accept-Ranges": "bytes",
            "Cache-Control": "no-cache",
        ]
        if status == 206 {
            headers["Content-Range"] = "bytes \(start)-\(end)/\(size)"
        }
        let resp = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1",
                                   headerFields: headers)!
        task.didReceive(resp)
        try? handle.seek(toOffset: start)
        var remaining = length
        let id = ObjectIdentifier(task as AnyObject)
        while remaining > 0 {
            if stopped.contains(id) { stopped.remove(id); try? handle.close(); return }
            let chunk = handle.readData(ofLength: Int(min(UInt64(262_144), remaining)))
            if chunk.isEmpty { break }
            task.didReceive(chunk)
            remaining -= UInt64(chunk.count)
        }
        try? handle.close()
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        stopped.insert(ObjectIdentifier(task as AnyObject))
    }
}

// Downloads every manifest texture from Poly Haven, verifying size + MD5.
// Resumable: files already cached at the right size are skipped, so a
// retry after a network drop continues where it stopped.
final class AssetDownloader {
    var onProgress: ((Double, Int64, Int64) -> Void)? // fraction, doneBytes, totalBytes
    var onDone: ((Bool, String?) -> Void)?
    private let session: URLSession
    private let queue = OperationQueue()

    init() {
        let cfg = URLSessionConfiguration.default
        cfg.httpMaximumConnectionsPerHost = 4
        cfg.timeoutIntervalForRequest = 60
        cfg.timeoutIntervalForResource = 3600
        session = URLSession(configuration: cfg)
        queue.maxConcurrentOperationCount = 4
    }

    func start(manifest: Manifest) {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            self?.run(manifest: manifest)
        }
    }

    private func fetchJSON(_ url: URL) -> [String: Any]? {
        var req = URLRequest(url: url)
        req.setValue("IssaCarGame-asset-fetch/1.0 (Issa car game iOS; CC0 Poly Haven textures)",
                     forHTTPHeaderField: "User-Agent")
        let sem = DispatchSemaphore(value: 0)
        var result: [String: Any]?
        session.dataTask(with: req) { data, resp, _ in
            if let data = data, (resp as? HTTPURLResponse)?.statusCode == 200 {
                result = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            }
            sem.signal()
        }.resume()
        sem.wait()
        return result
    }

    private func run(manifest: Manifest) {
        let fm = FileManager.default
        try? fm.createDirectory(at: AssetStore.cacheDir, withIntermediateDirectories: true)
        // Resolve every entry to a concrete URL/size/md5 via the Poly Haven API.
        var trees: [String: [String: Any]] = [:]
        var remotes: [RemoteFile] = []
        for entry in manifest.files {
            if trees[entry.slug] == nil {
                guard let tree = fetchJSON(URL(string: "https://api.polyhaven.com/files/" + entry.slug)!) else {
                    finish(false, "ما قدرنا نوصل لخادم الخامات. تأكد من النت وحاول مرة ثانية.")
                    return
                }
                trees[entry.slug] = tree
            }
            var found: [String: Any]?
            for key in entry.keys {
                if let byRes = trees[entry.slug]?[key] as? [String: Any],
                   let byFmt = byRes[entry.res] as? [String: Any],
                   let e = byFmt[entry.fmt] as? [String: Any] { found = e; break }
            }
            guard let e = found, let urlStr = e["url"] as? String, let url = URL(string: urlStr) else {
                finish(false, "خامة ناقصة من المصدر: \(entry.local)")
                return
            }
            let size = (e["size"] as? NSNumber)?.int64Value ?? 0
            remotes.append(RemoteFile(local: entry.local, url: url, size: size, md5: e["md5"] as? String))
        }
        let total = remotes.reduce(Int64(0)) { $0 + $1.size }
        var doneBytes: Int64 = 0
        var failures: [String] = []
        let lock = NSLock()
        func report() {
            lock.lock(); let d = doneBytes; lock.unlock()
            let frac = total > 0 ? Double(d) / Double(total) : 1
            DispatchQueue.main.async { [weak self] in self?.onProgress?(frac, d, total) }
        }
        report()
        for remote in remotes {
            queue.addOperation { [weak self] in
                guard let self = self else { return }
                let dest = AssetStore.cacheDir.appendingPathComponent(remote.local)
                if let attrs = try? fm.attributesOfItem(atPath: dest.path),
                   let sz = (attrs[.size] as? NSNumber)?.int64Value, sz == remote.size, remote.size > 0 {
                    lock.lock(); doneBytes += remote.size; lock.unlock(); report(); return
                }
                var ok = false
                for _ in 0..<3 where !ok {
                    ok = self.downloadOne(remote, to: dest)
                }
                lock.lock()
                if ok { doneBytes += remote.size } else { failures.append(remote.local) }
                lock.unlock()
                report()
            }
        }
        queue.waitUntilAllOperationsAreFinished()
        if failures.isEmpty {
            let marker: [String: Any] = ["count": manifest.files.count, "bytes": total]
            if let data = try? JSONSerialization.data(withJSONObject: marker) {
                try? data.write(to: AssetStore.markerURL)
            }
            finish(true, nil)
        } else {
            finish(false, "في \(failures.count) ملفات ما نزلت. تأكد من النت واضغط حاول مرة ثانية، بيكمل من وين وقف.")
        }
    }

    private func downloadOne(_ remote: RemoteFile, to dest: URL) -> Bool {
        var req = URLRequest(url: remote.url)
        req.setValue("IssaCarGame-asset-fetch/1.0 (Issa car game iOS; CC0 Poly Haven textures)",
                     forHTTPHeaderField: "User-Agent")
        let sem = DispatchSemaphore(value: 0)
        var ok = false
        let tmp = dest.appendingPathExtension("part")
        session.downloadTask(with: req) { location, resp, _ in
            defer { sem.signal() }
            guard let location = location,
                  (resp as? HTTPURLResponse)?.statusCode == 200 else { return }
            let fm = FileManager.default
            try? fm.removeItem(at: tmp)
            guard (try? fm.moveItem(at: location, to: tmp)) != nil else { return }
            // Verify size + MD5 before accepting into the cache.
            if remote.size > 0,
               let attrs = try? fm.attributesOfItem(atPath: tmp.path),
               (attrs[.size] as? NSNumber)?.int64Value != remote.size {
                try? fm.removeItem(at: tmp); return
            }
            if let expected = remote.md5 {
                // Stream the hash in 1 MB chunks: loading a whole 4K/HDR
                // texture into memory (x4 concurrent downloads) could get
                // first launch killed for memory during the download bar.
                guard let fh = try? FileHandle(forReadingFrom: tmp) else {
                    try? fm.removeItem(at: tmp); return
                }
                var hasher = Insecure.MD5()
                while true {
                    let chunk = fh.readData(ofLength: 1_048_576)
                    if chunk.isEmpty { break }
                    hasher.update(data: chunk)
                }
                try? fh.close()
                let hex = hasher.finalize().map { String(format: "%02x", $0) }.joined()
                if hex != expected.lowercased() { try? fm.removeItem(at: tmp); return }
            }
            try? fm.removeItem(at: dest)
            ok = (try? fm.moveItem(at: tmp, to: dest)) != nil
        }.resume()
        sem.wait()
        return ok
    }

    private func finish(_ ok: Bool, _ message: String?) {
        DispatchQueue.main.async { [weak self] in self?.onDone?(ok, message) }
    }
}

final class GameViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private var webView: WKWebView?
    private var reloads = 0
    private var downloader: AssetDownloader?
    private let titleLabel = UILabel()
    private let statusLabel = UILabel()
    private let progressView = UIProgressView(progressViewStyle: .default)
    private let retryButton = UIButton(type: .system)

    override var prefersStatusBarHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
        [.landscapeLeft, .landscapeRight]
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.04, green: 0.06, blue: 0.13, alpha: 1)
        guard let www = Bundle.main.url(forResource: "www", withExtension: nil) else {
            showFatal("ملفات اللعبة مش موجودة داخل التطبيق")
            return
        }
        // If textures are already cached, go straight to the game.
        if let manifest = loadManifest(www: www), AssetStore.isComplete(manifestCount: manifest.files.count) {
            startGame(www: www)
        } else if let manifest = loadManifest(www: www) {
            showDownloadUI()
            beginDownload(manifest: manifest, www: www)
        } else {
            startGame(www: www) // no manifest (full bundle): textures are inside
        }
    }

    private func loadManifest(www: URL) -> Manifest? {
        let url = www.appendingPathComponent("assets-manifest.json")
        guard let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(Manifest.self, from: data)
    }

    private func showDownloadUI() {
        titleLabel.text = "🚗 لعبة عيسى للسيارات"
        titleLabel.textColor = .white
        titleLabel.font = .systemFont(ofSize: 30, weight: .heavy)
        titleLabel.textAlignment = .center
        statusLabel.text = "أول مرة بس: بننزّل الخامات الواقعية… خليك على الواي فاي"
        statusLabel.textColor = UIColor(white: 0.85, alpha: 1)
        statusLabel.font = .systemFont(ofSize: 17)
        statusLabel.textAlignment = .center
        statusLabel.numberOfLines = 0
        progressView.progressTintColor = UIColor(red: 0.13, green: 0.77, blue: 0.37, alpha: 1)
        progressView.trackTintColor = UIColor(red: 0.12, green: 0.16, blue: 0.27, alpha: 1)
        retryButton.setTitle("حاول مرة ثانية", for: .normal)
        retryButton.titleLabel?.font = .systemFont(ofSize: 20, weight: .bold)
        retryButton.isHidden = true
        retryButton.addTarget(self, action: #selector(retryTapped), for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [titleLabel, statusLabel, progressView, retryButton])
        stack.axis = .vertical
        stack.spacing = 18
        stack.alignment = .center
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            stack.widthAnchor.constraint(equalTo: view.widthAnchor, multiplier: 0.7),
            progressView.widthAnchor.constraint(equalTo: stack.widthAnchor),
            progressView.heightAnchor.constraint(equalToConstant: 16),
        ])
    }

    private var pendingManifest: Manifest?
    private var pendingWWW: URL?

    private func beginDownload(manifest: Manifest, www: URL) {
        pendingManifest = manifest
        pendingWWW = www
        retryButton.isHidden = true
        let dl = AssetDownloader()
        downloader = dl
        dl.onProgress = { [weak self] frac, done, total in
            guard let self = self else { return }
            self.progressView.setProgress(Float(frac), animated: true)
            let pct = Int((frac * 100).rounded())
            let doneMB = Double(done) / 1_048_576
            let totalMB = Double(total) / 1_048_576
            self.statusLabel.text = "بننزّل الخامات الواقعية… \(pct)%  (\(Int(doneMB)) من \(Int(totalMB)) ميجا)\nأول مرة بس، بعدها بتفتح على طول"
        }
        dl.onDone = { [weak self] ok, message in
            guard let self = self else { return }
            if ok {
                self.statusLabel.text = "خلصنا 💙 بنفتح اللعبة…"
                self.startGame(www: www)
            } else {
                self.statusLabel.text = message ?? "صار خطأ بالتنزيل"
                self.retryButton.isHidden = false
            }
        }
        dl.start(manifest: manifest)
    }

    @objc private func retryTapped() {
        guard let manifest = pendingManifest, let www = pendingWWW else { return }
        statusLabel.text = "بنكمّل التنزيل من وين وقفنا…"
        beginDownload(manifest: manifest, www: www)
    }

    private func startGame(www: URL) {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(root: www), forURLScheme: "issa")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()
        let prefs = WKWebpagePreferences()
        prefs.allowsContentJavaScript = true
        config.defaultWebpagePreferences = prefs

        let wv = WKWebView(frame: view.bounds, configuration: config)
        wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        wv.navigationDelegate = self
        wv.uiDelegate = self
        wv.isOpaque = false
        wv.backgroundColor = view.backgroundColor
        wv.scrollView.isScrollEnabled = false
        wv.scrollView.bounces = false
        if #available(iOS 16.4, *) { wv.isInspectable = false }
        view.addSubview(wv)
        webView = wv
        loadGame()
    }

    private func loadGame() {
        if let url = URL(string: "issa://app/index.html") {
            webView?.load(URLRequest(url: url))
        }
    }

    private func showFatal(_ message: String) {
        let label = UILabel(frame: view.bounds)
        label.text = message
        label.textColor = .white
        label.textAlignment = .center
        label.numberOfLines = 0
        label.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(label)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        reloads += 1
        if reloads <= 3 { loadGame() }
    }

    func webView(_ webView: WKWebView,
                 requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo,
                 type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.grant)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "تمام", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "إيه", style: .default) { _ in completionHandler(true) })
        alert.addAction(UIAlertAction(title: "لا", style: .cancel) { _ in completionHandler(false) })
        present(alert, animated: true)
    }
}

// iOS 27 / Xcode 27 SDK: apps built with the latest SDK MUST adopt the
// UIScene life cycle or UIKit asserts at launch
// (_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption) and the
// app black-screens/closes instantly, before didFinishLaunching runs.
// That was the root cause of every IssaCarGame IPA failing on Issa's
// iPhone while IssaLink (which has a scene manifest) worked.
// Fix: scene manifest in Info.plist + this SceneDelegate owns the window.
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene,
               willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = GameViewController()
        window.makeKeyAndVisible()
        self.window = window
    }
}

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        true
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }

    func application(_ application: UIApplication,
                     supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        [.landscapeLeft, .landscapeRight]
    }
}
