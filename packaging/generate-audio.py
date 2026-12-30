#!/usr/bin/env python3
"""Regenerate the game's original synthesized audio at build time.

The git repo ships text only, so Codemagic runs this before preflight:
5 engine loops + exhaust pops as WAV (seamless loops), 4 radio tracks
converted to AAC .m4a (iOS-native) via afconvert (macOS) or ffmpeg.
No samples, no copyrighted audio. Needs: pip install numpy scipy
Usage: python3 packaging/generate-audio.py [--force]
"""
import os, shutil, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO = os.path.join(ROOT, "assets", "audio")
OUTPUTS = ["engine_sedan.wav", "engine_v8.wav", "engine_sport.wav",
           "engine_diesel.wav", "engine_ev.wav", "engine_hatch.wav",
           "engine_suv.wav", "engine_super.wav", "exhaust_pops.wav",
           "radio_fm.m4a", "radio_tarab.m4a", "radio_street.m4a", "radio_night.m4a"]

# Sampled packs from steps 246-251 (road/wind, rain/storm/thunder, tire,
# crash, cabin, ambience): 18 more WAVs index.html references. Generate
# any missing ones first, or a fresh Codemagic checkout fails preflight.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib.util as _ilu
_spec = _ilu.spec_from_file_location(
    "generate_audio_packs",
    os.path.join(os.path.dirname(os.path.abspath(__file__)),
                 "generate-audio-packs.py"))
_packs = _ilu.module_from_spec(_spec)
_spec.loader.exec_module(_packs)
_packs.generate_missing(ROOT, force="--force" in sys.argv)
if "--force" not in sys.argv and all(
        os.path.exists(os.path.join(AUDIO, f)) and os.path.getsize(os.path.join(AUDIO, f)) > 10000
        for f in OUTPUTS):
    print("generate-audio: all 13 engine/radio files already present, skipping")
    sys.exit(0)

import json, math, os, struct, wave
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # game root (parent of packaging/)
AUDIO = os.path.join(ROOT, "assets", "audio")
os.makedirs(AUDIO, exist_ok=True)
SR = 44100
rng = np.random.default_rng(20261229)

