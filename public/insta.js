// ---- Admin → 📸 Instagram: diseñador manual de Matchday / Resultado / Próximo partido ----
// Todo se dibuja en un <canvas> en el navegador (sin IA, sin servidor). Los datos salen del calendario de la web
// y se pueden cambiar a mano; cada elemento se arrastra con el dedo o el ratón. Se descarga en PNG o se comparte.
(() => {
  'use strict';
  const TZ = 'Europe/Madrid';
  const $ = (s, r = document) => r.querySelector(s);
  const FM = { story: { w: 1080, h: 1920 }, post: { w: 1080, h: 1080 } };
  const FONT = '"Barlow Condensed",Impact,"Arial Narrow",sans-serif';
  const COL = { win: '#3ecf6e', draw: '#e2ab2c', lose: '#e0474c' };
  const st = { fmt: 'story', tipo: 'matchday', j: '', local: true, bg: 'cesped', dark: 45, frame: true, accent: '#e2ab2c', ink: '#f6eedb',
    league: '3ª B DOMINGO TARDE · GRUPO 1', footer: '#VamosGarra', photo: '', els: [], sel: null, mvpName: '', mvpPhoto: '', prev: null,
    convPhoto: '', imgs: {}, conv: { por: [], def: [], med: [], del: [] } };
  let previewing = false; // la lista de la convocatoria solo enseña las posiciones vacías en pantalla, no en la imagen final
  const CONV_KEY = 'rgConvocatoria';
  const CONV_SEC = [['por', 'PORTEROS'], ['def', 'DEFENSAS'], ['med', 'CENTROCAMPISTAS'], ['del', 'DELANTEROS']];
  try { const sv = JSON.parse(localStorage.getItem(CONV_KEY) || 'null'); if (sv) for (const [k] of CONV_SEC) if (Array.isArray(sv[k])) st.conv[k] = sv[k].slice(0, 12).map(r => ({ n: String(r.n || '').slice(0, 3), name: String(r.name || '').slice(0, 20) })); } catch (e) { /* sin guardado previo */ }
  const saveConv = () => { try { localStorage.setItem(CONV_KEY, JSON.stringify(st.conv)); } catch (e) { /* sin almacenamiento */ } };
  let built = false, drag = null, raf = 0, nid = 0;

  const SS = () => (typeof S !== 'undefined' ? S : { calendar: [], next: {}, crests: [] });
  const nrm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const todayMad = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
  const fmtDate = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '').toUpperCase() : '';
  const initials = n => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

  // ---- imágenes (con caché) ----
  const cache = new Map();
  const getImg = src => {
    if (!src) return Promise.resolve(null);
    if (!cache.has(src)) cache.set(src, new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; }));
    return cache.get(src);
  };

  // ---- quitar fondo (IA dentro del navegador: @imgly/background-removal) ----
  // La 1ª vez descarga el modelo (~40 MB) y luego queda en la caché del navegador. Las fotos no salen del móvil/ordenador.
  const BG_LIBS = ['https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm', 'https://esm.sh/@imgly/background-removal@1.7.0'];
  const BG_MODEL = 'isnet_quint8'; // ~40 MB, rápido también en móvil. Con 'isnet_fp16' (~80 MB) saca mejor el pelo
  let bgLib = null, cutQ = Promise.resolve();
  const loadBg = () => bgLib || (bgLib = (async () => {
    let err;
    for (const u of BG_LIBS) { try { const m = await import(u), fn = m.removeBackground || m.default; if (typeof fn === 'function') return fn; } catch (e) { err = e; } }
    throw err || new Error('sin librería');
  })().catch(e => { bgLib = null; throw e; }));
  const canvasBlob = (cv, type, q) => new Promise(ok => cv.toBlob(ok, type, q));
  function hasAlpha(img) { // ¿ya viene con fondo transparente (PNG recortado)?
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d'); c.drawImage(img, 0, 0, 64, 64);
    const d = c.getImageData(0, 0, 64, 64).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) n++;
    return n > 64 * 64 * .04;
  }
  async function shrink(img, max) { // las fotos del móvil son enormes: se bajan a 1600 px para ir rápido y gastar poca memoria
    const r = Math.min(1, max / Math.max(img.width, img.height)), cv = document.createElement('canvas'); cv.width = Math.round(img.width * r); cv.height = Math.round(img.height * r);
    const c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.drawImage(img, 0, 0, cv.width, cv.height);
    return canvasBlob(cv, 'image/jpeg', .92);
  }
  async function trimAlpha(blob) { // recorta los bordes transparentes: la caja de la imagen queda ajustada al jugador
    const img = await getImg(URL.createObjectURL(blob)); if (!img) return blob;
    const W = img.width, H = img.height, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d'); c.drawImage(img, 0, 0);
    const d = c.getImageData(0, 0, W, H).data; let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    if (x1 < 0) return blob;
    const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1; o.getContext('2d').drawImage(cv, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
    return canvasBlob(o, 'image/png');
  }
  async function cutOut(src) { // devuelve la URL de la imagen sin fondo, o '' si ya era transparente
    const img = await getImg(src); if (!img) throw new Error('No se pudo leer la imagen');
    if (hasAlpha(img)) return '';
    const rm = await loadBg(), inp = await shrink(img, 1600);
    const out = await rm(inp, { model: BG_MODEL, output: { format: 'image/png' },
      progress: (k, a, t) => say(String(k).startsWith('fetch') ? 'Descargando el recortador (solo la 1ª vez)… ' + (t ? Math.round(a / t * 100) + '%' : '') : 'Quitando el fondo…') });
    return URL.createObjectURL(await trimAlpha(out));
  }
  // Se encolan: si se suben dos fotos seguidas, se recortan una detrás de otra (el móvil no aguanta dos a la vez)
  const cutImage = src => (cutQ = cutQ.then(async () => {
    say('Quitando el fondo…');
    try { const u = await cutOut(src); say(u ? 'Fondo quitado ✔ Ajusta el tamaño y la posición.' : 'Esa imagen ya tiene el fondo transparente.'); return u; }
    catch (e) { console.warn('quitar fondo:', e); say('No se pudo quitar el fondo (hace falta internet la primera vez). Queda la foto original; prueba «✂ Quitar fondo» en un rato.'); return ''; }
  }));

  // ---- datos del partido elegido ----
  const cal = () => (SS().calendar || []).slice().sort((a, b) => a.j - b.j);
  function crestSrc(rival) {
    const s = SS(), c = (s.crests || []).find(x => nrm(x.name) === nrm(rival));
    if (c) return '/api/crest/' + c.id + '?v=' + c.v;
    const nx = s.next || {};
    return nx.crest && nrm(nx.rival) === nrm(rival) ? nx.crest : '';
  }
  function matchInfo() {
    const s = SS(), m = cal().find(x => String(x.j) === String(st.j)) || {}, nx = s.next || {};
    let time = m.time || '', field = m.field || '';
    if (nx.rival && nrm(nx.rival) === nrm(m.rival)) {
      if (!field) field = nx.field || '';
      if (!time && nx.date) { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nx.date)).map(x => [x.type, x.value])); if (p.hour) time = p.hour + ':' + p.minute; }
    }
    const r = /^(\d+)\s*-\s*(\d+)$/.exec(String(m.result || '').trim());
    return { j: m.j, rival: m.rival || '', date: m.date || '', time, field, gf: r ? +r[1] : null, gc: r ? +r[2] : null, crest: crestSrc(m.rival) };
  }
  function defaultJ(tipo) {
    const c = cal(), t = todayMad();
    if (tipo === 'resultado' || tipo === 'mvp') { const d = c.filter(m => m.result).sort((a, b) => b.date.localeCompare(a.date) || b.j - a.j)[0]; if (d) return d.j; }
    const n = c.find(m => m.date >= t && !m.result) || c.find(m => !m.result) || c[c.length - 1];
    return n ? n.j : '';
  }

  // ---- diseño base: lista de elementos (texto o imagen) con posición propia ----
  function build() {
    const f = FM[st.fmt], m = matchInfo(), story = st.fmt === 'story', t = st.tipo, W = f.w, H = f.h;
    const els = [], add = o => els.push({ id: 'e' + (++nid), role: 'ink', color: null, ...o });
    const tx = (label, text, x, y, size, o = {}) => add({ k: 't', label, text, x, y, size, ...o });
    const garra = { name: 'REAL GARRA', src: '/escudo.png', ini: 'RG' }, riv = { name: (m.rival || 'RIVAL').toUpperCase(), src: m.crest, ini: initials(m.rival) };
    const [A, B] = st.local ? [garra, riv] : [riv, garra];
    if (t === 'mvp') { // «MVP del partido»: negro y naranja, foto grande en el centro y solo el nombre (sin «Ha sido»)
      const Pz = story
        ? { hl: [230, 165, 48], hr: [850, 160, 48], mvp: [540, 420, 400], del: [540, 665, 150], esc: [190, 985, 320], riv: [890, 960, 260], rn: [890, 1135, 48], ph: [540, 1230, 960], nm: [540, 1590, 250], ft: [540, 1805, 96] }
        : { hl: [215, 118, 36], hr: [865, 114, 36], mvp: [540, 265, 290], del: [540, 425, 108], esc: [200, 610, 320], riv: [880, 585, 240], rn: [880, 745, 42], ph: [540, 705, 740], nm: [540, 895, 185], ft: [540, 1030, 60] };
      add({ k: 'i', label: 'Foto del MVP', key: 'mvpphoto', src: st.mvpPhoto, ini: 'FOTO', x: Pz.ph[0], y: Pz.ph[1], size: Pz.ph[2] });
      add({ k: 'i', label: 'Escudo Real Garra', src: garra.src, ini: garra.ini, x: Pz.esc[0], y: Pz.esc[1], size: Pz.esc[2] });
      add({ k: 'i', label: 'Escudo rival', src: riv.src, ini: riv.ini, x: Pz.riv[0], y: Pz.riv[1], size: Pz.riv[2] });
      tx('Real Garra Balonpié', 'REAL GARRA\nBALONPIÉ', Pz.hl[0], Pz.hl[1], Pz.hl[2], { role: 'accent', lh: .95 });
      tx('Más que un equipo', 'MÁS QUE UN\nEQUIPO', Pz.hr[0], Pz.hr[1], Pz.hr[2], { lh: .95 });
      tx('MVP', 'MVP', Pz.mvp[0], Pz.mvp[1], Pz.mvp[2], { role: 'accent', w: 800 });
      tx('Del partido', 'DEL PARTIDO', Pz.del[0], Pz.del[1], Pz.del[2], { color: '#ffffff' });
      tx('Nombre rival', riv.name, Pz.rn[0], Pz.rn[1], Pz.rn[2], { role: 'accent', maxW: story ? 360 : 300 });
      tx('Nombre del MVP', (st.mvpName || 'NOMBRE').toUpperCase(), Pz.nm[0], Pz.nm[1], Pz.nm[2], { role: 'accent', key: 'mvpname', maxW: W - 120, w: 800 });
      tx('¡Vamos Garra!', '¡VAMOS GARRA!', Pz.ft[0], Pz.ft[1], Pz.ft[2], { role: 'accent', maxW: W - 160 });
      st.els = els; st.sel = null;
      return Promise.all(els.filter(e => e.k === 'i').map(async e => { e.img = await getImg(e.src); }));
    }
    if (t === 'convocatoria') { // «Convocatoria»: foto del jugador sin fondo a la izquierda y la lista por posiciones a la derecha
      const P = story
        ? { tt: [675, 150, 150], mt: [675, 262, 42], esc: [165, 200, 290], mla: [540, 400, 170], ph: [330, 1180, 1500], ls: [820, 365, 50], vg: [300, 1835, 96], s1: [660, 1785, 170], s2: [930, 1785, 170] }
        : { tt: [665, 100, 104], mt: [665, 188, 34], esc: [125, 115, 190], mla: [545, 300, 120], ph: [285, 640, 880], ls: [820, 215, 30], vg: [250, 1030, 62], s1: [690, 1010, 100], s2: [830, 1010, 100] };
      add({ k: 'i', label: 'Foto del jugador', key: 'convphoto', src: st.convPhoto, ini: 'FOTO', x: P.ph[0], y: P.ph[1], size: P.ph[2] });
      add({ k: 'i', label: 'Escudo Real Garra', src: garra.src, ini: garra.ini, x: P.esc[0], y: P.esc[1], size: P.esc[2] });
      add({ k: 'i', label: 'Logo liga (MLA)', key: 'convmla', src: st.imgs.convmla || '', ini: 'MLA', x: P.mla[0], y: P.mla[1], size: P.mla[2] });
      add({ k: 'i', label: 'Patrocinador 1', key: 'convs1', src: st.imgs.convs1 || '', ini: 'LOGO', x: P.s1[0], y: P.s1[1], size: P.s1[2] });
      add({ k: 'i', label: 'Patrocinador 2', key: 'convs2', src: st.imgs.convs2 || '', ini: 'LOGO', x: P.s2[0], y: P.s2[1], size: P.s2[2] });
      tx('Título', 'CONVOCATORIA', P.tt[0], P.tt[1], P.tt[2], { role: 'accent', w: 800, maxW: story ? 740 : 700 });
      const info = [m.j ? 'JORNADA ' + m.j : '', m.rival ? 'VS ' + m.rival.toUpperCase() : '', m.time ? m.time + ' H' : ''].filter(Boolean).join(' · ');
      if (info) tx('Partido', info, P.mt[0], P.mt[1], P.mt[2], { maxW: story ? 740 : 700 });
      add({ k: 'g', label: 'Lista de convocados', x: P.ls[0], y: P.ls[1], size: P.ls[2] });
      tx('¡Vamos Garra!', '¡VAMOS GARRA!', P.vg[0], P.vg[1], P.vg[2], { role: 'accent', maxW: story ? 520 : 400 });
      st.els = els; st.sel = null;
      return Promise.all(els.filter(e => e.k === 'i').map(async e => { e.img = await getImg(e.src); }));
    }
    const res = t === 'resultado';
    const cs = story ? 330 : (res ? 210 : 260), cy = story ? (res ? 800 : 860) : (res ? 350 : 480);
    const ax = story ? 265 : (res ? 190 : 250), bx = W - ax;
    const nameY = cy + cs / 2 + (story ? 70 : 52), nameS = story ? 58 : 44;

    tx('Cabecera', st.league, W / 2, story ? 150 : 70, story ? 44 : 32, { role: 'accent', key: 'tag', maxW: W - 160 });
    if (t === 'matchday') tx('Título', 'MATCHDAY', W / 2, story ? 330 : 175, story ? 210 : 130, { role: 'accent' });
    else if (t === 'proximo') tx('Título', story ? 'PRÓXIMO\nPARTIDO' : 'PRÓXIMO PARTIDO', W / 2, story ? 360 : 175, story ? 170 : 115, { role: 'accent', lh: .92 });
    else tx('Título', 'RESULTADO', W / 2, story ? 330 : 160, story ? 200 : 115, { role: 'accent' });
    if (m.j) tx('Jornada', 'JORNADA ' + m.j, W / 2, story ? (t === 'proximo' ? 570 : 520) : 262, story ? 60 : 44);

    add({ k: 'i', label: 'Escudo izquierda', src: A.src, ini: A.ini, x: ax, y: cy, size: cs });
    add({ k: 'i', label: 'Escudo derecha', src: B.src, ini: B.ini, x: bx, y: cy, size: cs });
    tx('Nombre izquierda', A.name, ax, nameY, nameS, { maxW: story ? 470 : 400 });
    tx('Nombre derecha', B.name, bx, nameY, nameS, { maxW: story ? 470 : 400 });

    if (res) {
      const has = m.gf !== null, [l, r] = st.local ? [m.gf, m.gc] : [m.gc, m.gf];
      tx('Marcador', has ? l + ' - ' + r : '0 - 0', W / 2, story ? 1290 : cy, story ? 380 : 220, { role: 'accent', w: 800 });
      if (has) { const k = m.gf > m.gc ? 'win' : m.gf < m.gc ? 'lose' : 'draw'; tx('Resultado', k === 'win' ? 'VICTORIA' : k === 'lose' ? 'DERROTA' : 'EMPATE', W / 2, story ? 1530 : 640, story ? 90 : 64, { color: COL[k] }); }
      tx('Fecha', fmtDate(m.date), W / 2, story ? 1660 : 750, story ? 62 : 52);
      if (m.field) tx('Campo', m.field.toUpperCase(), W / 2, story ? 1745 : 820, story ? 44 : 36, { maxW: W - 160 });
    } else {
      tx('VS', 'VS', W / 2, cy, story ? 130 : 110, { role: 'accent' });
      tx('Fecha', fmtDate(m.date) || 'FECHA POR CONFIRMAR', W / 2, story ? 1370 : 790, story ? 92 : 66, { maxW: W - 120 });
      tx('Hora', m.time ? m.time + ' H' : 'HORA POR CONFIRMAR', W / 2, story ? 1500 : 890, story ? 170 : 110, { role: 'accent', maxW: W - 120 });
      tx('Campo', m.field ? m.field.toUpperCase() : 'CAMPO POR CONFIRMAR', W / 2, story ? 1650 : 980, story ? 52 : 38, { maxW: W - 140 });
    }
    tx('Pie', st.footer, W / 2, H - (story ? 90 : 38), story ? 46 : 30, { role: 'accent', key: 'foot', maxW: W - 160 });
    st.els = els; st.sel = null;
    return Promise.all(els.filter(e => e.k === 'i').map(async e => { e.img = await getImg(e.src); }));
  }

  // ---- dibujo ----
  const cover = (c, img, w, h) => { const r = Math.max(w / img.width, h / img.height), dw = img.width * r, dh = img.height * r; c.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh); };
  let bgImg = null, photoImg = null;
  // Fondo «MVP»: negro con focos, trazos de pincel naranja en las esquinas, destello detrás del jugador y césped abajo.
  const rnd = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function brush(c, x, y, len, th, ang, alpha, seed) {
    const r = rnd(seed), n = 28; c.save(); c.translate(x, y); c.rotate(ang); c.globalAlpha = alpha; c.fillStyle = st.accent; c.beginPath(); c.moveTo(0, -th / 2);
    for (let i = 1; i <= n; i++) c.lineTo(len * i / n, -th / 2 + (r() - .5) * th * .5);
    c.lineTo(len + th * .3 * r(), (r() - .5) * th * .3);
    for (let i = n; i >= 0; i--) c.lineTo(len * i / n, th / 2 + (r() - .5) * th * .5);
    c.closePath(); c.fill(); c.restore();
  }
  function drawMvpBg(c, w, h) {
    const story = h > w, cx = w / 2, cy = story ? 1120 : 650;
    c.fillStyle = '#070605'; c.fillRect(0, 0, w, h);
    const base = c.createRadialGradient(cx, cy, 40, cx, cy, Math.max(w, h) * .75); base.addColorStop(0, '#24160a'); base.addColorStop(1, '#070605'); c.fillStyle = base; c.fillRect(0, 0, w, h);
    for (const [fx, fy] of [[.06, .3], [.94, .3], [.5, .02]]) { const g = c.createRadialGradient(w * fx, h * fy, 0, w * fx, h * fy, w * .28); g.addColorStop(0, 'rgba(255,190,90,.35)'); g.addColorStop(1, 'rgba(255,190,90,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); }
    const r = rnd(7); c.save(); c.translate(cx, cy); c.fillStyle = st.accent; c.globalAlpha = .12;   // rayos del destello
    for (let i = 0; i < 64; i++) { const a = i * Math.PI * 2 / 64 + (r() - .5) * .08, len = w * (.28 + r() * .22), wd = .014 + r() * .018; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a - wd) * len, Math.sin(a - wd) * len); c.lineTo(Math.cos(a + wd) * len * 1.05, Math.sin(a + wd) * len * 1.05); c.closePath(); c.fill(); }
    c.restore();
    const gl = c.createRadialGradient(cx, cy, 0, cx, cy, w * .5); gl.addColorStop(0, 'rgba(255,150,30,.28)'); gl.addColorStop(1, 'rgba(255,150,30,0)'); c.fillStyle = gl; c.fillRect(0, 0, w, h);
    const gr = c.createLinearGradient(0, h * .78, 0, h); gr.addColorStop(0, 'rgba(20,60,22,0)'); gr.addColorStop(1, 'rgba(20,60,22,.7)'); c.fillStyle = gr; c.fillRect(0, h * .78, w, h * .22);
    const u1 = story ? 768 : 497, u2 = story ? 1728 : 992;
    brush(c, -70, story ? 30 : 15, w * .24, story ? 44 : 34, .45, .95, 1); brush(c, -90, story ? 95 : 70, w * .16, story ? 22 : 16, .45, .7, 2);
    brush(c, w + 70, story ? 40 : 20, w * .24, story ? 44 : 34, Math.PI - .45, .95, 3); brush(c, w + 90, story ? 105 : 78, w * .16, story ? 22 : 16, Math.PI - .45, .7, 4);
    brush(c, w + 70, h - (story ? 80 : 60), w * .5, story ? 62 : 48, Math.PI + .5, .95, 5); brush(c, w + 90, h - (story ? 190 : 140), w * .34, 26, Math.PI + .5, .7, 6);
    brush(c, -70, h - (story ? 70 : 50), w * .45, story ? 56 : 44, -.5, .9, 8);
    if (st.tipo !== 'convocatoria') { brush(c, w * .22, u1, w * .56, story ? 20 : 15, -.025, 1, 9); brush(c, w * .2, u2, w * .6, story ? 18 : 13, -.02, 1, 10); }
  }
  function drawBg(c, w, h) {
    if (st.bg === 'mvp') { drawMvpBg(c, w, h); if (st.frame) { c.strokeStyle = st.accent; c.lineWidth = 6; c.strokeRect(34, 34, w - 68, h - 68); } return; }
    const photo = st.bg === 'cesped' ? bgImg : st.bg === 'foto' ? photoImg : null;
    if (photo) {
      cover(c, photo, w, h);
      c.fillStyle = 'rgba(0,0,0,' + st.dark / 100 + ')'; c.fillRect(0, 0, w, h);
      const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(0,0,0,.6)'); g.addColorStop(.4, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.7)');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    } else {
      const g = c.createLinearGradient(0, 0, w, h);
      if (st.bg === 'rojo') { g.addColorStop(0, '#b3242a'); g.addColorStop(1, '#2b0809'); } else { g.addColorStop(0, '#0d0b09'); g.addColorStop(1, '#2e200d'); }
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.save(); c.globalAlpha = .08; c.fillStyle = st.accent; c.translate(w / 2, h / 2); c.rotate(-.5);
      for (let i = -6; i < 7; i++) c.fillRect(-w * 1.5, i * 170, w * 3, 70);
      c.restore();
    }
    if (st.frame) { c.strokeStyle = st.accent; c.lineWidth = 6; c.strokeRect(34, 34, w - 68, h - 68); }
  }
  function drawList(c, e) { // lista de convocados: cada posición con su franja de pincel y debajo «dorsal  NOMBRE»
    const s = e.size, hf = '800 ' + Math.round(s * .9) + 'px ' + FONT, rf = '800 ' + s + 'px ' + FONT;
    const secs = CONV_SEC.map(([k, t]) => ({ t: '• ' + t + ' •', rows: (st.conv[k] || []).filter(r => r.n || r.name) })).filter(q => previewing || q.rows.length);
    c.save(); c.textBaseline = 'middle';
    c.font = rf; let dn = s * .9, nm = 0;
    secs.forEach(q => q.rows.forEach(r => { dn = Math.max(dn, c.measureText(r.n || '').width); nm = Math.max(nm, c.measureText((r.name || '').toUpperCase()).width); }));
    const gap = s * .45, rowsW = Math.max(dn + gap + nm, s * 4);
    c.font = hf; const hw = secs.map(q => c.measureText(q.t).width + s * 1.5), W = Math.max(rowsW, ...hw, 10);
    const rowsL = e.x - rowsW / 2, rnd1 = rnd(11); let y = e.y;
    secs.forEach((q, qi) => {
      const hh = s * 1.3, w = hw[qi], x0 = e.x - w / 2, j = () => (rnd1() - .5) * s * .12;
      c.globalAlpha = q.rows.length ? 1 : .45;
      c.fillStyle = st.accent; c.beginPath(); c.moveTo(x0 + s * .15, y + j()); c.lineTo(x0 + w * .5, y + j()); c.lineTo(x0 + w, y + hh * .06 + j());
      c.lineTo(x0 + w - s * .12, y + hh * .55); c.lineTo(x0 + w + s * .05, y + hh + j()); c.lineTo(x0 + w * .5, y + hh + j()); c.lineTo(x0, y + hh * .94 + j()); c.lineTo(x0 + s * .1, y + hh * .5); c.closePath(); c.fill();
      c.fillStyle = '#1b1204'; c.font = hf; c.textAlign = 'center'; c.fillText(q.t, e.x, y + hh / 2 + s * .03);
      y += hh + s * .25;
      q.rows.forEach(r => {
        c.shadowColor = 'rgba(0,0,0,.6)'; c.shadowBlur = s * .14; c.shadowOffsetY = s * .03; c.font = rf;
        c.textAlign = 'center'; c.fillStyle = st.accent; c.fillText(r.n || '', rowsL + dn / 2, y + s * .65);
        c.textAlign = 'left'; c.fillStyle = st.ink; c.fillText((r.name || '').toUpperCase(), rowsL + dn + gap, y + s * .65);
        y += s * 1.3;
      });
      c.shadowColor = 'transparent'; c.globalAlpha = 1; y += s * .55;
    });
    c.restore(); e._b = { x: e.x - W / 2, y: e.y, w: W, h: Math.max(y - e.y - s * .55, 20) };
  }
  function drawEl(c, e) {
    if (e.k === 'g') { drawList(c, e); return; }
    const col = e.color || (e.role === 'accent' ? st.accent : st.ink);
    if (e.k === 't') {
      const lines = String(e.text || '').split('\n'); let size = e.size;
      const setF = () => { c.font = (e.w || 800) + ' ' + size + 'px ' + FONT; };
      setF(); const mw = () => Math.max(...lines.map(l => c.measureText(l).width), 1);
      if (e.maxW) while (size > 14 && mw() > e.maxW) { size -= 2; setF(); }
      const lh = size * (e.lh || 1.05), y0 = e.y - (lines.length - 1) * lh / 2, w = mw();
      c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = col; c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = size * .12; c.shadowOffsetY = size * .03;
      lines.forEach((l, i) => c.fillText(l, e.x, y0 + i * lh)); c.restore();
      e._b = { x: e.x - w / 2, y: e.y - lines.length * lh / 2, w, h: lines.length * lh };
    } else {
      const s = e.size, img = e.img; let bw = s, bh = s;
      c.save();
      if (img) { const r = s / Math.max(img.width, img.height), dw = img.width * r, dh = img.height * r; c.shadowColor = 'rgba(0,0,0,.5)'; c.shadowBlur = 24; c.drawImage(img, e.x - dw / 2, e.y - dh / 2, dw, dh); bw = dw; bh = dh; }
      else { c.strokeStyle = st.accent; c.lineWidth = 8; c.beginPath(); c.arc(e.x, e.y, s / 2 - 8, 0, 7); c.stroke(); c.fillStyle = st.ink; c.font = '800 ' + s * .34 + 'px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(e.ini || '?', e.x, e.y); }
      c.restore(); e._b = { x: e.x - bw / 2, y: e.y - bh / 2, w: bw, h: bh };
    }
  }
  const SZ = { min: 40, max: 1600 }; // tamaño (lado mayor, en px del lienzo) de las imágenes
  const clampSz = v => Math.max(SZ.min, Math.min(SZ.max, Math.round(v)));
  function handleOf(e) { const f = FM[st.fmt]; return { x: Math.max(34, Math.min(f.w - 34, e._b.x + e._b.w + 10)), y: Math.max(34, Math.min(f.h - 34, e._b.y + e._b.h + 10)) }; } // círculo azul de la esquina
  function paint(cv, preview) {
    const f = FM[st.fmt]; if (cv.width !== f.w) cv.width = f.w; if (cv.height !== f.h) cv.height = f.h;
    const c = cv.getContext('2d'); c.clearRect(0, 0, f.w, f.h);
    previewing = !!preview; drawBg(c, f.w, f.h); st.els.forEach(e => drawEl(c, e)); previewing = false;
    if (preview) {
      if (drag && drag.snapX) { c.save(); c.strokeStyle = '#ff4fa3'; c.lineWidth = 3; c.setLineDash([14, 10]); c.beginPath(); c.moveTo(f.w / 2, 0); c.lineTo(f.w / 2, f.h); c.stroke(); c.restore(); }
      const e = st.els.find(x => x.id === st.sel);
      if (e && e._b) { c.save(); c.strokeStyle = '#4fc3ff'; c.lineWidth = 4; c.setLineDash([12, 8]); c.strokeRect(e._b.x - 10, e._b.y - 10, e._b.w + 20, e._b.h + 20); c.restore();
        if (e.k === 'i') { const h = handleOf(e); c.save(); c.fillStyle = '#4fc3ff'; c.strokeStyle = '#fff'; c.lineWidth = 5; c.beginPath(); c.arc(h.x, h.y, 30, 0, 7); c.fill(); c.stroke(); c.restore(); }
      }
    }
  }
  const redraw = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; const cv = $('#igCv'); if (cv) paint(cv, true); }); };
  const toBlob = () => new Promise(ok => { const cv = document.createElement('canvas'); paint(cv, false); cv.toBlob(ok, 'image/png'); });

  // ---- interfaz ----
  const say = t => { const m = $('#igMsg'); if (m) m.textContent = t || ''; };
  function fillMatches() {
    const sel = $('#igJ'), keep = String(st.j);
    sel.innerHTML = cal().map(m => `<option value="${m.j}">J${m.j} · ${String(m.rival).replace(/[<>&"]/g, '')} · ${m.date ? m.date.split('-').reverse().slice(0, 2).join('/') : ''}${m.result ? ' · ' + m.result : ''}</option>`).join('');
    sel.value = keep;
  }
  function fillSel() { $('#igSel').innerHTML = st.els.map(e => `<option value="${e.id}">${e.label}</option>`).join('') + ''; $('#igSel').value = st.sel || ''; syncEdit(); }
  function syncEdit() {
    const e = st.els.find(x => x.id === st.sel), box = $('#igEdit');
    box.hidden = !e; if ($('#igSel').value !== (st.sel || '')) $('#igSel').value = st.sel || '';
    if (!e) return;
    $('#igTxtRow').hidden = e.k !== 't'; $('#igColRow').hidden = e.k !== 't'; $('#igImgRow').hidden = e.k !== 'i';
    if (e.k === 't') { $('#igTxt').value = e.text; $('#igCol').value = e.color || (e.role === 'accent' ? st.accent : st.ink); }
    $('#igSize').min = e.k === 'i' ? SZ.min : 20; $('#igSize').max = e.k === 'i' ? SZ.max : e.k === 'g' ? 120 : 420; $('#igSize').value = e.size;
  }
  function look(prev, now) { // «MVP» y «Convocatoria» usan el fondo negro y naranja; al salir se devuelve lo que había
    const sp = x => x === 'mvp' || x === 'convocatoria';
    if (sp(now) && !sp(prev)) { st.prev = { bg: st.bg, accent: st.accent, frame: st.frame }; st.bg = 'mvp'; st.accent = now === 'mvp' ? '#f59e1b' : '#f5b21b'; st.frame = false; }
    else if (sp(prev) && !sp(now) && st.prev) { Object.assign(st, st.prev); st.prev = null; }
    $('#igBg').value = st.bg; $('#igAcc').value = st.accent; $('#igFrame').checked = st.frame; $('#igMvpRow').hidden = now !== 'mvp'; $('#igConvRow').hidden = now !== 'convocatoria';
  }
  function renderConv() { // las cuatro posiciones con sus filas «dorsal + nombre»
    const box = $('#igConvList'); if (!box) return;
    box.innerHTML = CONV_SEC.map(([k, t]) => `<h3>${t[0] + t.slice(1).toLowerCase()}</h3>` + st.conv[k].map((r, i) =>
      `<div class="row"><input class="cvN" data-k="${k}" data-i="${i}" inputmode="numeric" maxlength="3" placeholder="Nº" value="${String(r.n).replace(/[<>&"]/g, '')}" style="width:62px"><input class="cvT" data-k="${k}" data-i="${i}" list="igMvpList" maxlength="20" placeholder="Nombre" value="${String(r.name).replace(/[<>&"]/g, '')}" style="flex:1;min-width:0" autocomplete="off"><button type="button" class="ghost cvX" data-k="${k}" data-i="${i}" aria-label="Quitar">✕</button></div>`).join('') +
      `<div class="row"><button type="button" class="ghost cvA" data-k="${k}">+ Añadir a ${t.toLowerCase()}</button></div>`).join('');
  }
  function fillPlayers() { const dl = $('#igMvpList'); if (dl) dl.innerHTML = (SS().players || []).map(p => `<option value="${String(p.name).replace(/[<>&"]/g, '')}">`).join(''); }
  async function rebuild() { say('Preparando…'); await build(); fillSel(); redraw(); say(''); }
  function fit() { const cv = $('#igCv'), r = FM[st.fmt], root = $('#igRoot'); cv.style.aspectRatio = r.w + ' / ' + r.h; root.style.setProperty('--igmax', st.fmt === 'story' ? '380px' : '560px'); root.style.setProperty('--igar', st.fmt === 'story' ? '.5625' : '1'); }
  async function pickFile(inp) { const f = inp.files && inp.files[0]; inp.value = ''; return f ? URL.createObjectURL(f) : ''; }

  async function init() {
    built = true; // evita abrirlo dos veces si se pulsa la pestaña varias veces seguidas
    const root = $('#igRoot');
    const css = document.createElement('style');
    css.textContent = '#igRoot .igw{display:grid;gap:18px;align-items:start;grid-template-columns:minmax(0,1fr)}#igRoot .igw>div{min-width:0}#igRoot canvas{width:min(100%,var(--igmax,380px))}' +
      '@media(min-width:760px){#igRoot .igw{grid-template-columns:minmax(0,var(--igmax,380px)) minmax(280px,1fr);gap:28px}#igRoot .igw>div:first-child{position:sticky;top:84px}#igRoot canvas{width:min(100%,var(--igmax,380px),calc((100vh - 170px) * var(--igar,.5625)))}}' +
      '#igRoot canvas{display:block;border:2px solid var(--line);border-radius:10px;background:#000;touch-action:none;cursor:grab;margin:0 auto}' +
      '#igRoot .igc label{display:flex;gap:8px;align-items:center;flex-wrap:wrap;max-width:100%;min-width:0}#igRoot input[type=file]{max-width:100%;min-width:0}#igRoot .igc h3{margin:16px 0 4px;font:800 22px "Barlow Condensed",sans-serif;color:var(--gold)}' +
      '#igRoot input[type=color]{width:46px;height:40px;padding:2px;border-radius:8px;border:1px solid var(--line);background:var(--card)}#igRoot textarea{width:100%;box-sizing:border-box;font:inherit;padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--ink)}#igRoot input[type=range]{flex:1;min-width:120px}';
    document.head.appendChild(css);
    root.innerHTML = `<p class="sub">Elige formato y tipo, ajusta los textos y <b>arrastra cualquier elemento</b> (toca uno para editarlo). En las <b>imágenes</b> cambia el tamaño con el <b>círculo azul</b> de la esquina, la rueda del ratón o <b>pellizcando con dos dedos</b>; el fondo no se redimensiona.</p>
<div class="igw"><div><canvas id="igCv"></canvas><p class="sub" id="igMsg" style="text-align:center"></p></div>
<div class="igc">
 <h3>Qué quieres subir</h3>
 <div class="row"><select id="igFmt" aria-label="Formato"><option value="story">Historia · 9:16 vertical</option><option value="post">Publicación · 1:1 cuadrada</option></select>
 <select id="igTipo" aria-label="Tipo"><option value="matchday">Matchday</option><option value="resultado">Resultado</option><option value="proximo">Próximo partido</option><option value="mvp">MVP del partido</option><option value="convocatoria">Convocatoria</option></select></div>
 <div class="row"><select id="igJ" aria-label="Partido"></select><select id="igLocal" aria-label="Local o visitante"><option value="1">Real Garra juega de local</option><option value="0">Real Garra juega de visitante</option></select></div>
 <div class="row"><input id="igLeague" placeholder="Cabecera" maxlength="60" style="flex:1"><input id="igFoot" placeholder="Pie (hashtag…)" maxlength="40"></div>
 <div id="igMvpRow" hidden>
  <div class="row"><input id="igMvpName" list="igMvpList" placeholder="Nombre del MVP (solo el nombre)" maxlength="24" style="flex:1" autocomplete="off"><datalist id="igMvpList"></datalist></div>
  <div class="row"><label>Foto del MVP: <input id="igMvpPhoto" type="file" accept="image/*"></label></div>
  <div class="row"><label><input id="igAutoCut" type="checkbox" checked> Quitar el fondo automáticamente</label></div>
  <p class="sub" style="font-size:14px;margin:0">Al subir la foto se le quita el fondo solo (la primera vez tarda más porque descarga el recortador; hace falta internet). Luego la puedes mover y cambiar de tamaño. Para el partido, elige la jornada arriba.</p>
 </div>
 <div id="igConvRow" hidden>
  <div class="row"><label>Foto del jugador: <input id="igCvPhoto" type="file" accept="image/*"></label></div>
  <div class="row"><label><input id="igCvAutoCut" type="checkbox" checked> Quitar el fondo automáticamente</label></div>
  <p class="sub" style="font-size:14px;margin:0">Escribe dorsal y nombre en cada posición (se guardan en este dispositivo para la próxima convocatoria). La foto se recorta sola (la 1ª vez descarga el recortador; hace falta internet). Los círculos «MLA» y «LOGO» son para los logos: tócalos en la imagen y usa «Cambiar imagen», o bórralos si no los quieres.</p>
  <div id="igConvList"></div>
 </div>
 <h3>Fondo y colores</h3>
 <div class="row"><select id="igBg" aria-label="Fondo"><option value="cesped">Césped</option><option value="negro">Negro y dorado</option><option value="rojo">Rojo Garra</option><option value="foto">Mi foto</option><option value="mvp">Negro y naranja (MVP)</option></select>
 <label>Subir foto: <input id="igPhoto" type="file" accept="image/*"></label></div>
 <div class="row"><label style="flex:1">Oscurecer <input id="igDark" type="range" min="0" max="90" value="45"></label><label><input id="igFrame" type="checkbox" checked> Marco</label></div>
 <div class="row"><label>Acento <input id="igAcc" type="color" value="#e2ab2c"></label><label>Texto <input id="igInk" type="color" value="#f6eedb"></label></div>
 <h3>Elemento seleccionado</h3>
 <div class="row"><select id="igSel" aria-label="Elemento"></select><button id="igDel" type="button" class="ghost">Borrar</button></div>
 <div id="igEdit" hidden>
  <div id="igTxtRow"><textarea id="igTxt" rows="2"></textarea></div>
  <div class="row"><label style="flex:1">Tamaño <input id="igSize" type="range" min="20" max="420" value="100"></label><span id="igColRow"><label>Color <input id="igCol" type="color" value="#ffffff"></label></span></div>
  <div class="row" id="igImgRow"><label>Cambiar imagen: <input id="igImgFile" type="file" accept="image/*"></label><button id="igCut" type="button" class="ghost">✂ Quitar fondo</button></div>
 </div>
 <div class="row"><button id="igAddT" type="button" class="ghost">+ Texto</button><label class="ghost" style="cursor:pointer;border:1px solid var(--line);border-radius:8px;padding:8px 14px;min-height:44px;box-sizing:border-box">+ Imagen<input id="igAddI" type="file" accept="image/*" hidden></label><button id="igReset" type="button" class="ghost">↺ Rehacer diseño</button></div>
 <div class="row"><button id="igDl" type="button">⬇ Descargar PNG</button><button id="igShare" type="button">📤 Compartir (Instagram)</button></div>
</div></div>`;
    bgImg = await getImg('/cesped.jpg');
    try { await Promise.race([document.fonts.load('800 80px "Barlow Condensed"'), new Promise(r => setTimeout(r, 2500))]); } catch (e) { /* se usa la letra de reserva */ }
    st.j = defaultJ(st.tipo); fillMatches(); $('#igJ').value = st.j; fit();

    const cv = $('#igCv'), pt = ev => { const r = cv.getBoundingClientRect(), f = FM[st.fmt]; return { x: (ev.clientX - r.left) * f.w / r.width, y: (ev.clientY - r.top) * f.h / r.height }; };
    const ptrs = new Map(); let pinch = null;
    const selEl = () => st.els.find(x => x.id === st.sel);
    const nearHandle = (e, p) => { if (!e || e.k !== 'i' || !e._b) return false; const h = handleOf(e); return Math.hypot(p.x - h.x, p.y - h.y) < 60; };
    const setSize = (e, v) => { e.size = clampSz(v); $('#igSize').value = e.size; redraw(); };
    cv.addEventListener('pointerdown', ev => {
      ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const p = pt(ev);
      if (ptrs.size === 2) { // dos dedos: pellizcar para cambiar el tamaño de la imagen seleccionada
        const e = selEl(), [a, b] = [...ptrs.values()]; drag = null;
        pinch = e && e.k === 'i' ? { id: e.id, s0: e.size, d0: Math.max(30, Math.hypot(a.x - b.x, a.y - b.y)) } : null;
        try { cv.setPointerCapture(ev.pointerId); } catch (x) { /* sin captura */ }
        return;
      }
      const se = selEl();
      if (nearHandle(se, p)) { // círculo azul: arrastrar para agrandar / encoger desde el centro
        drag = { id: se.id, resize: true, s0: se.size, d0: Math.max(30, Math.hypot(p.x - se.x, p.y - se.y)) };
        try { cv.setPointerCapture(ev.pointerId); } catch (x) { /* sin captura */ }
        return;
      }
      const hit = st.els.slice().reverse().find(e => e._b && p.x >= e._b.x - 20 && p.x <= e._b.x + e._b.w + 20 && p.y >= e._b.y - 20 && p.y <= e._b.y + e._b.h + 20);
      st.sel = hit ? hit.id : null; drag = hit ? { id: hit.id, dx: hit.x - p.x, dy: hit.y - p.y, snapX: false } : null;
      if (hit) { try { cv.setPointerCapture(ev.pointerId); } catch (e) { /* sin captura */ } }
      syncEdit(); redraw();
    });
    cv.addEventListener('pointermove', ev => {
      if (ptrs.has(ev.pointerId)) ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pinch && ptrs.size >= 2) { const e = st.els.find(x => x.id === pinch.id), [a, b] = [...ptrs.values()]; if (e) setSize(e, pinch.s0 * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d0); return; }
      const p = pt(ev);
      if (!drag) { cv.style.cursor = nearHandle(selEl(), p) ? 'nwse-resize' : ''; return; }
      const e = st.els.find(x => x.id === drag.id); if (!e) return;
      if (drag.resize) { setSize(e, drag.s0 * Math.hypot(p.x - e.x, p.y - e.y) / drag.d0); return; }
      const W = FM[st.fmt].w;
      e.x = Math.round(p.x + drag.dx); e.y = Math.round(p.y + drag.dy);
      drag.snapX = Math.abs(e.x - W / 2) < 16; if (drag.snapX) e.x = W / 2;
      redraw();
    });
    const up = ev => { ptrs.delete(ev.pointerId); if (ptrs.size < 2) pinch = null; drag = null; redraw(); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', ev => { // rueda del ratón sobre la imagen seleccionada = cambiar tamaño
      const e = selEl(), p = pt(ev); if (!e || e.k !== 'i' || !e._b) return;
      if (p.x < e._b.x || p.x > e._b.x + e._b.w || p.y < e._b.y || p.y > e._b.y + e._b.h) return;
      ev.preventDefault(); setSize(e, e.size * (ev.deltaY < 0 ? 1.06 : 1 / 1.06));
    }, { passive: false });

    $('#igFmt').onchange = async e => { st.fmt = e.target.value; fit(); await rebuild(); };
    $('#igTipo').onchange = async e => { const prev = st.tipo; st.tipo = e.target.value; look(prev, st.tipo); st.j = defaultJ(st.tipo); $('#igJ').value = st.j; await rebuild(); };
    $('#igJ').onchange = async e => { st.j = e.target.value; await rebuild(); };
    $('#igLocal').onchange = async e => { st.local = e.target.value === '1'; await rebuild(); };
    $('#igLeague').oninput = e => { st.league = e.target.value; const t = st.els.find(x => x.key === 'tag'); if (t) t.text = st.league; syncEdit(); redraw(); };
    $('#igFoot').oninput = e => { st.footer = e.target.value; const t = st.els.find(x => x.key === 'foot'); if (t) t.text = st.footer; syncEdit(); redraw(); };
    $('#igLeague').value = st.league; $('#igFoot').value = st.footer;
    $('#igBg').onchange = e => { st.bg = e.target.value; if (st.bg === 'foto' && !photoImg) say('Sube tu foto con «Subir foto».'); redraw(); };
    $('#igPhoto').onchange = async e => { const u = await pickFile(e.target); if (!u) return; photoImg = await getImg(u); st.bg = 'foto'; $('#igBg').value = 'foto'; say(''); redraw(); };
    $('#igDark').oninput = e => { st.dark = +e.target.value; redraw(); };
    $('#igFrame').onchange = e => { st.frame = e.target.checked; redraw(); };
    $('#igAcc').oninput = e => { st.accent = e.target.value; syncEdit(); redraw(); };
    $('#igInk').oninput = e => { st.ink = e.target.value; syncEdit(); redraw(); };
    $('#igSel').onchange = e => { st.sel = e.target.value || null; syncEdit(); redraw(); };
    $('#igTxt').oninput = e => { const el = st.els.find(x => x.id === st.sel); if (el) { el.text = e.target.value; redraw(); } };
    $('#igSize').oninput = e => { const el = st.els.find(x => x.id === st.sel); if (el) { el.size = +e.target.value; redraw(); } };
    $('#igCol').oninput = e => { const el = st.els.find(x => x.id === st.sel); if (el) { el.color = e.target.value; redraw(); } };
    $('#igImgFile').onchange = async e => { const el = st.els.find(x => x.id === st.sel), u = await pickFile(e.target); if (!el || !u) return; el.src = u; el.img = await getImg(u); if (el.key === 'convphoto') st.convPhoto = u; else if (el.key) st.imgs[el.key] = u; redraw(); };
    $('#igDel').onclick = () => { if (!st.sel) { say('Toca primero un elemento.'); return; } st.els = st.els.filter(x => x.id !== st.sel); st.sel = null; fillSel(); redraw(); };
    $('#igAddT').onclick = () => { const f = FM[st.fmt], e = { id: 'e' + (++nid), k: 't', label: 'Texto nuevo', text: 'TEXTO', x: f.w / 2, y: f.h / 2, size: 80, role: 'ink', color: null }; st.els.push(e); st.sel = e.id; fillSel(); redraw(); };
    $('#igAddI').onchange = async e => { const u = await pickFile(e.target); if (!u) return; const f = FM[st.fmt], el = { id: 'e' + (++nid), k: 'i', label: 'Imagen nueva', src: u, img: await getImg(u), x: f.w / 2, y: f.h / 2, size: 300, role: 'ink', color: null }; st.els.push(el); st.sel = el.id; fillSel(); redraw(); };
    fillPlayers();
    $('#igMvpName').oninput = e => { st.mvpName = e.target.value; const t = st.els.find(x => x.key === 'mvpname'); if (t) t.text = (st.mvpName || 'NOMBRE').toUpperCase(); syncEdit(); redraw(); };
    $('#igMvpPhoto').onchange = async e => {
      const u = await pickFile(e.target); if (!u) return;
      const put = async url => { st.mvpPhoto = url; const el = st.els.find(x => x.key === 'mvpphoto'); if (el) { el.src = url; el.img = await getImg(url); } redraw(); };
      await put(u); // primero se ve la foto tal cual; cuando termina el recorte se cambia por la que no tiene fondo
      if (!$('#igAutoCut').checked) return;
      const cut = await cutImage(u);
      if (cut && st.mvpPhoto === u) await put(cut);
    };
    $('#igCut').onclick = async () => {
      const el = selEl(); if (!el || el.k !== 'i') { say('Toca primero una imagen.'); return; }
      const cut = await cutImage(el.src); if (!cut) return;
      el.src = cut; el.img = await getImg(cut); if (el.key === 'mvpphoto') st.mvpPhoto = cut; else if (el.key === 'convphoto') st.convPhoto = cut; else if (el.key) st.imgs[el.key] = cut; redraw();
    };
    renderConv();
    $('#igConvList').oninput = ev => {
      const t = ev.target, k = t.dataset.k, i = +t.dataset.i, r = k && st.conv[k] && st.conv[k][i]; if (!r) return;
      if (t.classList.contains('cvN')) r.n = t.value.replace(/\D/g, '').slice(0, 3); else if (t.classList.contains('cvT')) r.name = t.value;
      saveConv(); redraw();
    };
    $('#igConvList').onclick = ev => {
      const t = ev.target.closest('button'); if (!t) return; const k = t.dataset.k;
      if (t.classList.contains('cvA') && st.conv[k].length < 12) { st.conv[k].push({ n: '', name: '' }); renderConv(); const l = $('#igConvList').querySelectorAll('.cvN[data-k=' + k + ']'); if (l.length) l[l.length - 1].focus(); }
      else if (t.classList.contains('cvX')) { st.conv[k].splice(+t.dataset.i, 1); renderConv(); }
      else return;
      saveConv(); redraw();
    };
    $('#igCvPhoto').onchange = async e => {
      const u = await pickFile(e.target); if (!u) return;
      const put = async url => { st.convPhoto = url; const el = st.els.find(x => x.key === 'convphoto'); if (el) { el.src = url; el.img = await getImg(url); } redraw(); };
      await put(u);
      if (!$('#igCvAutoCut').checked) return;
      const cut = await cutImage(u);
      if (cut && st.convPhoto === u) await put(cut);
    };
    $('#igReset').onclick = rebuild;
    const name = () => 'garra-' + st.tipo + '-' + (st.fmt === 'story' ? 'historia' : 'post') + (st.j ? '-J' + st.j : '') + '.png';
    $('#igDl').onclick = async () => { const b = await toBlob(); if (!b) { say('No se pudo crear la imagen.'); return; } const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name(); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); say('Imagen descargada.'); };
    $('#igShare').onclick = async () => {
      const b = await toBlob(); if (!b) { say('No se pudo crear la imagen.'); return; }
      const file = new File([b], name(), { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (e) { /* cancelado */ } }
      else { say('Este navegador no puede compartir directamente: descarga el PNG y súbelo a Instagram.'); $('#igDl').click(); }
    };
    await rebuild();
  }

  // Se abre al entrar en la pestaña; si ya estaba abierta, solo se refresca la lista de partidos por si cambió el calendario.
  function open() {
    if (!built) { init(); return; }
    const keep = st.j; fillMatches(); $('#igJ').value = keep; fillPlayers();
  }
  // La pestaña puede abrirse con un clic o por sí sola (el panel recuerda la última pestaña): se vigila cuando el panel deja de estar oculto.
  const pane = $('.apane[data-ap=insta]');
  if (pane) { new MutationObserver(() => { if (!pane.hidden) open(); }).observe(pane, { attributes: true, attributeFilter: ['hidden'] }); if (!pane.hidden) open(); }
})();
