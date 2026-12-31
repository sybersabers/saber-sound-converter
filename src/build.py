#!/usr/bin/env python3
"""src/ の部品を組み立てて、公開用の index.html を作る。
使い方：python3 src/build.py   （リポジトリのどこから実行してもよい）"""
from pathlib import Path
src = Path(__file__).resolve().parent
parts = ['i18n.js', 'convert.js', 'zip.js', 'core.js', 'app.js']
js = "'use strict';\n" + "\n".join((src / f).read_text(encoding='utf-8').replace("if (typeof module !== 'undefined')", "// (Node のテスト用)\nif (typeof module !== 'undefined')") for f in parts)
html = (src / 'shell.html').read_text(encoding='utf-8')
html = html.replace('/*__FONTS__*/', (src / 'fonts.css').read_text(encoding='utf-8')).replace('/*__SCRIPTS__*/', js)
(src.parent / 'index.html').write_text(html, encoding='utf-8')
print('built', src.parent / 'index.html', len(html), 'bytes')

# 使い方ガイド（guide/index.html）。音の名前の表は変換の対応表から作る（Node が必要）
import json, subprocess
tb = json.loads(subprocess.run(['node', str(src / 'guide_table.js')], capture_output=True, text=True, check=True).stdout)
g = (src / 'guide.html').read_text(encoding='utf-8').replace('/*__FONTS__*/', (src / 'fonts.css').read_text(encoding='utf-8'))
for l, h in tb.items(): g = g.replace(f'<!--TABLE:{l}-->', h)
(src.parent / 'guide').mkdir(exist_ok=True)
(src.parent / 'guide' / 'index.html').write_text(g, encoding='utf-8')
print('built', src.parent / 'guide' / 'index.html')
