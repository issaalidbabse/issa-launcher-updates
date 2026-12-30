#!/usr/bin/env python3
"""Regenerate the sampled audio packs (steps 246-251) at build time.

The git repo ships text only, so Codemagic runs generate-audio.py, which
calls generate_missing() here: road/wind, rain/storm/thunder, tire
screech, crash, cabin (door/engine-start) and ambience (sea/city/birds)
— 18 original synthesized WAVs, no samples, no copyrighted audio.
Generation code is the exact code from the pack build steps, wrapped
per pack. Needs: pip install numpy
Usage: python3 packaging/generate-audio-packs.py [--force]
"""
import json, math, os, pathlib, re, struct, sys, wave
import numpy as np

PACK_FILES = ['road_asphalt.wav', 'road_gravel.wav', 'wind_rush.wav', 'rain_roof.wav', 'rain_storm.wav', 'thunder_rumble.wav', 'tire_drift.wav', 'tire_burnout.wav', 'tire_brake.wav', 'crash_light.wav', 'crash_heavy.wav', 'glass_shatter.wav', 'door_close.wav', 'door_open.wav', 'engine_start.wav', 'amb_sea.wav', 'amb_city.wav', 'amb_birds.wav', 'siren_wail.wav', 'horn_dual.wav', 'horn_truck.wav']


def generate_missing(base, force=False):
    """Generate any missing pack files under <base>/assets/audio."""
    audio = pathlib.Path(base) / "assets" / "audio"
    audio.mkdir(parents=True, exist_ok=True)
    missing = [f for f in PACK_FILES
               if force or not (audio / f).exists()
               or (audio / f).stat().st_size <= 10000]
    if not missing:
        print("generate-audio-packs: all %d pack files present, skipping"
              % len(PACK_FILES))
        return []
    print("generate-audio-packs: generating", len(missing), "missing files")
    for fn in PACKS:
        fn(pathlib.Path(base))
    still = [f for f in PACK_FILES if not (audio / f).exists()]
    assert not still, "pack generation failed for: %s" % still
    return missing