def write_wav(name, stereo):
    stereo = np.clip(stereo, -0.98, 0.98)
    data = (stereo * 32767).astype(np.int16)
    path = os.path.join(AUDIO, name)
    with wave.open(path, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(data.tobytes())
    return os.path.getsize(path)

def loopify(x, fade=0.6):
    n = int(fade * SR)
    t = np.linspace(0, 1, n)[:, None]
    x = x.copy()
    x[:n] = x[:n] * t + x[-n:] * (1 - t)
    return x[:-n]

def lowpass(x, alpha):
    y = np.empty_like(x); acc = 0.0
    # simple one-pole, vectorized in chunks via cumulative trick is unstable; use lfilter-free loop in blocks
    from scipy.signal import lfilter
    return lfilter([alpha], [1, -(1 - alpha)], x, axis=0)

def engine_loop(base, harmonics, noise_amt, dur=8.0, pulse=0.55, rough=0.0, whine=0.0):
    t = np.arange(int(dur * SR)) / SR
    # slight rpm wander, periodic over the loop
    wander = 1 + 0.012 * np.sin(2 * np.pi * t / dur * 3) + 0.006 * np.sin(2 * np.pi * t / dur * 7)
    phase = 2 * np.pi * base * np.cumsum(wander) / SR
    sig = np.zeros_like(t)
    for i, amp in enumerate(harmonics, start=1):
        sig += amp * np.sin(i * phase + (0.3 if i % 2 else 0.0))
    # firing pulses: amplitude modulation at base rate
    am = 1 - pulse + pulse * (0.5 + 0.5 * np.sin(phase - np.pi / 2)) ** 2
    sig *= am
    if rough:
        sig *= 1 + rough * np.sin(phase / 2) * np.sin(2 * np.pi * 13.7 * t)
    if whine:
        sig += whine * np.sin(6 * phase) + whine * 0.6 * np.sin(9.02 * phase)
    noise = rng.standard_normal(len(t))
    noise = lowpass(noise[:, None], 0.08)[:, 0]
    noise *= (0.6 + 0.4 * np.sin(phase)) * noise_amt
    mono = sig + noise
    mono = lowpass(mono[:, None], 0.35)[:, 0]
    # stereo: right channel slightly delayed/detuned copy
    right = np.roll(mono, 37) * 0.96
    stereo = np.stack([mono, right], axis=1)
    stereo *= 0.72 / max(1e-6, np.abs(stereo).max())
    return loopify(stereo)

def ev_loop(dur=8.0):
    t = np.arange(int(dur * SR)) / SR
    base = 220.0
    phase = 2 * np.pi * base * t
    sig = 0.5*np.sin(phase) + 0.28*np.sin(2*phase) + 0.16*np.sin(3.01*phase) + 0.08*np.sin(5*phase)
    sig *= 0.85 + 0.15*np.sin(2*np.pi*t/dur*2)
    noise = lowpass(rng.standard_normal(len(t))[:, None], 0.25)[:, 0] * 0.05
    mono = sig + noise
    stereo = np.stack([mono, np.roll(mono, 53)*0.97], axis=1)
    stereo *= 0.6 / np.abs(stereo).max()
    return loopify(stereo)

def pops(dur=3.0):
    n = int(dur * SR); out = np.zeros((n, 2))
    times = [0.05, 0.22, 0.34, 0.62, 0.78, 1.15, 1.32, 1.7, 2.05, 2.2, 2.55]
    for i, t0 in enumerate(times):
        s = int(t0 * SR); L = int(0.14 * SR)
        tt = np.arange(L) / SR
        burst = rng.standard_normal(L) * np.exp(-tt * 55)
        thump = np.sin(2*np.pi*(150-60*tt)*tt) * np.exp(-tt*30) * 0.9
        sig = lowpass((burst*0.8+thump)[:, None], 0.5)[:, 0]
        amp = 0.65 + 0.35 * ((i * 37) % 10) / 10
        out[s:s+L, 0] += sig * amp
        out[s:s+L, 1] += np.roll(sig, 21) * amp * 0.92
    out *= 0.9 / np.abs(out).max()
    return out

# ---------- radio tracks (original compositions) ----------
def note(freq, dur, kind="pluck", amp=0.3):
    t = np.arange(int(dur * SR)) / SR
    if kind == "pluck":
        sig = np.sin(2*np.pi*freq*t) + 0.5*np.sin(4*np.pi*freq*t) + 0.22*np.sin(6*np.pi*freq*t)
        sig *= np.exp(-t * 4.5)
    elif kind == "piano":
        sig = np.sin(2*np.pi*freq*t) + 0.4*np.sin(4*np.pi*freq*t)*np.exp(-t*6) + 0.15*np.sin(6*np.pi*freq*t)*np.exp(-t*9)
        sig *= np.exp(-t * 2.2)
    elif kind == "bass":
        sig = np.sin(2*np.pi*freq*t) + 0.25*np.sin(4*np.pi*freq*t)
        sig *= np.minimum(1, t*40) * np.exp(-t * 3)
    elif kind == "lead":
        sig = np.sin(2*np.pi*freq*t) + 0.3*np.sin(4*np.pi*freq*t)
        sig *= np.minimum(1, t*25) * np.exp(-t * 1.6)
    else:
        sig = np.sin(2*np.pi*freq*t) * np.exp(-t*3)
    return sig * amp

def drum(kind, amp=0.4):
    if kind == "kick":
        t = np.arange(int(0.22*SR))/SR
        return np.sin(2*np.pi*(120*np.exp(-t*18)+42)*t) * np.exp(-t*14) * amp
    if kind == "hat":
        t = np.arange(int(0.05*SR))/SR
        x = rng.standard_normal(len(t)) * np.exp(-t*90)
        return (x - lowpass(x[:,None],0.4)[:,0]) * amp
    if kind in ("snare","darbuka"):
        t = np.arange(int(0.16*SR))/SR
        x = rng.standard_normal(len(t)) * np.exp(-t*35) * 0.7
        body = np.sin(2*np.pi*(190 if kind=="snare" else 320)*t) * np.exp(-t*28)
        return (x + body) * amp
    return np.zeros(10)

def add(buf, sig, at, pan=0.0):
    s = int(at * SR); e = min(len(buf), s + len(sig))
    if s >= len(buf) or e <= s: return
    sig = sig[:e-s]
    buf[s:e, 0] += sig * (1 - max(0, pan)*0.6)
    buf[s:e, 1] += sig * (1 + min(0, pan)*0.6)

def track(style, dur=32.0):
    buf = np.zeros((int(dur*SR), 2))
    if style == "fm":      # upbeat pop, D hijaz-ish colour, 112bpm
        bpm, root = 112, 293.66
        chords = [(0,4,7),( -2,2,7),(3,7,10),(5,9,12)]
        mel = [12,11,8,7,8,11,12,14,12,11,8,7,5,7,8,None]
        kind, dkind = "lead", "snare"
    elif style == "tarab": # slow oud-like, 84bpm
        bpm, root = 84, 220.0
        chords = [(0,3,7),(5,8,12),(3,7,10),(0,3,7)]
        mel = [12,10,8,7,8,10,12,None,10,8,7,5,3,5,7,None]
        kind, dkind = "pluck", "darbuka"
    elif style == "street":# beat, 128bpm minor
        bpm, root = 128, 110.0
        chords = [(0,3,7),(0,3,7),(-4,0,3),(-2,2,5)]
        mel = [12,None,12,15,None,12,10,None,12,None,17,15,12,10,7,None]
        kind, dkind = "lead", "snare"
    else:                  # night chill piano, 72bpm major7
        bpm, root = 72, 261.63
        chords = [(0,4,7,11),(5,9,12,16),(2,5,9,12),(7,11,14,17)]
        mel = [16,14,12,11,12,14,16,None,19,16,14,12,11,12,None,None]
        kind, dkind = "piano", "hat"
    beat = 60.0 / bpm
    bars = int(dur / (beat*4))
    semi = lambda r, s: r * 2 ** (s/12)
    for bar in range(bars):
        t0 = bar * beat * 4
        ch = chords[bar % len(chords)]
        for s in ch:
            add(buf, note(semi(root, s), beat*3.6, "piano" if style!="street" else "pluck", 0.10), t0, pan=-0.2)
            add(buf, note(semi(root, s), beat*1.8, "pluck", 0.06), t0+beat*2, pan=0.25)
        add(buf, note(semi(root/2, ch[0]), beat*1.9, "bass", 0.34), t0)
        add(buf, note(semi(root/2, ch[0]+7), beat*0.9, "bass", 0.26), t0+beat*2.5)
        for b in range(4):
            add(buf, drum("kick", 0.5 if style!="night" else 0.22), t0+b*beat)
            add(buf, drum(dkind, 0.30 if style!="night" else 0.10), t0+(b+0.5)*beat if style!="tarab" else t0+b*beat+beat*0.75)
            add(buf, drum("hat", 0.16), t0+b*beat+beat/2)
            add(buf, drum("hat", 0.08), t0+b*beat+beat*0.25)
        for i, m in enumerate(mel):
            if m is None: continue
            add(buf, note(semi(root, m), beat*0.95, kind, 0.26), t0+i*beat/2, pan=0.15 if i%2 else -0.15)
    # gentle master + loop crossfade
    buf = np.tanh(buf * 1.15) * 0.8
    return loopify(buf, fade=1.0)

sizes = {}
sizes["engine_sedan.wav"]  = write_wav("engine_sedan.wav",  engine_loop(58,  [1,.62,.48,.34,.22,.14,.08], 0.35, pulse=.5))
sizes["engine_v8.wav"]     = write_wav("engine_v8.wav",     engine_loop(46,  [1,.8,.55,.42,.3,.18,.1,.06], 0.5, pulse=.68, rough=.12))
sizes["engine_sport.wav"]  = write_wav("engine_sport.wav",  engine_loop(74,  [1,.55,.62,.45,.36,.25,.16,.1], 0.42, pulse=.42, whine=.18))
sizes["engine_diesel.wav"] = write_wav("engine_diesel.wav", engine_loop(38,  [1,.9,.7,.5,.34,.2], 0.75, pulse=.8, rough=.25))
sizes["engine_ev.wav"]     = write_wav("engine_ev.wav",     ev_loop())
sizes["engine_hatch.wav"]  = write_wav("engine_hatch.wav",  engine_loop(66,  [1,.5,.58,.4,.3,.18,.1], 0.38, dur=10.0, pulse=.46, whine=.30))
sizes["engine_suv.wav"]    = write_wav("engine_suv.wav",    engine_loop(42,  [1,.85,.6,.4,.26,.15,.08], 0.55, dur=10.0, pulse=.62, rough=.08))
sizes["engine_super.wav"]  = write_wav("engine_super.wav",  engine_loop(92,  [1,.6,.72,.55,.45,.34,.24,.15,.09], 0.4, dur=10.0, pulse=.36, whine=.22))
sizes["exhaust_pops.wav"]  = write_wav("exhaust_pops.wav",  pops())
sizes["radio_fm.wav"]      = write_wav("radio_fm.wav",      track("fm"))
sizes["radio_tarab.wav"]   = write_wav("radio_tarab.wav",   track("tarab"))
sizes["radio_street.wav"]  = write_wav("radio_street.wav",  track("street"))
sizes["radio_night.wav"]   = write_wav("radio_night.wav",   track("night"))
for k, v in sizes.items(): print(k, v)
print("audio total", sum(sizes.values()))

# radio WAV masters -> AAC .m4a for iOS, then drop the WAVs from the bundle
for name in ["radio_fm", "radio_tarab", "radio_street", "radio_night"]:
    src = os.path.join(AUDIO, name + ".wav")
    dst = os.path.join(AUDIO, name + ".m4a")
    if shutil.which("afconvert"):
        subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", "-b", "128000", src, dst], check=True)
    elif shutil.which("ffmpeg"):
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", src, "-c:a", "aac", "-b:a", "128k", dst], check=True)
    else:
        raise SystemExit("generate-audio: need afconvert (macOS) or ffmpeg to make radio .m4a")
    os.remove(src)
    print(name + ".m4a", os.path.getsize(dst))
print("generate-audio done")
