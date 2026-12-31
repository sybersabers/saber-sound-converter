# WAV／MP3 などからの変換をブラウザで通しで確認する。使い方：python3 test/audio.py <index.html> <音声の入ったフォルダ> <出力フォルダ>
#   フォルダの中身：loose/（ばらばらの音声）、MyProffie/（MP3 や 44.1kHz 以外の WAV が混ざった音源）、Music/（MP3 だけ）
import sys, os, glob, zipfile, io, wave
from playwright.sync_api import sync_playwright
HTML, SRC, OUT = sys.argv[1:4]; os.makedirs(OUT, exist_ok=True)
EXE = next(iter(glob.glob('/opt/pw-browsers/chromium-*/*/chrome')), None)
def show(path):
    z = zipfile.ZipFile(path); assert z.testzip() is None
    for n in z.namelist():
        d = z.read(n); info = ''
        if n.lower().endswith('.wav'):
            try:
                w = wave.open(io.BytesIO(d)); info = f'{w.getframerate()} {w.getsampwidth()*8}bit {w.getnchannels()}ch {w.getnframes()/w.getframerate():.3f}s'
            except Exception as e: info = 'BAD ' + str(e)
        print('   ', n, info)
    return z
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=EXE); pg = b.new_page(locale='ja-JP', viewport={'width': 1280, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('file://' + os.path.abspath(HTML))
    def conv(name):
        with pg.expect_download() as d: pg.click('#btnConvert')
        f = f'{OUT}/{name}.zip'; d.value.save_as(f); pg.wait_for_timeout(700); print(name, d.value.suggested_filename, '| dialog:', pg.eval_on_selector('#dlg', 'd => d.open ? d.innerText.replace(/\\n+/g, " ") : ""'))
        if pg.eval_on_selector('#dlg', 'd => d.open'): pg.click('#dlgOk')
        if not d.value.suggested_filename.endswith('.zip'):
            w = wave.open(f); print('    single', w.getframerate(), w.getnchannels(), w.getnframes()); return
        return show(f)
    # 名前はそのまま（標準）：1個 → WAV、複数 → ZIP
    pg.set_input_files('#inZip', glob.glob(SRC + '/loose/Duel*')); pg.wait_for_selector('.asg'); pg.wait_for_timeout(600); print(pg.inner_text('#sumBar'), '/', pg.inner_text('#btnConvert')); pg.screenshot(path=f'{OUT}/one.png', full_page=True); conv('one')
    pg.click('#btnClear'); pg.set_input_files('#inZip', SRC + '/loose/broken_blaster.mp3'); pg.wait_for_selector('.asg'); pg.click('#btnConvert'); pg.wait_for_selector('#dlg[open]'); print('broken:', pg.inner_text('#dlgBody')); pg.click('#dlgOk'); pg.wait_for_timeout(600)
    pg.click('#btnClear'); pg.set_input_files('#inZip', sorted(glob.glob(SRC + '/loose/*'))); pg.wait_for_selector('.asg'); pg.wait_for_timeout(1500); print(pg.inner_text('#sumBar')); pg.screenshot(path=f'{OUT}/many.png', full_page=True); conv('many')
    pg.click('#btnClear'); pg.set_input_files('#inFolder', SRC + '/Music'); pg.wait_for_selector('.asg'); print('music checked', pg.is_checked('[data-inc="0"]')); conv('music_keep')
    # ボード用の名前にする
    pg.click('#btnClear'); pg.set_input_files('#inZip', sorted(glob.glob(SRC + '/loose/*'))); pg.wait_for_selector('.asg'); pg.click('[data-v="0"]'); pg.wait_for_timeout(2500)
    print({r.get_attribute('data-rel'): r.input_value() for r in pg.locator('select[data-asg]').all()})
    pg.screenshot(path=f'{OUT}/loose.png', full_page=True)
    pg.locator('select[data-asg][data-rel="abc.mp3"]').select_option('stab'); pg.locator('[data-name]').fill('Dark Saber'); pg.locator('[data-name]').press('Tab')
    pg.locator('[data-ply]').first.click(); pg.wait_for_timeout(150); print('playing', pg.locator('.ply.on').count())
    conv('loose_proffie')
    pg.click('[data-tgt=xeno3]'); conv('loose_xeno3'); pg.click('[data-tgt=proffie]')
    pg.click('#btnClear'); pg.set_input_files('#inFolder', SRC + '/MyProffie'); pg.wait_for_selector('.font'); pg.wait_for_timeout(800)
    pg.locator('[data-inc="0"]').check(); pg.locator('details.asg summary').click(); pg.screenshot(path=f'{OUT}/mixed.png', full_page=True); conv('mixed_std')
    pg.uncheck('#oStd'); conv('mixed_nostd'); pg.check('#oStd')
    pg.click('#btnClear'); pg.set_input_files('#inFolder', SRC + '/Music'); pg.wait_for_selector('.font'); pg.wait_for_timeout(500)
    pg.locator('[data-asgall]').select_option('track'); print('warn', pg.locator('.warns').inner_text()); conv('music')
    pg.select_option('#langSel', 'en'); pg.wait_for_timeout(200); pg.screenshot(path=f'{OUT}/en.png', full_page=True)
    pg.set_viewport_size({'width': 390, 'height': 800}); print('phone width', pg.evaluate('document.documentElement.scrollWidth'), 'errors', errs)
    b.close()
