// 使い方ガイドの「音の種類とファイル名」の表を、変換の対応表そのものから作る（node src/guide_table.js → JSON）
const fs = require('fs'), path = require('path'), SSC = require('./convert.js');
const LANG = new Function(fs.readFileSync(path.join(__dirname, 'i18n.js'), 'utf8') + ';return LANG;')();
const MAIN = ['hum', 'out', 'in', 'clsh', 'swng', 'swingl', 'swingh', 'blst', 'lock', 'stab', 'force', 'quote', 'font', 'boot', 'track'];
const TX = {ja: {h: 'サウンド', more: 'ほかのサウンドも見る', ex: '同じ種類が2つ以上あるときは、番号が付きます。'}, en: {h: 'Sound', more: 'Show the other sounds', ex: 'When there are two or more of one sound, they are numbered.'}};
const EX = ['clsh/clsh01.wav, clsh/clsh02.wav', 'clash (1).wav, clash (2).wav', 'clash1.wav, clash2.wav'];
const out = {};
for (const l of ['ja', 'en']) {
  const TY = LANG[l].types, cell = n => n ? `<td><code>${n}</code></td>` : '<td class="no">—</td>';
  const row = k => `<tr><th>${TY[k]}</th>${['proffie', 'xeno3', 'cfx'].map(b => cell(k === 'track' ? {proffie: 'tracks/', xeno3: 'track', cfx: 'tracks/'}[b] : SSC.typeName(b, k, SSC.DEFAULT_OPTS))).join('')}</tr>`;
  const tb = ks => `<div class="tw"><table class="nm"><thead><tr><th>${TX[l].h}</th><th>PROFFIE</th><th>XENO3</th><th>CFX</th></tr></thead><tbody>${ks}</tbody></table></div>`;
  const rest = Object.keys(TY).filter(k => !MAIN.includes(k));
  out[l] = tb(MAIN.map(row).join('')) + `<p class="ex">${TX[l].ex}<br>${['PROFFIE', 'XENO3', 'CFX'].map((b, n) => `<span>${b} <code>${EX[n]}</code></span>`).join('')}</p><details><summary>${TX[l].more}</summary>${tb(rest.map(row).join(''))}</details>`;
}
process.stdout.write(JSON.stringify(out));
