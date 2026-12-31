/* =====================================================================
 * 画面
 *  01 SOURCE：音源を入れる → 02 TARGET：変換先 → 03 PREVIEW：変換前 → 変換後 → 04 CONVERT：ZIP
 * ===================================================================== */
const App = {
  entries: [], fonts: [], ignored: 0, busy: false, last: null,
  target: 'proffie', opts: {},

  init(){
    lang = store.get('lang', (navigator.language || '').toLowerCase().startsWith('ja') ? 'ja' : 'en');
    this.target = store.get('target', 'proffie');
    this.opts = Object.assign({}, SSC.DEFAULT_OPTS, store.get('opts2', {}));
    $('langSel').value = lang;
    $('langSel').onchange = e => { lang = e.target.value; store.set('lang', lang); this.renderAll(); };
    $('dlgOk').onclick = () => $('dlg').close();
    $('btnConvert').onclick = () => this.convert();
    $('btnClear2').onclick = () => { this.clearAll(); scrollTo({top: 0, behavior: 'smooth'}); };
    $('mailLink').onclick = e => { e.preventDefault(); this.openMail(); };
    document.addEventListener('click', async e => {
      const b = e.target.closest('.shr-link'); if (!b) return;
      try { await navigator.clipboard.writeText(b.dataset.copy); toast(t('shareCopied')); } catch { toast(t('error')); }
    });
    // ファイルの入力
    $('inFolder').onchange = e => { this.addInput([...e.target.files].map(f => Input.fromFile(f))); e.target.value = ''; };
    $('inZip').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; this.addInput(async () => { const out = []; for (const f of fs) await Input.addFile(out, f, f.name); return out; }); };
    // ページのどこに落としても受け付ける
    let depth = 0;
    window.addEventListener('dragenter', e => { if (this.busy || !e.dataTransfer.types.includes('Files')) return; depth++; document.body.classList.add('dragging'); });
    window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('dragging'); } });
    window.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
    window.addEventListener('drop', e => {
      e.preventDefault(); depth = 0; document.body.classList.remove('dragging');
      if (this.busy) return;
      const dt = e.dataTransfer; const p = Input.fromDrop(dt);
      this.addInput(() => p);
    });
    window.addEventListener('beforeunload', e => { if (this.busy) { e.preventDefault(); e.returnValue = t('leaveWarn'); } });
    this.renderAll();
  },

  /** 入力を足す（配列、または配列を返す関数） */
  async addInput(src){
    this.setStatus(t('loading'));
    try {
      const list = typeof src === 'function' ? await src() : src;
      if (!list.length) { this.setStatus(''); return; }
      // 同じパスは後から入れたほうで置き換える
      const map = new Map(this.entries.map(e => [e.path, e]));
      for (const e of list) map.set(e.path.replace(/\\/g, '/'), Object.assign(e, {path: e.path.replace(/\\/g, '/')}));
      this.entries = [...map.values()];
      this.regroup();
    } catch (err) {
      console.error(err);
      const m = String(err && err.message);
      showDialog(t('error'), m === 'ZIP_ENC' ? t('errEnc') : m === 'NO_DS' ? t('errBrowser') : /ZIP/.test(m) ? t('errZip') : m);
    }
    this.setStatus('');
  },

  regroup(){
    const old = new Map(this.fonts.map(f => [f.root, f]));
    const {fonts, ignored} = SSC.groupFonts(this.entries);
    this.ignored = ignored.length;
    this.fonts = fonts.map(f => {
      const o = old.get(f.root);
      const det = SSC.detect(f);
      // フォルダなしで入れた音声ファイル（WAV・MP3 など）は、1つのフォントとして種類を選んでもらう
      const loose = f.root === '';
      const sys = !loose && SSC.isSystemFolder(f), tracksOnly = !loose && SSC.isTracksOnly(f), extras = !loose && !tracksOnly && !sys && SSC.isExtras(f);
      const fmt = o ? o.fmt : det.format, assign = new Map(o ? o.assign : []);
      if (loose) {
        f.name = o ? o.name : t('looseDef');
        for (const x of f.files) if (SSC.isAudio(x.rel) && !assign.has(x.rel)) assign.set(x.rel, SSC.guessType(x.rel, fmt));
      }
      const same = o && o.files.length === f.files.length;
      return Object.assign(f, {det, sys, tracksOnly, extras, loose, free: loose || extras, keep: o ? o.keep : store.get('keepNames', true), assign, dur: o ? o.dur : new Map(), alias: o ? o.alias : '',
        fmt, include: o ? o.include : loose || (det.format !== this.target && !tracksOnly && !sys && !extras), exclude: new Map(), wavBad: same ? o.wavBad : null, open: o ? o.open : false});
    });
    // 音声ファイルだけのフォルダを入れたとき（ほかに音源がない）は、最初から変換の対象にする
    if (this.fonts.every(f => f.free)) this.fonts.forEach(f => { if (!old.has(f.root)) f.include = true; });
    this.renderAll();
    this.loadFontTxt();
    this.scanFonts();
    this.probeLoose();
  },

  /** ばらばらの音声の長さを調べる。名前で種類が分からず 20 秒以上あるものは BGM とみなす */
  async probeLoose(){
    const f = this.fonts.find(f => f.loose); if (!f) return;
    let n = 0;
    for (const x of f.files) {
      if (!SSC.isAudio(x.rel) || f.dur.has(x.rel) || x.entry.size > 3e8) continue;
      const url = URL.createObjectURL(new Blob([await x.entry.read()]));
      const sec = await new Promise(res => { const a = new Audio(); a.preload = 'metadata'; a.onloadedmetadata = () => res(a.duration); a.onerror = () => res(0); setTimeout(() => res(0), 5000); a.src = url; });
      URL.revokeObjectURL(url);
      f.dur.set(x.rel, Number.isFinite(sec) ? sec : 0); n++;
      if (f.assign.get(x.rel) === '' && sec >= 20 && !(f.touched && f.touched.has(x.rel))) f.assign.set(x.rel, 'track');
    }
    if (n && this.fonts.includes(f)) { this.renderPreview(); this.renderBar(); }
  },
  /** 種類を選ぶ対象：ばらばらの音声は全部、フォントの中は名前で分からなかったものだけ */
  asgFiles(f){
    if (f.loose) return f.files.filter(x => SSC.isAudio(x.rel));
    const un = new Set(SSC.parse(Object.assign({}, f, {assign: null}), f.fmt).unknown.filter(u => u.why === 'unknownName').map(u => u.f));
    return f.files.filter(x => un.has(x));
  },
  setType(f, rels, type){
    f.touched = f.touched || new Set();
    for (const r of rels) { f.assign.set(r, type); f.touched.add(r); }
    if (type) f.include = true;
    this.last = null; this.renderPreview(); this.renderBar();
  },
  /** 44.1kHz／16bit／モノラルの WAV に変換するファイルか */
  needConv(f, x){ return SSC.isAudio(x.rel) && (!SSC.isWav(x.rel) || !!(this.opts.std && f.wavBad && f.wavBad.some(b => b.rel === x.rel && b.fmt !== '?'))); },
  async play(btn, x){
    const cur = this.au; if (cur) { cur.a.pause(); URL.revokeObjectURL(cur.url); this.au = null; document.querySelectorAll('.ply.on').forEach(b => { b.classList.remove('on'); b.textContent = '▶'; b.setAttribute('aria-label', t('asgPlay')); }); if (cur.x === x) return; }
    const url = URL.createObjectURL(new Blob([await x.entry.read()])), a = new Audio(url), me = this.au = {a, url, x};
    btn.classList.add('on'); btn.textContent = '■'; btn.setAttribute('aria-label', t('asgStop'));
    const end = () => { if (this.au === me) { this.au = null; URL.revokeObjectURL(url); document.querySelectorAll('.ply.on').forEach(b => { b.classList.remove('on'); b.textContent = '▶'; }); } };
    a.onended = end; a.play().catch(end);
  },
  /** ファイル名の扱いを選ぶボタン（音声ファイルだけのとき） */
  modeHtml(f, fi){
    if (!f.free) return '';
    const T = SSC.label(this.target), b = (k, s) => `<button class="btn small${f.keep === k ? ' on' : ''}" data-keep="${fi}" data-v="${k ? 1 : 0}" aria-pressed="${f.keep === k}">${esc(s)}</button>`;
    return `<div class="nmode"><span>${t('nmT')}</span>${b(true, t('nmKeep'))}${b(false, t('nmBoard', {tgt: T}))}${f.keep ? `<small>${esc(t('nmKeepHint', {tgt: T}))}</small>` : ''}</div>`;
  },
  plyHtml(x, fi){ const on = this.au && this.au.x === x; return `<button class="ply${on ? ' on' : ''}" data-ply="${fi}" data-rel="${esc(x.rel)}" aria-label="${t(on ? 'asgStop' : 'asgPlay')}">${on ? '■' : '▶'}</button>`; },
  keepHtml(f, fi, pl){
    const mm = s => s ? `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}` : '';
    return `<div class="asg"><div class="asg-l" style="margin-top:0" data-asgl="${fi}">${pl.items.map(i => `<div class="asg-r">${this.plyHtml(i.src, fi)}<span class="nm">${esc(i.src.rel)}</span><span class="arr">→</span><span class="nm out">${esc(i.out)}</span><span class="du mono">${mm(f.dur.get(i.src.rel))}</span></div>`).join('')}</div></div>`;
  },
  asgHtml(f, fi){
    const fs = this.asgFiles(f); if (!fs.length) return '';
    const TY = t('types'), T = SSC.label(this.target), nm = k => { const n = SSC.typeName(this.target, k, this.opts); return n ? t('tyFmt', {n, d: TY[k]}) : t('tyNo', {d: TY[k], tgt: T}); };
    const opt = v => `<option value="">${t('asgNone')}</option>` + Object.keys(TY).map(k => `<option value="${k}"${k === v ? ' selected' : ''}>${esc(nm(k))}</option>`).join('');
    const mm = s => s ? `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}` : '';
    const body = `<div class="asg-h">${f.loose ? `<b>${t('asgT')}</b>` : ''}<span class="hsp"></span><label><small>${t('asgAll')}</small><select data-asgall="${fi}">${opt('')}</select></label></div>
      ${f.loose ? `<small>${t('asgHint')}</small>` : ''}
      <div class="asg-l" data-asgl="${fi}">${fs.map(x => { const v = f.assign.get(x.rel) || ''; return `<div class="asg-r${v ? '' : ' none'}">${this.plyHtml(x, fi)}<span class="nm">${esc(x.rel)}</span><span class="du mono">${mm(f.dur.get(x.rel))}</span><select data-asg="${fi}" data-rel="${esc(x.rel)}" aria-label="${esc(x.rel)}">${opt(v)}</select></div>`; }).join('')}</div>`;
    return f.loose ? `<div class="asg">${body}</div>` : `<details class="asg" data-asgd="${fi}"${f.open || f.extras ? ' open' : ''}><summary>${esc(t('asgMore', {n: fs.length}))}</summary>${body}</details>`;
  },

  /** Xeno3 の SD にある font.txt（「34 darksaber」の一覧）から音源の名前を拾う */
  async loadFontTxt(){
    let changed = false;
    for (const e of this.entries.filter(e => /(^|\/)font\.txt$/i.test(e.path))) {
      const dir = e.path.replace(/\/?font\.txt$/i, '');
      let text = ''; try { text = new TextDecoder().decode(await e.read()); } catch { continue; }
      for (const line of text.split(/\r?\n/)) {
        const m = /^\s*(\d+)\s+(.+?)\s*$/.exec(line); if (!m) continue;
        const f = this.fonts.find(f => f.name === m[1] && f.root === (dir ? dir + '/' : '') + m[1]);
        if (f && !f.alias) { f.alias = m[2]; changed = true; }
      }
    }
    if (changed) this.renderPreview();
  },

  /** WAV の形式チェックと、Proffie の別名の重複チェック（どちらも中身を読むので後から） */
  async scanFonts(){
    const job = this.scanJob = {};
    for (const f of this.fonts) {
      if (f.wavBad) continue;
      const wavs = f.files.filter(x => SSC.isWav(x.rel)), bad = [];
      let i = 0;
      const worker = async () => {
        while (i < wavs.length) {
          const x = wavs[i++];
          try { const info = Wav.info(await x.entry.head(65536)); if (!Wav.isStd(info)) bad.push({rel: x.rel, fmt: Wav.fmt(info)}); } catch { bad.push({rel: x.rel, fmt: '?'}); }
        }
      };
      await Promise.all([1, 2, 3, 4, 5, 6].map(worker));
      if (job !== this.scanJob) return;
      f.wavBad = bad;
      this.renderPreview(); this.renderBar();
    }
    await this.checkDupes();
  },
  async checkDupes(){
    let changed = false;
    for (const f of this.fonts) {
      if (f.fmt !== 'proffie' || f.exclude.has('proffie')) continue;
      const pl = SSC.plan(f, 'proffie', this.target, this.opts);
      f.exclude.set('proffie', pl.mixed.length ? await SSC.findMixedDupes(pl, x => x.entry.read()) : new Set());
      if (f.exclude.get('proffie').size) changed = true;
    }
    if (changed) { this.renderPreview(); this.renderBar(); }
  },

  /** ファイル名をそのままにする（WAV に変換するだけ）か */
  isKeep(f){ return !!(f.free && f.keep); },
  planFor(f){
    if (this.isKeep(f)) {
      const au = f.files.filter(x => SSC.isAudio(x.rel)), bad = f.files.filter(x => /\.aiff?$/i.test(x.rel));
      const pl = {items: au.map(x => ({out: SSC.isWav(x.rel) ? x.rel : x.rel.replace(/\.[^.\/]+$/, '.wav'), src: x, type: 'wav', note: ''})), extra: [], warnings: [], unmapped: bad.map(x => ({out: '_unmapped/' + x.rel, src: x, why: 'notWav'}))};
      SSC.uniquePaths(pl.items.concat(pl.unmapped));
      return pl;
    }
    const pl = SSC.plan(f, f.fmt, this.target, Object.assign({}, this.opts, {exclude: f.exclude.get(f.fmt), xenoKey: /^\d+$/.test(f.name) && f.alias ? f.alias : f.name}));
    SSC.uniquePaths(pl.items.concat(pl.extra).concat(pl.unmapped));
    return pl;
  },

  /* ---------- 描画 ---------- */
  renderAll(){
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-t]').forEach(el => el.innerHTML = t(el.dataset.t));
    $('shopLink').href = shopUrl();
    $('shareFoot').innerHTML = `<span>Share</span>${shareHtml(t('shareText'))}`;
    this.renderSource(); this.renderTarget(); this.renderPreview(); this.renderBar();
  },
  setStatus(s){ $('status').textContent = s; },

  renderSource(){
    const n = this.fonts.length, files = this.fonts.reduce((a, f) => a + f.files.length, 0);
    $('srcInfo').innerHTML = n ? `<span class="mono badge">${esc(this.fonts.every(f => f.loose) ? `${files} ${t('files')}` : t('loaded', {fonts: n, files}))}</span>${this.ignored ? ` <small>${esc(t('ignored', {n: this.ignored}))}</small>` : ''} <button class="btn tiny" id="btnClear">${t('clear')}</button>` : '';
    const c = $('btnClear'); if (c) c.onclick = () => this.clearAll();
    $('drop').classList.toggle('has', n > 0);
  },

  renderTarget(){
    $('tgts').innerHTML = SSC.TARGETS.map(id => {
      const F = SSC.FORMATS[id];
      return `<button class="tgt${id === this.target ? ' on' : ''}" data-tgt="${id}" aria-pressed="${id === this.target}"><b>${F.label}</b><span>${esc(F.full)}</span><code class="mono">${esc(t('tgtEx')[id])}</code></button>`;
    }).join('');
    $('tgts').querySelectorAll('[data-tgt]').forEach(b => b.onclick = () => {
      const prev = this.target; this.target = b.dataset.tgt; store.set('target', this.target);
      // 「変換先と同じ形式なので外す」を付け直す
      for (const f of this.fonts) { if (f.loose) continue; if (f.fmt === this.target) f.include = false; else if (f.fmt === prev && !f.tracksOnly && !f.sys && !f.extras) f.include = true; }
      this.last = null; this.renderTarget(); this.renderOpts(); this.renderPreview(); this.renderBar();
    });
    this.renderOpts();
  },
  renderOpts(){
    const o = this.opts, tg = this.target;
    $('opts').innerHTML = `
      ${tg === 'proffie' ? `<label class="inl">${t('optDigits')} <select id="oDigits">${[1, 2, 3].map(d => `<option value="${d}"${o.digits === d ? ' selected' : ''}>${['1, 2, 3', '01, 02, 03', '001, 002, 003'][d - 1]}</option>`).join('')}</select></label>
` : ''}
      <label class="chk"><input type="checkbox" id="oStd"${o.std ? ' checked' : ''}>${t('optStd')}</label>
      ${tg === 'cfx' ? `<label class="chk"><input type="checkbox" id="oMelt"${o.meltToDrag ? ' checked' : ''}>${t('optMelt')}</label>` : ''}
      ${tg === 'xeno3' ? `<label class="chk"><input type="checkbox" id="oXIni"${o.xenoIni ? ' checked' : ''}>${t('optXenoIni')}</label>` : ''}`;
    const save = () => { store.set('opts2', {digits: o.digits, meltToDrag: o.meltToDrag, xenoIni: o.xenoIni, std: o.std}); this.last = null; this.renderPreview(); this.renderBar(); };
    if ($('oDigits')) $('oDigits').onchange = e => { o.digits = +e.target.value; save(); };
    $('oStd').onchange = e => { o.std = e.target.checked; save(); };
    if ($('oXIni')) $('oXIni').onchange = e => { o.xenoIni = e.target.checked; save(); };
    if ($('oMelt')) $('oMelt').onchange = e => { o.meltToDrag = e.target.checked; save(); };
  },

  /** 一覧を短く：1つなら名前、複数なら「最初 … 最後」 */
  span(list){
    if (!list.length) return '';
    const n = s => esc(s.replace(/\.wav$/i, ''));
    return list.length === 1 ? n(list[0]) : `${n(list[0])}<i>〜</i>${n(list[list.length - 1])}`;
  },

  renderPreview(){
    const el = $('preview');
    if (!this.fonts.length) { el.innerHTML = `<p class="hint empty">${t('noFonts')}</p>`; return; }
    const tgtLabel = SSC.label(this.target);
    const scr = {}; el.querySelectorAll('[data-asgl]').forEach(d => scr[d.dataset.asgl] = d.scrollTop);
    el.innerHTML = this.fonts.map((f, fi) => {
      const pl = this.planFor(f), keep = this.isKeep(f);
      const wavItems = pl.items.filter(i => SSC.isWav(i.out));
      // 種類ごとにまとめる
      const groups = new Map();
      for (const it of pl.items) { if (!groups.has(it.type)) groups.set(it.type, []); groups.get(it.type).push(it); }
      const rows = [...groups].map(([type, its]) => {
        const unv = its.some(i => i.note === 'unverified');
        return `<tr${unv ? ' class="unv"' : ''}><td class="mono ty">${esc(type)}${unv ? ` <span class="warnmark" title="${esc(t('unverifiedTip'))}">⚠</span>` : ''}</td>
          <td class="mono">${this.span(its.map(i => i.src.rel))}</td><td class="arr">→</td><td class="mono to">${this.span(its.map(i => i.out))}</td><td><span class="badge">${its.length}</span></td></tr>`;
      }).join('');
      const extra = pl.extra.map(x => `<tr class="add"><td class="mono ty">+</td><td></td><td class="arr">→</td><td class="mono to">${esc(x.out)}</td><td></td></tr>`).join('');
      const warns = this.warnings(f, pl);
      const conv = pl.items.filter(i => this.needConv(f, i.src)).length;
      if (!this.opts.std && f.wavBad && f.wavBad.length) warns.push(t('wFormat', {n: f.wavBad.length, f: f.wavBad[0].rel, fmt: f.wavBad[0].fmt}));
      if (f.fmt === this.target && !f.free && !f.include) warns.unshift(t('same'));
      if (f.tracksOnly) warns.unshift(t('wTracksOnly'));
      if (f.sys) warns.unshift(t('wSystem'));
      if (f.extras && !f.include) warns.unshift(t('wExtras'));
      const fmtSel = Object.values(SSC.FORMATS).map(F => `<option value="${F.id}"${F.id === f.fmt ? ' selected' : ''}>${F.label}${F.inputOnly ? ' *' : ''}</option>`).join('');
      const all = pl.items.concat(pl.extra.map(x => ({out: x.out, src: {rel: '(new)'}}))).map(i => `${i.src.rel}  →  ${i.out}`).join('\n');
      const un = pl.unmapped.map(u => `<li><span class="mono">${esc(u.src.rel)}</span> <small>— ${esc(t('why')[u.why] || u.why)}</small></li>`).join('');
      return `<section class="font${f.include ? '' : ' off'}${f.extras ? ' ask' : ''}" data-fi="${fi}">
        <div class="font-h">
          <label class="chk"><input type="checkbox" data-inc="${fi}"${f.include ? ' checked' : ''}><span class="sr">${t('include')}</span></label>
          ${f.loose && keep ? `<b class="fname">${t('looseT')}</b>` : f.loose ? `<label><small>${t('looseName')}</small> <input type="text" class="fname-in" data-name="${fi}" value="${esc(f.name)}" maxlength="40"></label>` : `<b class="fname">${esc(f.name)}</b>`}${f.alias ? `<span class="falias">${esc(f.alias)}</span>` : ''}<small class="mono froot">${esc(f.root)}</small>
          <span class="hsp"></span>
          ${f.free ? '' : `<label class="mono fsel"><span>${t('detected')}</span><select data-fmt="${fi}" aria-label="${t('detected')}">${fmtSel}</select></label>`}
          <span class="mono farrow">→ <b>${keep ? 'WAV' : tgtLabel}</b></span>
        </div>
        <div class="fstats mono"><span>${f.files.length} ${t('files')}</span><span class="ok">${wavItems.length} ${t('converted')}</span>${pl.unmapped.length ? `<span class="wn">${pl.unmapped.length} ${t('unmapped')}</span>` : ''}${SSC.FORMATS[f.fmt].inputOnly && !f.free ? `<span>* ${t('inputOnly')}</span>` : ''}</div>
        ${conv ? `<p class="info">${esc(t('wToStd', {n: conv}))}</p>` : ''}
        ${this.modeHtml(f, fi)}
        ${keep ? this.keepHtml(f, fi, pl) : this.asgHtml(f, fi)}
        ${warns.length ? `<ul class="warns">${warns.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
        ${keep ? '' : `<div class="tw"><table class="map"><thead><tr><th>${t('colType')}</th><th>${t('colFrom')}</th><th></th><th>${t('colTo')} (${tgtLabel})</th><th></th></tr></thead><tbody>${rows}${extra}</tbody></table></div>`}
        ${un ? `<details class="unm"><summary>${t('unmappedT')}（${pl.unmapped.length}）</summary><ul>${un}</ul></details>` : ''}
        ${keep ? '' : `<details class="all"><summary>${t('showAll')}</summary><pre class="log">${esc(all)}</pre></details>`}
      </section>`;
    }).join('');
    el.querySelectorAll('[data-inc]').forEach(c => c.onchange = () => { this.fonts[+c.dataset.inc].include = c.checked; this.last = null; this.renderPreview(); this.renderBar(); });
    el.querySelectorAll('[data-asgl]').forEach(d => d.scrollTop = scr[d.dataset.asgl] || 0);
    el.querySelectorAll('[data-keep]').forEach(b => b.onclick = () => { const f = this.fonts[+b.dataset.keep]; f.keep = b.dataset.v === '1'; f.include = true; store.set('keepNames', f.keep); this.last = null; this.renderPreview(); this.renderBar(); });
    el.querySelectorAll('[data-asgd]').forEach(d => d.ontoggle = () => { this.fonts[+d.dataset.asgd].open = d.open; });
    el.querySelectorAll('[data-asg]').forEach(s => s.onchange = () => this.setType(this.fonts[+s.dataset.asg], [s.dataset.rel], s.value));
    el.querySelectorAll('[data-asgall]').forEach(s => s.onchange = () => { const f = this.fonts[+s.dataset.asgall]; if (s.value) this.setType(f, this.asgFiles(f).map(x => x.rel), s.value); });
    el.querySelectorAll('[data-ply]').forEach(b => b.onclick = () => this.play(b, this.fonts[+b.dataset.ply].files.find(x => x.rel === b.dataset.rel)));
    el.querySelectorAll('[data-name]').forEach(i => i.onchange = () => { const f = this.fonts[+i.dataset.name]; f.name = i.value.trim().replace(/[<>:"|?*\\/;]/g, '_').replace(/\s+/g, '_') || t('looseDef'); i.value = f.name; this.last = null; this.renderPreview(); this.renderBar(); });
    el.querySelectorAll('[data-fmt]').forEach(s => s.onchange = async () => {
      const f = this.fonts[+s.dataset.fmt]; f.fmt = s.value; this.last = null;
      this.renderPreview(); this.renderBar(); await this.checkDupes();
    });
  },

  /** 注意書き。BGM だけのときと、くり返す音に MP3 などを使ったときは専用の案内を出す */
  warnings(f, pl){
    if (this.isKeep(f)) return pl.items.some(i => /[^\x20-\x7e]/.test(i.out)) ? [t('wKeepName')] : [];
    const only = pl.items.length > 0 && pl.items.every(i => i.type === 'track');
    const w = pl.warnings.filter(x => !(only && x.key === 'wNoHum')).map(x => t(x.key, x.args));
    if (only && !f.tracksOnly && this.target !== 'xeno3') w.unshift(t('wTracksHow'));
    const lp = pl.items.filter(i => /^(hum|swingh|swingl|lock|drag|melt|lb)$/.test(i.type) && SSC.isAudio(i.src.rel) && !SSC.isWav(i.src.rel)).map(i => i.src.rel);
    if (lp.length) w.push(t('wLoop', {f: lp.slice(0, 3).join(', ') + (lp.length > 3 ? ' …' : '')}));
    return w;
  },

  /** 入れた音源をすべて外す（元のファイルには触らない） */
  clearAll(){
    if (this.au) { this.au.a.pause(); URL.revokeObjectURL(this.au.url); this.au = null; }
    this.entries = []; this.fonts = []; this.ignored = 0; this.last = null; this.renderAll();
  },
  selected(){ return this.fonts.filter(f => f.include); },
  renderBar(){
    const sel = this.selected();
    const files = sel.reduce((a, f) => { const pl = this.planFor(f); return a + pl.items.length + pl.extra.length + pl.unmapped.length; }, 0);
    const keepAll = sel.length > 0 && sel.every(f => this.isKeep(f)), one = files === 1 ? this.planFor(sel[0]).items[0] : null;
    $('sumBar').textContent = one ? t('sumOne', {a: one.src.rel, b: one.out.split('/').pop()}) : keepAll ? t('sumZip', {n: files}) : sel.length ? t('sumBar', {fonts: sel.length, files, tgt: SSC.label(this.target)}) : (this.fonts.length ? t('nothing') : '');
    $('btnConvert').disabled = !sel.length || this.busy;
    $('btnClear2').hidden = !this.fonts.length; $('btnClear2').disabled = !!this.busy;
    const r = $('result');
    if (this.last) {
      r.hidden = false;
      r.innerHTML = `<div class="done-h"><b class="disp">${t('done')}</b><span>${esc(t('doneSub', {name: this.last.name, size: fmtSize(this.last.blob.size)}))}</span>
        <button class="btn small" id="btnAgain">${t('again')}</button></div>
        <details><summary>${t('logT')}</summary><pre class="log">${esc(this.last.log)}</pre></details>`;
      $('btnAgain').onclick = () => download(this.last.name, this.last.blob);
    } else r.hidden = true;
  },

  /* ---------- 変換 ---------- */
  async convert(){
    const sel = this.selected(); if (!sel.length || this.busy) return;
    this.busy = true; document.body.classList.add('is-busy'); this.renderBar();
    const tg = this.target, T = SSC.label(tg);
    const jobs = [];
    const log = [`Saber Sound Converter ${APP_VER}`, `${fmtDate()}  →  ${T}`, `Options: ${JSON.stringify({digits: this.opts.digits, meltToDrag: this.opts.meltToDrag, xenoIni: this.opts.xenoIni, std: this.opts.std})}`, ''];
    const used = new Set();
    for (const f of sel) {
      const pl = this.planFor(f);
      // 元のフォルダ名のまま（ユーザーが必要ならリネーム）。Xeno3 以外へは、番号フォルダなら font.txt の名前を使う
      const base = tg === 'xeno3' ? f.name : (f.alias || f.name);
      let dir = base.replace(/[<>:"|?*\\/]/g, '_') || 'font', k = 2;
      while (used.has(dir.toLowerCase())) dir = `${base}_${k++}`;
      used.add(dir.toLowerCase());
      const keep = this.isKeep(f), pre = keep && sel.length === 1 ? '' : dir + '/';   // そのままの名前で 1 組だけなら、余計なフォルダを作らない
      log.push(`==== ${f.name}${f.alias ? ' ' + f.alias : ''}  (${f.root || '/'})  ${keep ? 'WAV' : `${SSC.label(f.fmt)} → ${T}`}  [${pre}]`);
      for (const w of this.warnings(f, pl)) log.push(`! ${w}`);
      if (f.wavBad && f.wavBad.length) { log.push(`! ${t('wFormat', {n: f.wavBad.length, f: f.wavBad[0].rel, fmt: f.wavBad[0].fmt})}`); for (const b of f.wavBad) log.push(`    ${b.rel}  ${b.fmt}`); }
      for (const it of pl.items) { const conv = this.needConv(f, it.src); jobs.push({path: pre + it.out, src: it.src, conv, raw: pre + (keep ? '' : '_unmapped/') + it.src.rel}); log.push(`  ${it.src.rel}  →  ${it.out}${conv ? '   [44.1kHz/16bit/mono]' : ''}${it.note === 'unverified' ? '   [unverified]' : it.note === 'copy' ? '   [copy]' : ''}`); }
      for (const x of pl.extra) { jobs.push({path: `${dir}/${x.out}`, text: x.text}); log.push(`  (new)  →  ${x.out}${x.out === 'fontconfig.ini' ? '   ' + x.text : ''}`); }
      for (const u of pl.unmapped) { jobs.push({path: pre + u.out, src: u.src}); log.push(`  ${u.src.rel}  →  ${u.out}   [${t('why')[u.why] || u.why}]`); }
      log.push('');
    }
    const fails = []; let logText = '';
    this.busyShow(true);
    try {
      const zw = Zip.writer(), enc = new TextEncoder(); let single = null;
      for (let i = 0; i < jobs.length; i++) {
        const j = jobs[i];
        this.busyStep(i, jobs.length, j.path);
        let data = j.text != null ? enc.encode(j.text) : await j.src.entry.read(), path = j.path;
        if (j.conv) {
          // 読めない音声は止めずに、元のまま残す（WAV は同じ場所、MP3 などは _unmapped）
          try { data = await Pcm.toStd(data); } catch (e) { fails.push(j.src.rel); if (!SSC.isWav(j.src.rel)) path = j.raw; }
        }
        if (jobs.length === 1 && j.src) { single = {name: path.split('/').pop(), data}; break; }
        zw.add(path, data);
        if (j.conv || i % 8 === 7) await new Promise(r => setTimeout(r));
      }
      if (fails.length) log.push(`! ${t('wFail', {n: fails.length, f: fails.join(', ')})}`);
      logText = log.join('\r\n');
      if (single && fails.length) { showDialog(t('error'), t('wFail1', {f: fails[0]})); return; }
      const keepAll = sel.every(f => this.isKeep(f));
      if (!single && !keepAll) zw.add('conversion_log.txt', enc.encode('﻿' + logText));
      this.busyStep(jobs.length, jobs.length, '');
      // 1 ファイルだけなら WAV をそのまま、複数なら ZIP
      const blob = single ? new Blob([single.data], {type: 'audio/wav'}) : zw.finish();
      const name = single ? single.name : keepAll ? `${sel.length === 1 && !sel[0].loose ? sel[0].name + '_WAV' : 'WAV_' + stamp()}.zip` : sel.length === 1 ? `${sel[0].name}_${T}.zip` : `SoundFonts_${T}_${stamp()}.zip`;
      this.last = {name, blob, log: logText};
      download(name, blob);
      if (fails.length) showDialog(t('done'), t('wFail', {n: fails.length, f: fails.slice(0, 5).join(', ') + (fails.length > 5 ? ' …' : '')}));
    } catch (err) {
      console.error(err);
      const m = String(err && err.message);
      showDialog(t('error'), m === 'ZIP_TOO_BIG' ? t('errBig') : m === 'ZIP_ENC' ? t('errEnc') : m);
    } finally {
      await new Promise(r => setTimeout(r, 350));
      this.busyShow(false);
      this.busy = false; document.body.classList.remove('is-busy');
      this.renderBar();
    }
  },
  busyShow(on){ const b = $('busy'); b.classList.toggle('on', on); if (on) this.busyStep(0, 1, ''); },
  busyStep(i, n, path){
    const p = Math.floor(i / Math.max(1, n) * 100);
    $('busyFill').style.width = p + '%'; $('busyPct').textContent = p;
    $('busyStep').textContent = `${t('busy')} ${t('busyRead', {i, n})}`;
    $('busySub').textContent = path;
  },

  openMail(){
    const ua = navigator.userAgentData;
    const browser = ua && ua.brands ? ua.brands.filter(x => !/Not/.test(x.brand)).map(x => `${x.brand} ${x.version}`).join(', ') + ` / ${ua.platform}` : navigator.userAgent;
    const info = ['', '', '----', `Saber Sound Converter ${APP_VER}`, `Browser: ${browser}`, `Language: ${lang}`];
    location.href = `mailto:${SHOP.mail.join('@')}?subject=${encodeURIComponent(t('mailSubject'))}&body=${encodeURIComponent(t('mailBody') + info.join('\n'))}`;
  }
};
