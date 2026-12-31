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
    "packaging/native/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png": (1024, 1024),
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
    """New icon shape: neon steering wheel + road + custom blue/white center."""
    s=size; img=Image.new("RGBA",(s,s),(0,0,0,0)); d=ImageDraw.Draw(img)
    cx=cy=s/2; R=s*0.46
    # road trapezoid at bottom
    d.polygon([(cx-s*0.34,s*0.98),(cx-s*0.10,s*0.62),(cx+s*0.10,s*0.62),(cx+s*0.34,s*0.98)],fill=(15,23,42,255))
    for i in range(3):
        y0=s*(0.68+i*0.11); d.polygon([(cx-s*0.015,y0),(cx+s*0.015,y0),(cx+s*0.03,y0+s*0.06),(cx-s*0.03,y0+s*0.06)],fill=(250,204,21,255))
    # steering wheel rim (thick neon ring)
    w=max(3,int(s*0.075))
    d.ellipse([cx-R,cy-R*0.92,cx+R,cy+R*0.92],outline=(37,99,235,255),width=w)
    d.ellipse([cx-R+w,cy-R*0.92+w,cx+R-w,cy+R*0.92-w],outline=(147,197,253,255),width=max(2,w//3))
    # spokes
    for ang in (180,0,90):
        x2=cx+(R-w)*math.cos(math.radians(ang)); y2=cy+(R*0.92-w)*math.sin(math.radians(ang))
        d.line([cx,cy,x2,y2],fill=(226,232,240,255),width=max(3,int(s*0.045)))
    # custom blue/white hub emblem
    hr=s*0.17
    d.ellipse([cx-hr,cy-hr,cx+hr,cy+hr],fill=(245,248,255,255),outline=(192,198,206,255),width=max(2,int(s*0.02)))
    for a0 in (0,180):
        pts=[(cx,cy)]+[(cx+hr*0.86*math.cos(math.radians(a)),cy+hr*0.86*math.sin(math.radians(a))) for a in range(a0,a0+91,3)]
        d.polygon(pts,fill=(37,99,235,255))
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
