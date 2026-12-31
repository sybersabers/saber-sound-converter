#!/usr/bin/env python3
"""使い方ガイドの画面画像（guide/*.jpg）を撮り直す。使い方：python3 test/guide_shots.py   （ffmpeg と Playwright が必要）"""
import glob, os, subprocess, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
R = Path(__file__).resolve().parent.parent; T = Path(tempfile.mkdtemp())
def snd(p, sec, hz=220):
    p.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'sine=frequency={hz}:duration={sec}:sample_rate=44100', '-ac', '1', str(p)], check=True)
songs = [T / 'songs' / n for n in ('Main Theme.mp3', 'Duel.mp3', 'March.m4a')]
for i, p in enumerate(songs): snd(p, (74, 102, 65)[i])
loose = [('hum.wav', 6), ('power on.mp3', 1.4), ('power off.mp3', 1.2), ('clash1.mp3', .6), ('clash2.mp3', .7), ('swing1.wav', .8), ('swing2.wav', .9), ('blaster.wav', .5)]
for n, s in loose: snd(T / 'loose' / n, s)
for n, c in dict(hum=1, out=1, clash=6, swing=6, blaster=4, swingl=2, swingh=2, lock=1, font=1).items():
    for i in range(1, c + 1): snd(T / 'BlueSaber' / f'{n} ({i}).wav', .3)
snd(T / 'BlueSaber' / 'in (1).wav', .3)
exe = (glob.glob('/opt/pw-browsers/chromium-*/chrome-linux*/chrome') or [None])[0]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe)
    for l in ('ja', 'en'):
        pg = b.new_page(locale='ja-JP' if l == 'ja' else 'en-US', viewport={'width': 1000, 'height': 1000}, device_scale_factor=1.6)
        pg.goto((R / 'index.html').as_uri())
        pg.add_style_tag(content='header{display:none!important}.convbar{position:static!important}.asg-l{max-height:none!important}*{animation:none!important;transition:none!important}main{padding-top:14px!important}')
        def shot(name):
            pg.wait_for_timeout(1500); pg.mouse.move(0, 0); pg.evaluate('document.activeElement.blur()')
            a = pg.locator('main > section.card').first.bounding_box(); z = pg.locator('.convbar').bounding_box(); y = a['y'] + pg.evaluate('scrollY') - 10
            pg.screenshot(path=str(R / 'guide' / f'{name}-{l}.jpg'), type='jpeg', quality=84, full_page=True, clip={'x': 8, 'y': y, 'width': 984, 'height': z['y'] + z['height'] + pg.evaluate('scrollY') - y + 10})
        pg.set_input_files('#inZip', [str(x) for x in songs]); pg.wait_for_selector('.asg'); shot('keep')
        pg.click('#btnClear'); pg.set_input_files('#inZip', [str(T / 'loose' / n) for n, _ in loose]); pg.wait_for_selector('.asg'); pg.click('[data-v="0"]'); shot('types')
        pg.click('#btnClear'); pg.set_input_files('#inFolder', str(T / 'BlueSaber')); pg.wait_for_selector('.font'); shot('board')
        pg.close()
    b.close()
