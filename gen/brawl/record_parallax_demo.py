"""Record the farmyard parallax A/B demo from the real game canvas (real held keys, real attacks).

Run only through the isolated runner, with a server for docs/ (the worktree) on a free port:

    ARK_URL=http://127.0.0.1:<port>/index.html python test/isolated_browser_runner.py gen/brawl/record_parallax_demo.py

Output (gen/brawl/parallax-review/): demo_ab.gif, demo_ab.mp4, still_{on,off}_{left,mid,right}.png.
The same scripted input (run right, hit the dummy, run left) is played twice: PARALLAX ON, then OFF (flat original over the same
world and camera). Frames are screenshots of #brawl-canvas at 960x540; the ON/OFF badge is added afterwards and is not part of the game.
Needs ffmpeg on PATH.
"""
import base64
import json
import os
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

ROOT = Path(os.environ.get("ARK_ROOT", Path(__file__).resolve().parents[2]))
URL = os.environ.get("ARK_URL", "http://127.0.0.1:8874/index.html")
OUT = ROOT / "gen" / "brawl" / "parallax-review"
TMP = OUT / "_frames"
F = "ARK.brawl.fight"
TICKS_PER_FRAME = 2   # 60 Hz game ticks -> 30 fps video
CLEAR_LS = "['keys', 'slots', 'opts'].forEach(k => localStorage.removeItem('ark_brawl_' + k + '_v1'))"


def ev(page, js, arg=None):
    return page.evaluate(js, arg) if arg is not None else page.evaluate(js)


def setup(page, parallax):
    ev(page, "() => { if (window.__raf0) window.requestAnimationFrame = window.__raf0; else window.__raf0 = window.requestAnimationFrame; }")   # real loop for the intro
    ev(page, "() => { let s = 20261018; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }")   # same fight in both runs
    ev(page, """p => { const b = ARK.brawl; if (b.fight) b.end(); if (!b.ui) b.open();
        b.setOpts({ stage: 'farmyard', items: false, sound: false, effects: false, parallax: p, level: 'easy' });
        b.setSlots([{ type: 'human', fighter: 'arek', ctrl: 'kb1', team: '' }, { type: 'cpu', fighter: 'edytka', ctrl: 'kb2', team: '' },
                    { type: 'off', fighter: 'renik', ctrl: 'kb3', team: '' }, { type: 'off', fighter: 'arek', ctrl: 'pad1', team: '' }]);
        b.start(); }""", parallax)
    page.wait_for_function(f"{F} && {F}.phase === 'fight'")
    ev(page, "ARK.brawl.loaded()")
    # the demo drives time itself: stop the real-time frame loop (no double ticks), run the fight unpaused so no PAUZA overlay is drawn
    ev(page, f"window.requestAnimationFrame = () => 1; {F}.paused = false")
    ev(page, f"""() => {{ const f = {F}; f.cam = 80; const [a, d] = f.fighters; a.x = 380; a.z = 150; a.face = 1; d.x = 700; d.z = 190; d.face = -1; }}""")
    ev(page, "ARK.brawl.step(2)")


def script():
    """(held keys, taps at segment start, frames); identical for ON and OFF."""
    return [([], [], 20), (["KeyD"], [], 85), (["KeyD"], ["KeyF"], 24), ([], ["KeyF"], 14), ([], ["KeyF"], 14), (["KeyA"], [], 190), ([], [], 10)]


def play(page, parallax, frames, cams):
    setup(page, parallax)
    n = 0
    stills = {}
    for held, taps, count in script():
        for key in held:
            page.keyboard.down(key)
        for i in range(count):
            if i == 0:
                for key in taps:
                    page.keyboard.press(key)
            ev(page, f"n => {{ ARK.brawl.step(n); for (const f of {F}.fighters) f.hp = Math.max(f.hp, f.hpMax * (f.cpu ? .5 : .7)); }}", TICKS_PER_FRAME)
            path = TMP / f"{'on' if parallax else 'off'}_{n:04d}.png"
            data = ev(page, "document.getElementById('brawl-canvas').toDataURL('image/png')")   # the very canvas the player sees
            path.write_bytes(base64.b64decode(data.split(',', 1)[1]))
            frames.append(path)
            cam = ev(page, f"{F}.cam")
            cams.append(round(cam, 2))
            for label, lo, hi in (("left", -1, 14), ("mid", 70, 90), ("right", 140, 161)):
                if lo <= cam <= hi and label not in stills and (label != "mid" or n > 60):
                    stills[label] = path
            n += 1
        for key in held:
            page.keyboard.up(key)
    page.keyboard.press("Escape")
    return stills


def badge(src, dst, text, on):
    img = Image.open(src).convert("RGB")
    d = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 22)
    except OSError:
        font = ImageFont.load_default()
    y = img.height - 44   # bottom-left: clear of the fight HUD (top) and of the centred hint line
    d.rectangle([8, y, 8 + 13 * len(text) + 16, y + 34], fill=(8, 12, 24))
    d.text((16, y + 4), text, fill=(124, 255, 107) if on else (255, 107, 94), font=font)
    img.save(dst)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(TMP, ignore_errors=True)
    TMP.mkdir()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 960, "height": 540})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(URL, wait_until="domcontentloaded")
        page.wait_for_function("window.ARK && window.ARK.brawl && window.ARK.brawl.venue")
        if ev(page, "window.ARK.scene") != "play":
            page.keyboard.press("KeyN")
            page.locator("#player-name-input").fill("Demo")
            page.keyboard.press("Enter")
            page.wait_for_function("window.ARK.scene === 'play'")
        ev(page, CLEAR_LS)
        on_frames, off_frames = [], []
        cams = {'on': [], 'off': []}
        stills_on = play(page, True, on_frames, cams['on'])
        stills_off = play(page, False, off_frames, cams['off'])
        ev(page, CLEAR_LS)   # leave no demo preferences behind
        browser.close()
    assert not errors, errors
    (OUT / 'demo_ab_camera.json').write_text(json.dumps(cams), encoding='utf-8')   # camera position per frame, ON run then OFF run
    seq = []
    for tag, frames, on in (("on", on_frames, True), ("off", off_frames, False)):
        for src in frames:
            dst = TMP / f"seq_{len(seq):04d}.png"
            badge(src, dst, "PARALLAX ON" if on else "PARALLAX OFF (flat)", on)
            seq.append(dst)
    for tag, stills, on in (("on", stills_on, True), ("off", stills_off, False)):
        for label, src in stills.items():
            badge(src, OUT / f"still_{tag}_{label}.png", "PARALLAX ON" if on else "PARALLAX OFF (flat)", on)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "30", "-i", str(TMP / "seq_%04d.png"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", str(OUT / "demo_ab.mp4")], check=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "30", "-i", str(TMP / "seq_%04d.png"), "-vf",
                    "fps=10,scale=420:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", str(OUT / "demo_ab.gif")], check=True)
    shutil.rmtree(TMP, ignore_errors=True)
    print("frames", len(seq), "->", OUT / "demo_ab.mp4", OUT / "demo_ab.gif")


main()