def pack_road_wind(BASE):
    SR = 44100
    DUR = 9.4
    N = int(SR * DUR)

    def spectral_loop(seed, shape):
        """shape(freqs)->amplitude. Random phase + irfft => perfectly periodic."""
        rng = np.random.default_rng(seed)
        freqs = np.fft.rfftfreq(N, 1 / SR)
        amp = shape(freqs)
        out = []
        for ch in range(2):
            phase = rng.uniform(0, 2 * np.pi, len(freqs))
            spec = amp * np.exp(1j * phase)
            spec[0] = 0
            x = np.fft.irfft(spec, N)
            out.append(x)
        return np.stack(out, axis=1)

    def band(f, lo, hi, peak, slope_lo=1.6, slope_hi=1.2):
        a = np.zeros_like(f)
        m = f > 0
        # smooth log-frequency bump centred on peak, cut outside lo..hi
        a[m] = np.exp(-0.5 * (np.log2(f[m] / peak) / 1.35) ** 2)
        a *= 1 / (1 + (lo / np.maximum(f, 1)) ** slope_lo)
        a *= 1 / (1 + (f / hi) ** slope_hi)
        return a

    def am(x, cycles, depth, phase=0.0):
        t = np.arange(N) / N
        mod = 1 + depth * np.sin(2 * np.pi * cycles * t + phase)
        return x * mod[:, None]

    def normalize(x, peak=0.85):
        return x * (peak / max(1e-9, np.max(np.abs(x))))

    def write_wav(path, x):
        pcm = np.clip(x, -1, 1)
        frames = (pcm * 32767).astype("<i2").tobytes()
        with wave.open(str(path), "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes(frames)
        rms = float(np.sqrt(np.mean(pcm ** 2)))
        # seamlessness: sample-to-sample jump across the loop point vs typical step
        jump = float(np.max(np.abs(pcm[0] - pcm[-1])))
        step = float(np.percentile(np.abs(np.diff(pcm, axis=0)), 99))
        print(path.name, path.stat().st_size, "rms=%.3f" % rms,
              "loopjump=%.4f p99step=%.4f" % (jump, step))
        assert jump < step * 3, "loop click risk"
        return path.stat().st_size

    audio = BASE / "assets/audio"
    sizes = {}

    # 1) asphalt tire hum: low rumble + tread band, gentle rolling modulation
    x = spectral_loop(11, lambda f: band(f, 45, 1600, 320) + 0.55 * band(f, 700, 3400, 1500))
    x = am(x, 47, 0.10); x = am(x, 141, 0.05, 1.3)
    sizes["road_asphalt.wav"] = write_wav(audio / "road_asphalt.wav", normalize(x))

    # 2) gravel/dirt crunch: broad hiss + wrapped sparse stone crackles
    x = spectral_loop(23, lambda f: band(f, 160, 7500, 1300, 1.2, 0.9))
    rng = np.random.default_rng(7)
    for _ in range(2600):
        pos = int(rng.integers(0, N)); ln = int(rng.integers(30, 260))
        ch = int(rng.integers(0, 2)); g = rng.uniform(0.25, 1.0) * (1 if rng.random() < .5 else -1)
        env = np.exp(-np.arange(ln) / (ln / 3.5)) * rng.standard_normal(ln)
        idx = (pos + np.arange(ln)) % N          # wrap => still seamless
        x[idx, ch] += g * env * 0.55
    x = am(x, 94, 0.08, 0.7)
    sizes["road_gravel.wav"] = write_wav(audio / "road_gravel.wav", normalize(np.tanh(x * 2.2), 0.82))

    # 3) wind rush: mid band with slow integer-cycle gusts
    x = spectral_loop(37, lambda f: band(f, 180, 4200, 760, 1.8, 1.4))
    x = am(x, 3, 0.28); x = am(x, 7, 0.16, 2.1); x = am(x, 19, 0.07, 0.4)
    sizes["wind_rush.wav"] = write_wav(audio / "wind_rush.wav", normalize(x))
    return sizes


def pack_rain_storm(BASE):
    SR, DUR = 44100, 9.4
    N = int(SR * DUR)

    def spectral_loop(seed, shape):
        rng = np.random.default_rng(seed)
        freqs = np.fft.rfftfreq(N, 1 / SR)
        amp = shape(freqs)
        out = []
        for _ in range(2):
            phase = rng.uniform(0, 2 * np.pi, len(freqs))
            spec = amp * np.exp(1j * phase); spec[0] = 0
            out.append(np.fft.irfft(spec, N))
        return np.stack(out, axis=1)

    def band(f, lo, hi, peak, slope_lo=1.6, slope_hi=1.2):
        a = np.zeros_like(f); m = f > 0
        a[m] = np.exp(-0.5 * (np.log2(f[m] / peak) / 1.35) ** 2)
        a *= 1 / (1 + (lo / np.maximum(f, 1)) ** slope_lo)
        a *= 1 / (1 + (f / hi) ** slope_hi)
        return a

    def am(x, cycles, depth, phase=0.0):
        t = np.arange(N) / N
        return x * (1 + depth * np.sin(2 * np.pi * cycles * t + phase))[:, None]

    def normalize(x, peak=0.85):
        return x * (peak / max(1e-9, np.max(np.abs(x))))

    def write_wav(path, x, loop=True):
        pcm = np.clip(x, -1, 1)
        with wave.open(str(path), "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((pcm * 32767).astype("<i2").tobytes())
        rms = float(np.sqrt(np.mean(pcm ** 2)))
        jump = float(np.max(np.abs(pcm[0] - pcm[-1])))
        step = float(np.percentile(np.abs(np.diff(pcm, axis=0)), 99))
        print(path.name, path.stat().st_size, "rms=%.3f" % rms,
              "loopjump=%.4f p99step=%.4f" % (jump, step))
        if loop:
            assert jump < step * 3, "loop click risk"
        else:
            assert abs(pcm[0]).max() < 0.02 and abs(pcm[-1]).max() < 0.02, "one-shot ends must be silent"
        return path.stat().st_size

    audio = BASE / "assets/audio"
    sizes = {}

    # 1) rain on roof/body: bright patter band + wrapped droplet ticks
    x = spectral_loop(41, lambda f: band(f, 900, 9000, 3400, 1.3, 0.9) + 0.4 * band(f, 300, 2400, 900))
    rng = np.random.default_rng(13)
    for _ in range(5200):
        pos = int(rng.integers(0, N)); ln = int(rng.integers(18, 90))
        ch = int(rng.integers(0, 2)); g = rng.uniform(0.15, 0.8)
        env = np.exp(-np.arange(ln) / (ln / 3.0)) * np.sin(np.arange(ln) * rng.uniform(0.9, 1.6))
        x[(pos + np.arange(ln)) % N, ch] += g * env * 0.4
    x = am(x, 5, 0.10); x = am(x, 23, 0.05, 0.9)
    sizes["rain_roof.wav"] = write_wav(audio / "rain_roof.wav", normalize(np.tanh(x * 1.8), 0.82))

    # 2) heavy storm rain: low wash + hiss, slow gust swells
    x = spectral_loop(53, lambda f: band(f, 120, 5200, 1100, 1.4, 1.0) + 0.7 * band(f, 60, 700, 260))
    x = am(x, 2, 0.30); x = am(x, 6, 0.18, 1.7); x = am(x, 17, 0.08, 0.4)
    sizes["rain_storm.wav"] = write_wav(audio / "rain_storm.wav", normalize(np.tanh(x * 2.0), 0.85))

    # 3) thunder one-shot: initial crack, then rolling low rumble decaying away
    t = np.arange(N) / SR
    rng = np.random.default_rng(29)
    white = rng.standard_normal((N, 2))
    # one-pole lowpass sweeps down over time (rumble darkens as it rolls)
    y = np.zeros_like(white); state = np.zeros(2)
    for i in range(N):
        a = 0.16 * np.exp(-t[i] / 2.2) + 0.012
        state += a * (white[i] - state)
        y[i] = state
    env = (1 - np.exp(-t / 0.012)) * np.exp(-t / 1.9) * (1 + 0.35 * np.sin(2 * np.pi * 0.55 * t) * np.exp(-t / 3))
    crack = np.exp(-t / 0.05)[:, None] * rng.standard_normal((N, 2)) * 0.9
    thunder = y * (env * 6.0)[:, None] + crack * np.exp(-t / 0.4)[:, None]
    thunder[:200] *= np.linspace(0, 1, 200)[:, None]
    thunder[-4000:] *= np.linspace(1, 0, 4000)[:, None]
    sizes["thunder_rumble.wav"] = write_wav(audio / "thunder_rumble.wav", normalize(thunder, 0.9), loop=False)
    return sizes


def pack_tire(BASE):
    SR, DUR = 44100, 9.4
    N = int(SR * DUR)

    def spectral_loop(seed, shape):
        rng = np.random.default_rng(seed)
        freqs = np.fft.rfftfreq(N, 1 / SR)
        amp = shape(freqs)
        out = []
        for _ in range(2):
            phase = rng.uniform(0, 2 * np.pi, len(freqs))
            spec = amp * np.exp(1j * phase); spec[0] = 0
            out.append(np.fft.irfft(spec, N))
        return np.stack(out, axis=1)

    def band(f, lo, hi, peak):
        a = np.zeros_like(f); m = f > 0
        a[m] = np.exp(-0.5 * (np.log2(f[m] / peak) / 1.1) ** 2)
        a *= 1 / (1 + (lo / np.maximum(f, 1)) ** 1.6)
        a *= 1 / (1 + (f / hi) ** 1.2)
        return a

    def tone(cycles, amp, am_cycles=0, am_depth=0.0, phase=0.0):
        t = np.arange(N) / N
        env = 1 + am_depth * np.sin(2 * np.pi * am_cycles * t + phase)
        return (amp * env * np.sin(2 * np.pi * cycles * t + phase))[:, None]

    def stereo_tone(cycles, amp, detune_cycles, am_cycles, am_depth):
        t = np.arange(N) / N
        env = 1 + am_depth * np.sin(2 * np.pi * am_cycles * t)
        left = amp * env * np.sin(2 * np.pi * cycles * t)
        right = amp * env * np.sin(2 * np.pi * (cycles + detune_cycles) * t + 0.7)
        return np.stack([left, right], axis=1)

    def normalize(x, peak=0.82):
        return x * (peak / max(1e-9, np.max(np.abs(x))))

    def write_wav(path, x):
        pcm = np.clip(x, -1, 1)
        with wave.open(str(path), "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((pcm * 32767).astype("<i2").tobytes())
        rms = float(np.sqrt(np.mean(pcm ** 2)))
        jump = float(np.max(np.abs(pcm[0] - pcm[-1])))
        step = float(np.percentile(np.abs(np.diff(pcm, axis=0)), 99))
        print(path.name, path.stat().st_size, "rms=%.3f" % rms,
              "loopjump=%.4f p99step=%.4f" % (jump, step))
        assert jump < step * 3, "loop click risk"
        return path.stat().st_size

    audio = BASE / "assets/audio"
    sizes = {}

    # 1) drift screech: ~920Hz rubber squeal + 2nd harmonic + bright noise, 7Hz wobble
    x = spectral_loop(61, lambda f: band(f, 900, 6500, 2400))
    x = x * 0.55 + stereo_tone(8648, 0.85, 37, 7, 0.28) \
        + stereo_tone(17296, 0.30, 61, 11, 0.35) \
        + stereo_tone(11656, 0.22, 29, 5, 0.4)
    sizes["tire_drift.wav"] = write_wav(audio / "tire_drift.wav", normalize(np.tanh(x * 1.5)))

    # 2) burnout: lower ~640Hz rougher squeal + coarse noise + wrapped stone crackles
    x = spectral_loop(67, lambda f: band(f, 350, 4200, 1300) + 0.6 * band(f, 90, 700, 300))
    x = x * 0.8 + stereo_tone(6016, 0.7, 43, 13, 0.38) + stereo_tone(12032, 0.22, 71, 17, 0.4)
    rng = np.random.default_rng(19)
    for _ in range(2600):
        pos = int(rng.integers(0, N)); ln = int(rng.integers(10, 60))
        ch = int(rng.integers(0, 2)); g = rng.uniform(0.1, 0.55)
        env = np.exp(-np.arange(ln) / (ln / 3.0)) * rng.standard_normal(ln)
        x[(pos + np.arange(ln)) % N, ch] += g * env * 0.35
    sizes["tire_burnout.wav"] = write_wav(audio / "tire_burnout.wav", normalize(np.tanh(x * 1.6)))

    # 3) brake-lock squeal: high ~1480Hz pure squeal, narrow noise, slow 3Hz swell
    x = spectral_loop(71, lambda f: band(f, 1600, 8000, 3200))
    x = x * 0.4 + stereo_tone(13912, 0.9, 23, 3, 0.22) + stereo_tone(27824, 0.18, 47, 7, 0.3)
    sizes["tire_brake.wav"] = write_wav(audio / "tire_brake.wav", normalize(np.tanh(x * 1.4)))
    return sizes


def pack_crash(BASE):
    SR, DUR = 44100, 4.7
    N = int(SR * DUR)
    t = np.arange(N) / SR

    def noise(seed):
        return np.random.default_rng(seed).standard_normal((N, 2))

    def lowpass(x, a):
        y = np.zeros_like(x); acc = np.zeros(2)
        for i in range(N):
            acc += a * (x[i] - acc); y[i] = acc
        return y

    def bursts(seed, count, t_max, dur_lo, dur_hi, gain, hp=False):
        rng = np.random.default_rng(seed); x = np.zeros((N, 2))
        for _ in range(count):
            pos = int(rng.uniform(0, t_max) * SR)
            ln = int(rng.uniform(dur_lo, dur_hi) * SR)
            ch = int(rng.integers(0, 2)); g = rng.uniform(0.3, 1.0) * gain
            env = np.exp(-np.arange(ln) / (ln / 3.5))
            seg = rng.standard_normal(ln)
            if hp: seg = np.diff(np.concatenate([[0], seg]))
            end = min(N, pos + ln)
            x[pos:end, ch] += g * env[:end - pos] * seg[:end - pos]
            x[pos:end, 1 - ch] += g * 0.45 * env[:end - pos] * seg[:end - pos]
        return x

    def partials(specs):
        x = np.zeros((N, 2))
        for freq, amp, decay, delay in specs:
            env = np.where(t >= delay, np.exp(-(t - delay) / decay), 0)
            ph = 2 * np.pi * freq * np.maximum(t - delay, 0)
            x[:, 0] += amp * env * np.sin(ph)
            x[:, 1] += amp * 0.85 * env * np.sin(ph * 1.003 + 0.6)
        return x

    def normalize(x, peak=0.86):
        return x * (peak / max(1e-9, np.max(np.abs(x))))

    def write_wav(path, x):
        pcm = np.clip(x, -1, 1)
        with wave.open(str(path), "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((pcm * 32767).astype("<i2").tobytes())
        rms = float(np.sqrt(np.mean(pcm ** 2)))
        head = float(np.max(np.abs(pcm[:SR // 2])))
        tail = float(np.max(np.abs(pcm[-SR // 2:])))
        print(path.name, path.stat().st_size, "rms=%.3f head=%.2f tail=%.4f" % (rms, head, tail))
        assert head > 0.3 and tail < 0.02, "one-shot envelope wrong"
        return path.stat().st_size

    audio = BASE / "assets/audio"
    sizes = {}

    # 1) light crash: bumper thud + panel scrape + small crunch, fast decay
    x = (0.9 * np.exp(-t / 0.16) * np.sin(2 * np.pi * (78 - 26 * np.minimum(t, 1)) * t))[:, None] \
        * np.array([1.0, 0.92])
    x = x + lowpass(noise(81), 0.18) * (1.5 * np.exp(-t / 0.30))[:, None]
    x = x + bursts(83, 90, 0.55, 0.008, 0.05, 0.35)
    x = x + partials([(412, .16, .35, 0), (687, .11, .28, .01), (1031, .07, .2, .02)])
    sizes["crash_light.wav"] = write_wav(audio / "crash_light.wav", normalize(np.tanh(x * 1.35)))

    # 2) heavy crash: deep boom, long metal crunch, panel groans, debris settle
    x = (1.15 * np.exp(-t / 0.42) * np.sin(2 * np.pi * (58 - 20 * np.minimum(t, 1.4)) * t))[:, None] \
        * np.array([1.0, 0.95])
    x = x + lowpass(noise(89), 0.10) * (2.1 * np.exp(-t / 0.75))[:, None]
    x = x + bursts(97, 420, 1.5, 0.01, 0.09, 0.5)
    x = x + bursts(101, 160, 3.4, 0.006, 0.04, 0.16)          # settling debris
    x = x + partials([(196, .22, 1.1, 0), (317, .18, .9, .02), (523, .13, .7, .03),
                      (841, .09, .5, .05), (1297, .06, .35, .07)])
    sizes["crash_heavy.wav"] = write_wav(audio / "crash_heavy.wav", normalize(np.tanh(x * 1.45)))

    # 3) glass shatter: bright burst + cascading tinkles
    x = bursts(103, 60, 0.12, 0.004, 0.02, 0.7, hp=True)
    x = x + bursts(107, 520, 2.2, 0.003, 0.018, 0.30, hp=True)
    rng = np.random.default_rng(109)
    specs = [(float(rng.uniform(2600, 7200)), float(rng.uniform(.02, .09)),
              float(rng.uniform(.06, .3)), float(rng.uniform(0, 1.8))) for _ in range(46)]
    x = x + partials(specs)
    x = x + lowpass(noise(113), 0.5) * (0.5 * np.exp(-t / 0.12))[:, None]
    sizes["glass_shatter.wav"] = write_wav(audio / "glass_shatter.wav", normalize(np.tanh(x * 1.3)))
    return sizes


def pack_cabin(BASE):
    SR, DUR = 44100, 3.2
    N = int(SR * DUR)
    t = np.arange(N) / SR

    def noise(seed):
        return np.random.default_rng(seed).standard_normal((N, 2))

    def lowpass(x, a):
        y = np.zeros_like(x); acc = np.zeros(2)
        for i in range(N):
            acc += a * (x[i] - acc); y[i] = acc
        return y

    def bursts(seed, specs, hp=False):
        """specs: (delay, dur, gain) short noise clicks, stereo-spread."""
        rng = np.random.default_rng(seed); x = np.zeros((N, 2))
        for delay, dur, gain in specs:
            pos = int(delay * SR); ln = int(dur * SR)
            env = np.exp(-np.arange(ln) / (ln / 3.0))
            seg = rng.standard_normal(ln)
            if hp: seg = np.diff(np.concatenate([[0], seg]))
            end = min(N, pos + ln)
            x[pos:end, 0] += gain * env[:end - pos] * seg[:end - pos]
            x[pos:end, 1] += gain * 0.8 * env[:end - pos] * seg[:end - pos]
        return x

    def partials(specs):
        x = np.zeros((N, 2))
        for freq, amp, decay, delay in specs:
            env = np.where(t >= delay, np.exp(-(t - delay) / decay), 0)
            ph = 2 * np.pi * freq * np.maximum(t - delay, 0)
            x[:, 0] += amp * env * np.sin(ph)
            x[:, 1] += amp * 0.88 * env * np.sin(ph * 1.002 + 0.5)
        return x

    def sweep(f0, f1, dur, delay, amp, decay):
        tt = np.maximum(t - delay, 0)
        frac = np.minimum(tt / dur, 1)
        freq = f0 + (f1 - f0) * frac
        phase = 2 * np.pi * np.cumsum(freq) / SR
        env = np.where((t >= delay) & (t <= delay + dur),
                       np.exp(-tt / decay) * np.sin(np.pi * frac) ** 0.5, 0)
        x = (amp * env * np.sin(phase))[:, None] * np.array([1.0, 0.9])
        return x

    def normalize(x, peak=0.86):
        return x * (peak / max(1e-9, np.max(np.abs(x))))

    def write_wav(path, x):
        pcm = np.clip(x, -1, 1)
        with wave.open(str(path), "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((pcm * 32767).astype("<i2").tobytes())
        rms = float(np.sqrt(np.mean(pcm ** 2)))
        head = float(np.max(np.abs(pcm[:SR // 2])))
        tail = float(np.max(np.abs(pcm[-SR // 2:])))
        print(path.name, path.stat().st_size, "rms=%.3f head=%.2f tail=%.4f" % (rms, head, tail))
        assert head > 0.3 and tail < 0.02, "one-shot envelope wrong"
        return path.stat().st_size

    audio = BASE / "assets/audio"
    sizes = {}

    # 1) door close: seal whoosh, latch click, deep thunk, panel resonance
    x = lowpass(noise(201), 0.10) * (1.6 * np.exp(-t / 0.14))[:, None]
    x = x + bursts(203, [(0.01, 0.03, 0.5), (0.045, 0.02, 0.35)], hp=True)
    x = x + sweep(78, 40, 0.55, 0.02, 1.15, 0.20)
    x = x + partials([(176, .20, .5, .02), (294, .13, .38, .03),
                      (431, .08, .26, .04), (692, .05, .16, .05)])
    x = x + sweep(64, 44, 0.4, 0.16, 0.35, 0.22)  # body settling echo
    sizes["door_close.wav"] = write_wav(audio / "door_close.wav", normalize(np.tanh(x * 1.3)))

    # 2) door open: handle pull, latch release, hinge creak, check-strap clicks
    x = bursts(211, [(0.0, 0.025, 0.55), (0.07, 0.03, 0.7), (0.42, 0.02, 0.4),
                     (0.68, 0.02, 0.34), (0.95, 0.018, 0.26)], hp=True)
    x = x + partials([(1240, .14, .12, .07), (1870, .09, .09, .075), (2630, .05, .06, .08)])
    creak = sweep(360, 540, 0.85, 0.12, 0.30, 0.55)
    creak *= (0.65 + 0.35 * np.sin(2 * np.pi * 13 * t))[:, None]  # stick-slip wobble
    x = x + creak
    x = x + lowpass(noise(213), 0.16) * (0.55 * np.exp(-np.maximum(t - 0.1, 0) / 0.5)
                                         * (t >= 0.1))[:, None]  # air/seal release
    x = x + sweep(92, 58, 0.35, 0.08, 0.4, 0.18)
    sizes["door_open.wav"] = write_wav(audio / "door_open.wav", normalize(np.tanh(x * 1.3)))

    # 3) engine start: starter crank pulses, catch flare, idle settle + fade
    x = np.zeros((N, 2))
    for i in range(5):  # starter motor pulses
        d = i * 0.135
        x = x + sweep(56 + i * 7, 42 + i * 7, 0.12, d, 0.85, 0.09)
        x = x + sweep(880 + i * 60, 700 + i * 60, 0.12, d, 0.10, 0.08)  # gear whine
        x = x + bursts(220 + i, [(d, 0.02, 0.22)], hp=True)
    catch = 0.72
    x = x + sweep(95, 205, 0.38, catch, 0.95, 0.30)          # flare on catch
    x = x + sweep(190, 380, 0.38, catch, 0.42, 0.28)         # 2nd harmonic
    x = x + sweep(285, 570, 0.38, catch, 0.20, 0.24)         # 3rd harmonic
    x = x + lowpass(noise(231), 0.08) * (0.9 * np.exp(-np.maximum(t - catch, 0) / 0.35)
                                         * (t >= catch))[:, None]  # exhaust bark
    idle_t = np.maximum(t - 1.15, 0)
    idle_env = np.where(t >= 1.15, np.exp(-idle_t / 0.42), 0)
    pulse = 0.72 + 0.28 * np.sin(2 * np.pi * 26 * t)          # idle firing pulses
    x = x + ((0.55 * idle_env * pulse * np.sin(2 * np.pi * 52 * t))[:, None]
             * np.array([1.0, 0.94]))
    x = x + ((0.24 * idle_env * pulse * np.sin(2 * np.pi * 104 * t + 0.4))[:, None]
             * np.array([0.94, 1.0]))
    sizes["engine_start.wav"] = write_wav(audio / "engine_start.wav",
                                          normalize(np.tanh(x * 1.25)))
    return sizes


def pack_ambience(BASE):
    SR, DUR = 44100, 9.4
    N = int(SR * DUR)
    t = np.arange(N) / SR
    freqs = np.fft.rfftfreq(N, 1 / SR)

    def shaped_noise(seed, shape):
        """Periodic noise: random-phase spectrum -> seamless loop by construction."""
        rng = np.random.default_rng(seed)
        out = np.zeros((N, 2))
        for ch in range(2):
            phase = rng.uniform(0, 2 * np.pi, len(freqs))
            spec = shape(freqs) * np.exp(1j * phase)
            spec[0] = 0
            out[:, ch] = np.fft.irfft(spec, N)
        return out

    def band(lo, hi, roll=1.0):
        def f(fr):
            x = np.ones_like(fr)
            x = x / (1 + (lo / np.maximum(fr, 1)) ** (2 * roll))
            x = x / (1 + (fr / hi) ** (2 * roll))
            return x
        return f

    def cyc(k, phase=0.0):
        return np.sin(2 * np.pi * k * t / DUR + phase)

    def normalize(x, peak=0.82):
        return x * (peak / max(1e-9, np.max(np.abs(x))))

    def write_wav(path, x):
        pcm = np.clip(x, -1, 1)
        with wave.open(str(path), "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((pcm * 32767).astype("<i2").tobytes())
        rms = float(np.sqrt(np.mean(pcm ** 2)))
        jump = float(np.max(np.abs(pcm[0] - pcm[-1])))
        step = float(np.percentile(np.abs(np.diff(pcm, axis=0)), 99))
        print(path.name, path.stat().st_size,
              "rms=%.3f loopjump=%.4f p99step=%.4f" % (rms, jump, step))
        assert rms > 0.03 and jump < 3 * step, "loop not seamless / too quiet"
        return path.stat().st_size

    audio = BASE / "assets/audio"
    sizes = {}

    # 1) sea: two slow wave swells per loop, foam hiss cresting after each swell
    swell = 0.55 + 0.45 * cyc(2, -0.6)
    foam_env = np.maximum(0, cyc(2, 0.9)) ** 3
    x = shaped_noise(301, band(40, 700, 1.2)) * (2.6 * swell)[:, None]
    x += shaped_noise(303, band(1200, 7500, 0.8)) * (1.1 * foam_env + 0.12)[:, None]
    x += shaped_noise(305, band(90, 320, 1.5)) * (1.4 * swell ** 2)[:, None]
    sizes["amb_sea.wav"] = write_wav(audio / "amb_sea.wav", normalize(np.tanh(x * 0.9)))

    # 2) city: low traffic rumble, passing-car whooshes, faint distant horns
    x = shaped_noise(311, band(35, 420, 1.3)) * 2.2
    whoosh = (np.maximum(0, cyc(3, 0.4)) ** 4 + np.maximum(0, cyc(5, 2.2)) ** 6)
    x += shaped_noise(313, band(300, 2400, 0.9)) * (1.5 * whoosh + 0.15)[:, None]
    for f0, k, ph in [(370, 1, 1.1), (466, 1, 3.6), (311, 2, 5.0)]:
        gate = np.maximum(0, cyc(k, ph)) ** 24  # short distant horn blasts
        x[:, 0] += 0.10 * gate * np.sin(2 * np.pi * f0 * t)
        x[:, 1] += 0.08 * gate * np.sin(2 * np.pi * f0 * 1.005 * t + 0.4)
    sizes["amb_city.wav"] = write_wav(audio / "amb_city.wav", normalize(np.tanh(x * 0.9)))

    # 3) birds: wrapped chirp phrases over a soft leaf/air bed (daytime)
    x = shaped_noise(321, band(500, 5200, 0.7)) * (0.16 + 0.05 * cyc(4))[:, None]
    rng = np.random.default_rng(323)
    for i in range(46):
        start = int(rng.uniform(0, N))
        dur = rng.uniform(0.09, 0.30)
        ln = int(dur * SR)
        f0 = rng.uniform(2200, 4600); f1 = f0 * rng.uniform(0.72, 1.38)
        tt = np.arange(ln) / SR
        fr = f0 + (f1 - f0) * (tt / dur) + 260 * np.sin(2 * np.pi * rng.uniform(18, 34) * tt)
        chirp = np.sin(2 * np.pi * np.cumsum(fr) / SR) * np.sin(np.pi * tt / dur) ** 1.5
        chirp += 0.35 * np.sin(4 * np.pi * np.cumsum(fr) / SR) * np.sin(np.pi * tt / dur) ** 1.5
        gain = rng.uniform(0.10, 0.30); pan = rng.uniform(0.25, 0.95)
        idx = (start + np.arange(ln)) % N  # wrap: seamless
        x[idx, 0] += gain * pan * chirp
        x[idx, 1] += gain * (1.15 - pan) * chirp
    sizes["amb_birds.wav"] = write_wav(audio / "amb_birds.wav", normalize(np.tanh(x * 1.1)))
    return sizes


def pack_siren_horn(BASE):
    import wave
    import numpy as np
    SR = 44100
    def _write_loop(path, x):
        pcm = np.clip(x, -1, 1)
        with wave.open(str(path), "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
            w.writeframes((pcm * 32767).astype("<i2").tobytes())
        rms = float(np.sqrt(np.mean(pcm ** 2)))
        jump = float(np.max(np.abs(pcm[0] - pcm[-1])))
        step = float(np.percentile(np.abs(np.diff(pcm, axis=0)), 99))
        print(path.name, path.stat().st_size,
              "rms=%.3f loopjump=%.4f p99step=%.4f" % (rms, jump, step))
        assert rms > 0.03 and jump < 3 * step, "loop not seamless / too quiet"
        return path.stat().st_size
    def _norm(x, peak=0.82):
        return x * (peak / max(1e-9, np.max(np.abs(x))))
    audio = BASE / "assets/audio"
    audio.mkdir(parents=True, exist_ok=True)
    sizes = {}
    # 1) police siren wail: 8s loop, 2 full sweeps 650<->1450Hz (analytic phase,
    #    integer cycles at loop point), harmonics + wrapped street reflections
    DUR, N = 8.0, int(SR * 8.0)
    t = np.arange(N) / SR
    f0, df, k = 1050.0, 400.0, 2
    phase = 2 * np.pi * (f0 * t - df * DUR / (2 * np.pi * k)
                         * np.cos(2 * np.pi * k * t / DUR))
    mono = (np.sin(phase) + 0.42 * np.sin(2 * phase + 0.3)
            + 0.16 * np.sin(3 * phase + 0.7) + 0.05 * np.sin(4 * phase))
    mono *= 0.86 + 0.14 * np.sin(2 * np.pi * k * t / DUR - 0.9)  # louder on rise
    x = np.stack([mono, np.roll(mono, 317) * 0.94], axis=1)
    for delay, g in [(4410, 0.20), (11025, 0.11), (22050, 0.06)]:  # echoes, wrapped
        x[:, 0] += g * np.roll(mono, delay)
        x[:, 1] += g * 0.9 * np.roll(mono, delay + 529)
    sizes["siren_wail.wav"] = _write_loop(audio / "siren_wail.wav",
                                         _norm(np.tanh(x * 0.95)))
    # 2) dual-tone car horn: 400+500Hz, 5s loop (integer cycles), reed harmonics,
    #    slight 30Hz roughness, stereo pair slightly detuned like two trumpets
    DUR, N = 5.0, int(SR * 5.0)
    t = np.arange(N) / SR
    def _horn(freqs, rough, det2):
        out = np.zeros((N, 2))
        for ch, det in enumerate([1.0, det2]):
            s = np.zeros(N)
            for f, a in freqs:
                for h in range(1, 7):
                    s += a / h ** 1.35 * np.sin(2 * np.pi * f * det * h * t + 0.2 * h)
            out[:, ch] = s * (1 + rough * np.sin(2 * np.pi * 30 * t + ch))
        return out
    x = _horn([(400, 1.0), (500, 0.85)], 0.05, 1.002)
    sizes["horn_dual.wav"] = _write_loop(audio / "horn_dual.wav",
                                        _norm(np.tanh(x * 0.8)))
    # 3) truck horn: low 220+275Hz pair, stronger odd harmonics, more roughness
    x = _horn([(220, 1.0), (275, 0.8)], 0.09, 1.0 + 4 / 1100)
    sizes["horn_truck.wav"] = _write_loop(audio / "horn_truck.wav",
                                         _norm(np.tanh(x * 0.85)))
    return sizes

PACKS = [pack_road_wind, pack_rain_storm, pack_tire, pack_crash,
         pack_cabin, pack_ambience, pack_siren_horn]

if __name__ == "__main__":
    root = pathlib.Path(__file__).resolve().parent.parent
    generate_missing(root, force="--force" in sys.argv)
