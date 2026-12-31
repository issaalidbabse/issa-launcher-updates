import UIKit
import WebKit

// Minimal native shell for Issa's car game. No Capacitor, no Cordova, no pods,
// no embedded frameworks: one Swift binary + the www folder as resources.
// The game is served over a custom scheme (issa://app/...) so fetch/XHR,
// media range requests and localStorage behave like a real origin instead of
// file:// (where fetch fails and audio seeking breaks).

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

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else {
            task.didFailWithError(URLError(.badURL)); return
        }
        var rel = url.path
        if rel.hasPrefix("/") { rel.removeFirst() }
        if rel.isEmpty { rel = "index.html" }
        rel = rel.removingPercentEncoding ?? rel
        // Block path traversal outside the www root.
        let file = root.appendingPathComponent(rel).standardizedFileURL
        guard file.path.hasPrefix(root.standardizedFileURL.path),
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
        // Stream in 256 KB chunks so a 4K texture / WAV never sits whole in RAM.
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

final class GameViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private var webView: WKWebView!
    private var reloads = 0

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
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(root: www), forURLScheme: "issa")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()
        let prefs = WKWebpagePreferences()
        prefs.allowsContentJavaScript = true
        config.defaultWebpagePreferences = prefs

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.bounces = false
        if #available(iOS 16.4, *) { webView.isInspectable = false }
        view.addSubview(webView)
        loadGame()
    }

    private func loadGame() {
        if let url = URL(string: "issa://app/index.html") {
            webView.load(URLRequest(url: url))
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

    // If iOS kills the web content process (memory), reload instead of
    // leaving a dead black screen; cap retries so it cannot loop forever.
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

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = GameViewController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }

    func application(_ application: UIApplication,
                     supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        [.landscapeLeft, .landscapeRight]
    }
}
