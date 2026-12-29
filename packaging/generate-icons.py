#!/usr/bin/env python3
"""Regenerate icon/splash PNGs at build time (repo ships text only).

Draws Issa's custom blue/white round emblem (no official logos) on a dark
blue background at every size iOS/Android/PWA expect.
Needs: pip install pillow
Usage: python3 packaging/generate-icons.py [--force]
"""
import math, os, sys
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TARGETS = {
    "icons/icon-192.png": (192, 192), "icons/icon-512.png": (512, 512),
    "packaging/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png": (1024, 1024),
    "packaging/ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732.png": (2732, 2732),
    "packaging/ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732-1.png": (2732, 2732),
    "packaging/ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732-2.png": (2732, 2732),
}
for dpi, land, port, icon, fg in [
        ("mdpi", (480, 320), (320, 480), 48, 108), ("hdpi", (800, 480), (480, 800), 72, 162),
        ("xhdpi", (1280, 720), (720, 1280), 96, 216), ("xxhdpi", (1600, 960), (960, 1600), 144, 324),
        ("xxxhdpi", (1920, 1280), (1280, 1920), 192, 432)]:
    base = f"packaging/android/app/src/main/res"
    TARGETS[f"{base}/drawable-land-{dpi}/splash.png"] = land
    TARGETS[f"{base}/drawable-port-{dpi}/splash.png"] = port
    TARGETS[f"{base}/mipmap-{dpi}/ic_launcher.png"] = (icon, icon)
    TARGETS[f"{base}/mipmap-{dpi}/ic_launcher_round.png"] = (icon, icon)
    TARGETS[f"{base}/mipmap-{dpi}/ic_launcher_foreground.png"] = (fg, fg)
TARGETS["packaging/android/app/src/main/res/drawable/splash.png"] = (480, 320)

def emblem(size):
    """Custom blue/white round emblem: blue ring, white inner, blue quarters."""
    s = size
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.ellipse([0, 0, s - 1, s - 1], fill=(10, 60, 160, 255))          # blue outer ring
    m = s * 0.07
    d.ellipse([m, m, s - m, s - m], fill=(245, 248, 255, 255))        # white ring
    m2 = s * 0.16
    d.ellipse([m2, m2, s - m2, s - m2], fill=(20, 90, 210, 255))      # blue field
    # white cross wedges (custom emblem, not a copy of any official logo)
    cx = cy = s / 2
    r = s / 2 - m2
    for a0 in (45, 225):
        pts = [(cx, cy)]
        for a in range(a0, a0 + 91, 3):
            pts.append((cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a))))
        d.polygon(pts, fill=(245, 248, 255, 255))
    d.ellipse([cx - s * 0.05, cy - s * 0.05, cx + s * 0.05, cy + s * 0.05], fill=(10, 60, 160, 255))
    return img

def render(w, h, splash):
    img = Image.new("RGB", (w, h), (8, 18, 40))                        # dark blue
    d = ImageDraw.Draw(img)
    for i in range(h):                                                 # vertical glow gradient
        t = i / max(h - 1, 1)
        d.line([(0, i), (w, i)], fill=(int(8 + 10 * t), int(18 + 22 * t), int(40 + 45 * t)))
    es = int(min(w, h) * (0.42 if splash else 0.86))
    em = emblem(es)
    img.paste(em, ((w - es) // 2, (h - es) // 2), em)
    return img

force = "--force" in sys.argv
made = skipped = 0
for rel, (w, h) in TARGETS.items():
    dest = os.path.join(ROOT, rel)
    if not force and os.path.exists(dest) and os.path.getsize(dest) > 500:
        skipped += 1
        continue
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    render(w, h, splash="splash" in rel).save(dest, "PNG")
    made += 1
from pathlib import Path
ico = Path(ROOT) / "packaging/build/icon.ico"
if force or not ico.exists():
    ico.parent.mkdir(parents=True, exist_ok=True)
    render(256, 256, splash=False).save(ico, "ICO", sizes=[(16,16),(32,32),(48,48),(64,64),(128,128),(256,256)])
    made += 1
print(f"generate-icons done: {made} written, {skipped} already present")
