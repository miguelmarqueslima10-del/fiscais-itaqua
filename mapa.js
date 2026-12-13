/* ═══════════════════════════════════════════════════════════
   MAPA DE PRCs  ·  PRC > Quadrante > Quadra  ·  Download offline
   (script clássico: usa as variáveis globais do index.html)
   ═══════════════════════════════════════════════════════════ */
(function () {
'use strict';

// De onde vêm os arquivos. No site (GitHub Pages) é a mesma pasta.
// No app Android (Capacitor, endereço "localhost") busca no site publicado.
const REMOTO = 'https://miguelmarqueslima10-del.github.io/fiscais-itaqua/';
const BASE = (typeof window.ARQUIVOS_BASE === 'string') ? window.ARQUIVOS_BASE
           : ((location.hostname === 'localhost' && !location.port) ? REMOTO : '');
const CN = 'fiscais-arquivos-v1';

let IDX = null, ALLQ = [], BYID = new Map(), TOT = null;
let bairroPrc = [];
let tela = { t: 'mapa' };
let qPrc = '', qPq = '', cancelar = false, baixando = false;

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pl = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
function fmt(b) {
  if (b >= 1e9) return (b / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' GB';
  if (b >= 1e6) return (b / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB';
  return Math.max(1, Math.round(b / 1e3)) + ' KB';
}

// ─────────────── ÍNDICE ───────────────
async function carregarIndice() {
  try {
    const r = await fetch(BASE + 'data/index.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('http ' + r.status);
    const txt = await r.text();
    try { localStorage.setItem('idx_cache', txt); } catch (e) {}
    IDX = JSON.parse(txt);
  } catch (e) {
    try { IDX = JSON.parse(localStorage.getItem('idx_cache')); } catch (_) { IDX = null; }
  }
  if (IDX) preparar();
  return !!IDX;
}
function preparar() {
  ALLQ = []; BYID = new Map();
  TOT = { prc: { n: 0, b: 0 }, pq: { n: 0, b: 0 } };
  for (const k in IDX.prcs) { TOT.prc.n++; TOT.prc.b += IDX.prcs[k].s || 0; }
  for (const p in IDX.quadras) for (const a in IDX.quadras[p]) for (const n in IDX.quadras[p][a]) {
    const arqs = IDX.quadras[p][a][n];
    const q = { id: `${p}-${a}-${n}`, p, a, n, arqs };
    ALLQ.push(q); BYID.set(q.id, q);
    arqs.forEach(x => { TOT.pq.n++; TOT.pq.b += x.s || 0; });
  }
  ALLQ.sort((x, y) => x.id < y.id ? -1 : 1);
}
function codigosPrc() {
  return [...new Set([...Object.keys(IDX.prcs), ...Object.keys(IDX.quadras)])].sort();
}

// ─────────────── ARQUIVOS (cache offline) ───────────────
async function urlArq(path) {
  const full = BASE + path;
  try {
    if (window.caches) {
      const c = await caches.open(CN);
      const m = await c.match(full);
      if (m) return URL.createObjectURL(await m.blob());
    }
  } catch (e) {}
  return full;
}
async function mostrarNoVisor(area, arq) {
  area.innerHTML = '<div class="m-vazio">Carregando…</div>';
  area._zoom = 1; area._tipo = ''; area._arq = arq;
  area._rot = 0;
  try { area._rot = (+localStorage.getItem('rot_' + arq.f) || 0) % 4; } catch (e) {}
  const u = arq.loc ? arq.f : await urlArq(arq.f);
  area.dataset.url = u;
  if (/\.pdf$/i.test(arq.f)) {
    try {
      await abrirPdfNoApp(area, u, arq);
    } catch (e) {
      // se o leitor interno falhar, usa o leitor do aparelho (sem zoom/girar do app)
      area._pdf = null; area._tipo = 'pdf-ext';
      area.innerHTML = `<div class="rot-wrap"><iframe src="${u}"></iframe></div>`;
    }
    return;
  }
  const im = new Image();
  im.alt = '';
  im.onload = () => {
    area._tipo = 'img'; area._im = im;
    area.innerHTML = '<div class="rot-wrap"></div>';
    area.firstChild.appendChild(im);
    layoutV(area);
  };
  im.onerror = () => { area.innerHTML = '<div class="m-vazio" style="color:#ddd">⚠️ Não foi possível abrir este arquivo.<br>Conecte à internet ou use “⬇️ Arquivos” para baixar.</div>'; };
  im.src = u;
}
// ─────────────── PDF DENTRO DO APP (pdf.js) ───────────────
// Desenha a planta numa imagem (canvas) dentro do próprio app. Assim o bloco de notas,
// o zoom e o botão de girar continuam na tela, em vez de abrir o leitor do celular.
let _pdfjsP = null;
function carregarPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (_pdfjsP) return _pdfjsP;
  _pdfjsP = new Promise((ok, erro) => {
    const sc = document.createElement('script');
    sc.src = 'pdf.min.js';
    sc.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
      ok(window.pdfjsLib);
    };
    sc.onerror = () => { _pdfjsP = null; erro(new Error('pdf.js')); };
    document.head.appendChild(sc);
  });
  return _pdfjsP;
}
async function abrirPdfNoApp(area, u, arq) {
  const lib = await carregarPdfJs();
  const doc = await lib.getDocument({ url: u, disableRange: true, disableStream: true }).promise;
  const page = await doc.getPage(1);
  area._tipo = 'pdf';
  area._pdf = { doc, page, wrap: null, base: null, tile: null, tarefa: null, seq: 0, rotBase: -1, chave: '' };
  area.innerHTML = '<div class="rot-wrap"></div>';
  area._pdf.wrap = area.firstChild;
  if (!area._rolagem) { area._rolagem = true; area.addEventListener('scroll', () => agendarRenderPdf(area), { passive: true }); }
  layoutV(area);
  await renderBase(area);
  await renderTile(area);
}
const rotPdf = (area) => ((area._pdf.page.rotate || 0) + (area._rot || 0) * 90) % 360;
// camada de baixo: a página inteira em resolução média (aparece enquanto a nítida carrega)
async function renderBase(area) {
  const p = area._pdf; if (!p) return;
  const vp0 = p.page.getViewport({ scale: 1, rotation: rotPdf(area) });
  const px = Math.min(1500, Math.max(700, (area.clientWidth || 360) * Math.min(window.devicePixelRatio || 1, 2)));
  const vp = p.page.getViewport({ scale: px / vp0.width, rotation: rotPdf(area) });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  await p.page.render({ canvasContext: c.getContext('2d'), viewport: vp, background: 'rgb(255,255,255)' }).promise;
  if (area._pdf !== p) return;
  c.className = 'pdf-base';
  if (p.base) p.base.remove();
  p.base = c; p.rotBase = area._rot || 0;
  p.wrap.insertBefore(c, p.wrap.firstChild);
}
// camada de cima: só o pedaço que está na tela, desenhado na resolução exata (sempre nítido)
async function renderTile(area) {
  const p = area._pdf; if (!p || !p.Wc) return;
  const ar = area.getBoundingClientRect(), wr = p.wrap.getBoundingClientRect();
  const vx0 = Math.max(0, ar.left - wr.left), vy0 = Math.max(0, ar.top - wr.top);
  const vx1 = Math.min(p.Wc, ar.right - wr.left), vy1 = Math.min(p.Hc, ar.bottom - wr.top);
  if (vx1 <= vx0 || vy1 <= vy0) return;
  const mx = (vx1 - vx0) * 0.3, my = (vy1 - vy0) * 0.3;
  const tx = Math.max(0, Math.floor(vx0 - mx)), ty = Math.max(0, Math.floor(vy0 - my));
  const tw = Math.min(p.Wc, Math.ceil(vx1 + mx)) - tx, th = Math.min(p.Hc, Math.ceil(vy1 + my)) - ty;
  let k = Math.min(window.devicePixelRatio || 1, 3);
  if (tw * th * k * k > 12e6) k = Math.sqrt(12e6 / (tw * th));
  const chave = [area._rot, Math.round(p.Wc), tx, ty, tw, th, k.toFixed(2)].join('|');
  if (chave === p.chave) return;
  const meu = ++p.seq;
  if (p.tarefa) { try { p.tarefa.cancel(); } catch (e) {} }
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(tw * k)); c.height = Math.max(1, Math.ceil(th * k));
  const vp = p.page.getViewport({ scale: (p.Wc / p.vp0.width) * k, rotation: rotPdf(area) });
  const tarefa = p.page.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: [1, 0, 0, 1, -tx * k, -ty * k], background: 'rgb(255,255,255)' });
  p.tarefa = tarefa;
  try { await tarefa.promise; } catch (e) { return; }
  if (meu !== p.seq || area._pdf !== p) return;
  p.tarefa = null; p.chave = chave;
  c.className = 'pdf-tile';
  c.style.cssText = `left:${tx / p.Wc * 100}%;top:${ty / p.Hc * 100}%;width:${tw / p.Wc * 100}%;height:${th / p.Hc * 100}%;`;
  if (p.tile) p.tile.remove();
  p.tile = c; p.wrap.appendChild(c);
}
let _pdfT = null;
function agendarRenderPdf(area) {
  if (!area || area._tipo !== 'pdf') return;
  clearTimeout(_pdfT);
  _pdfT = setTimeout(() => { renderTile(area).catch(() => {}); }, 140);
}
async function refazerPdf(area) {   // depois de girar
  const p = area._pdf; if (!p) return;
  if (p.tile) { p.tile.remove(); p.tile = null; } p.chave = '';
  layoutV(area);
  await renderBase(area).catch(() => {});
  await renderTile(area).catch(() => {});
}

const telaLarga = () => window.matchMedia && window.matchMedia('(min-width: 900px)').matches;
// Posiciona o arquivo conforme o zoom e a rotação (0, 90, 180, 270 graus)
function layoutV(area) {
  const wrap = area.firstChild, rot = area._rot || 0;
  if (!wrap || !wrap.classList || !wrap.classList.contains('rot-wrap')) return;
  const W = area.clientWidth, H = area.clientHeight;
  if (area._tipo === 'pdf') {
    const p = area._pdf; if (!p) return;
    const W = area.clientWidth, z = area._zoom || 1;
    p.vp0 = p.page.getViewport({ scale: 1, rotation: rotPdf(area) });
    const base = telaLarga() ? Math.min(W, area.clientHeight * p.vp0.width / p.vp0.height) : W;   // no PC a planta cabe inteira na janela
    p.Wc = base * z; p.Hc = p.Wc * p.vp0.height / p.vp0.width;
    const mt = telaLarga() ? Math.max(0, (area.clientHeight - p.Hc) / 2) : 0;
    wrap.style.cssText = `position:relative;width:${p.Wc}px;height:${p.Hc}px;margin:${mt}px auto;background:#fff;`;
    return;
  }
  if (area._tipo === 'img') {
    const im = area._im, z = area._zoom || 1;
    const r = (im.naturalHeight / im.naturalWidth) || 1;
    const L = telaLarga();
    if (rot === 0 || rot === 2) {
      wrap.style.cssText = '';
      const wpx = L ? Math.min(W, H / r) * z : 0, mt = L ? Math.max(0, (H - wpx * r) / 2) : 0;
      im.style.cssText = `display:block;margin:${mt}px auto 0;max-width:none;width:${L ? wpx + 'px' : z * 100 + '%'};` + (rot === 2 ? 'transform:rotate(180deg);' : '');
    } else {
      const W0 = (L ? Math.min(W, H * r) : W) * z, w = W0 / r, mt = L ? Math.max(0, (H - w) / 2) : 0;
      wrap.style.cssText = `position:relative;width:${W0}px;height:${w}px;margin:${mt}px auto 0;`;
      im.style.cssText = `position:absolute;left:0;top:0;max-width:none;transition:none;width:${w}px;height:${W0}px;transform-origin:0 0;transform:` +
        (rot === 1 ? `translate(${W0}px,0) rotate(90deg)` : `translate(0,${w}px) rotate(-90deg)`) + ';';
    }
  }
}
// ─────────────── GESTOS: pinça (2 dedos) e toque duplo para ampliar ───────────────
(function () {
  let g = null, ultimo = 0, ultimoXY = null;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const areaDe = e => e.target && e.target.closest && e.target.closest('.m-visor-area');
  const zoomavel = a => a && (a._tipo === 'img' || a._tipo === 'pdf');
  function aplicar(a, z, cx, cy) {
    const r = a.getBoundingClientRect(), px = cx - r.left, py = cy - r.top;
    const fx = (a.scrollLeft + px) / Math.max(1, a.scrollWidth), fy = (a.scrollTop + py) / Math.max(1, a.scrollHeight);
    a._zoom = Math.min(10, Math.max(1, z));
    layoutV(a);
    a.scrollLeft = fx * a.scrollWidth - px; a.scrollTop = fy * a.scrollHeight - py;
  }
  document.addEventListener('touchstart', e => {
    const a = areaDe(e); if (!zoomavel(a)) return;
    if (e.touches.length === 2) { g = { a, d: dist(e.touches), z: a._zoom || 1 }; ultimo = 0; return; }
    if (e.touches.length === 1) {
      const t = e.touches[0], agora = Date.now();
      if (agora - ultimo < 320 && ultimoXY && Math.hypot(t.clientX - ultimoXY[0], t.clientY - ultimoXY[1]) < 40) {
        e.preventDefault(); ultimo = 0;
        aplicar(a, (a._zoom || 1) > 1.5 ? 1 : 3, t.clientX, t.clientY); agendarRenderPdf(a);
      } else { ultimo = agora; ultimoXY = [t.clientX, t.clientY]; }
    }
  }, { passive: false });
  document.addEventListener('touchmove', e => {
    if (!g || e.touches.length !== 2) return;
    e.preventDefault();
    aplicar(g.a, g.z * dist(e.touches) / g.d, (e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2);
  }, { passive: false });
  // computador: roda do mouse amplia, arrastar move, duplo clique amplia/volta
  document.addEventListener('wheel', e => {
    const a = areaDe(e); if (!zoomavel(a)) return;
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    aplicar(a, (a._zoom || 1) * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX, e.clientY); agendarRenderPdf(a);
  }, { passive: false });
  let arr = null;
  document.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    const a = areaDe(e); if (!zoomavel(a)) return;
    arr = { a, x: e.clientX, y: e.clientY, sl: a.scrollLeft, st: a.scrollTop };
    a.classList.add('arrastando'); e.preventDefault();
  });
  document.addEventListener('mousemove', e => {
    if (!arr) return;
    arr.a.scrollLeft = arr.sl - (e.clientX - arr.x); arr.a.scrollTop = arr.st - (e.clientY - arr.y);
  });
  document.addEventListener('mouseup', () => { if (arr) { arr.a.classList.remove('arrastando'); const a = arr.a; arr = null; agendarRenderPdf(a); } });
  document.addEventListener('dblclick', e => {
    const a = areaDe(e); if (!zoomavel(a)) return;
    aplicar(a, (a._zoom || 1) > 1.5 ? 1 : 3, e.clientX, e.clientY); agendarRenderPdf(a);
  });
  const fim = e => { if (g && e.touches.length < 2) { const a = g.a; g = null; agendarRenderPdf(a); } };
  document.addEventListener('touchend', fim); document.addEventListener('touchcancel', fim);
})();
window.zoomV = (id, f) => {
  const a = $(id); if (!a || (a._tipo !== 'img' && a._tipo !== 'pdf')) return;
  a._zoom = Math.min(10, Math.max(1, (a._zoom || 1) * f));
  layoutV(a); agendarRenderPdf(a);
};
window.girarV = id => {
  const a = $(id); if (!a || !a._tipo) { toast('Abra um arquivo primeiro.'); return; }
  if (a._tipo === 'pdf-ext') { toast('Neste aparelho o PDF não pode ser girado aqui. Use ↗ para abrir.'); return; }
  a._rot = ((a._rot || 0) + 1) % 4;
  try { localStorage.setItem('rot_' + a._arq.f, String(a._rot)); } catch (e) {}
  if (a._tipo === 'pdf') { refazerPdf(a); return; }
  layoutV(a);
};
window.addEventListener('resize', () => ['visorPrc', 'visorQuadra'].forEach(id => { const a = $(id); if (!a || !a._tipo) return; if (a._tipo === 'pdf') { layoutV(a); agendarRenderPdf(a); } else if (a._rot % 2) layoutV(a); }));
window.abrirExterno = id => { const a = $(id); if (a && a.dataset.url) window.open(a.dataset.url, '_blank'); };

// ─────────────── TELA DO MAPA ───────────────
window.abrirMapa = async function () {
  $('mapaTela').classList.add('aberta');
  if (!IDX) await carregarIndice();
  tela = { t: 'mapa' };
  renderTopo(); renderCorpo();
};
window.mapaVoltar = function () {
  if (tela.t === 'prc') { tela = { t: 'mapa' }; renderTopo(); renderCorpo(); }
  else $('mapaTela').classList.remove('aberta');
};
function cab(titulo, extra) {
  return `<div class="m-linha">
    <button class="m-voltar" onclick="mapaVoltar()">←</button>
    <div class="m-titulo">${titulo}</div>
    <button class="m-baixar" onclick="abrirDownload()">⬇️ Arquivos</button>
  </div>${extra || ''}`;
}
function renderTopo() {
  const t = $('mapaTopo');
  if (!IDX) { t.innerHTML = cab('🗺️ Mapa'); return; }
  if (tela.t === 'mapa') {
    t.innerHTML = cab('🗺️ Mapa de PRCs', `<div class="m-busca" style="flex-direction:column">
      <input id="buscaPrc" placeholder="🔎 Pesquisar PRC (ex: 44433)" inputmode="numeric" autocomplete="off" value="${esc(qPrc)}">
      <input id="buscaPq" placeholder="🔎 Pesquisar Planta Quadra (ex: 44433-21-26)" autocomplete="off" value="${esc(qPq)}"></div>`);
    $('buscaPrc').oninput = e => { qPrc = e.target.value; renderCorpo(); };
    $('buscaPrc').onkeydown = e => {
      if (e.key !== 'Enter') return;
      const m = codigosPrc().filter(c => c.includes(qPrc.trim()));
      if (qPrc.trim() && m.length === 1) abrirPrc(m[0]);
    };
    $('buscaPq').oninput = e => { qPq = e.target.value; renderCorpo(); };
  } else {
    t.innerHTML = cab('PRC ' + tela.prc, `<div class="m-busca">
      <input id="buscaQ" placeholder="🔎 Pesquisar Planta Quadra nesta PRC (ex: 21-26)" autocomplete="off" value="${esc(tela.q || '')}"></div>`);
    $('buscaQ').oninput = e => { tela.q = e.target.value; renderCorpo(); };
  }
}
function consultaQ(txt) { return txt.trim().replace(/[^\d]+/g, '-').replace(/^-|-$/g, ''); }

function renderCorpo() {
  const c = $('mapaCorpo');
  if (!IDX) {
    c.innerHTML = `<div class="m-vazio">Não foi possível carregar o índice de PRCs.<br>Conecte à internet e tente de novo.</div>`;
    return;
  }
  if (tela.t === 'mapa') return corpoMapa(c);
  return corpoPrc(c);
}

// Posição real das PRCs (lida da "Articulação das folhas"); '' = sem folha
const PRC_GRADE = [
  ['44342','44431','44432','44441','44442'],
  ['44344','44433','44434','44443','44444'],
  ['44362','44451','44452','44461','44462'],
  ['44364','44453','44454','44463',''],
  ['','43211','43212','','']
];
// Quadrantes na ordem da folha: 6 colunas x 4 linhas
const QUAD_GRADE = ['11','12','21','22','31','32','13','14','23','24','33','34','41','42','51','52','61','62','43','44','53','54','63','64'];

function corpoMapa(c) {
  const q = consultaQ(qPq);
  if (qPq.trim().length >= 2 && q) {
    const r = ALLQ.filter(x => x.id.includes(q));
    c.innerHTML = `<div class="m-aviso">${r.length} planta(s) encontrada(s)${r.length > 80 ? ' — mostrando 80, refine a busca' : ''}</div>` +
      (r.slice(0, 80).map(x => `<div class="m-res" onclick="abrirQuadra('${x.id}')">📐 <b>${x.id}</b>
        <span class="tag">PRC ${x.p}${x.arqs.length ? '' : ' · pendente'}</span></div>`).join('') ||
        '<div class="m-vazio">Nenhuma planta com esse número.</div>');
    return;
  }
  const codes = codigosPrc(), busca = qPrc.trim();
  const cel = k => {
    if (!k) return '<div class="m-prc vazio"></div>';
    const nq = Object.values(IDX.quadras[k] || {}).reduce((s, o) => s + Object.keys(o).length, 0);
    const cls = (IDX.prcs[k] ? '' : ' sem-mapa') + (busca ? (k.includes(busca) ? ' achou' : ' apagado') : '');
    return `<div class="m-prc${cls}" onclick="abrirPrc('${k}')">${k}<small>${pl(nq, 'quadra')}</small></div>`;
  };
  const noMapa = new Set(PRC_GRADE.flat());
  const extras = codes.filter(k => !noMapa.has(k));
  c.innerHTML = `<div class="m-aviso">Toque numa PRC para abrir o mapa dela. As PRCs estão na <b>posição real</b> (norte para cima). Borda amarela = arquivo ainda não enviado.</div>
    <div class="m-real">${PRC_GRADE.map(l => l.map(cel).join('')).join('')}</div>` +
    (extras.length ? `<div class="m-sec">Outras PRCs</div><div class="m-real" style="grid-template-columns:repeat(4,1fr)">${extras.map(cel).join('')}</div>` : '');
}

window.abrirPrc = function (p) {
  $('mapaTela').classList.add('aberta');
  const abrir = () => { tela = { t: 'prc', prc: p, qd: null, q: '' }; renderTopo(); renderCorpo(); };
  if (!IDX) carregarIndice().then(abrir); else abrir();
  if (window.fecharModal) fecharModal();
};

function corpoPrc(c) {
  const p = tela.prc, info = IDX.prcs[p], qd = IDX.quadras[p] || {};
  const busca = consultaQ(tela.q || '');
  if (busca) {
    const r = ALLQ.filter(x => x.p === p && (x.id.includes(p + '-' + busca) || x.id.includes(busca)));
    c.innerHTML = `<div class="m-aviso">${r.length} planta(s) nesta PRC</div>` +
      (r.map(x => `<div class="m-res" onclick="abrirQuadra('${x.id}')">📐 <b>${x.id}</b><span class="tag">${x.arqs.length ? '' : 'pendente'}</span></div>`).join('') ||
        '<div class="m-vazio">Nenhuma planta com esse número nesta PRC.</div>');
    return;
  }
  let h = info
    ? `<div class="m-visor"><div class="m-visor-area" id="visorPrc"></div>
        <div class="m-visor-barra"><button onclick="zoomV('visorPrc',1.4)">＋</button><button onclick="zoomV('visorPrc',1/1.4)">－</button><button onclick="girarV('visorPrc')" title="Girar o arquivo">⟳</button><button onclick="compartilhar('prc')" title="Compartilhar">📤</button><button onclick="abrirExterno('visorPrc')">↗</button></div></div>`
    : `<div class="m-visor"><div class="m-vazio" style="color:#ddd">O arquivo do mapa da PRC ${p} ainda não foi enviado.</div></div>`;
  h += `<div class="m-sec">📍 Quadrantes — toque para ver as quadras</div><div class="m-quads">`;
  QUAD_GRADE.forEach(k => {
    const ex = qd[k];
    h += ex ? `<div class="m-q${tela.qd === k ? ' ativo' : ''}" onclick="escolherQuadrante('${k}')">${k}<small>${pl(Object.keys(ex).length, 'quadra')}</small></div>`
            : `<div class="m-q off">${k}</div>`;
  });
  h += '</div>';
  if (tela.qd && qd[tela.qd]) {
    h += `<div class="m-sec">📐 Quadras do quadrante ${tela.qd}</div><div class="m-lista">` +
      Object.keys(qd[tela.qd]).sort().map(n => {
        const id = `${p}-${tela.qd}-${n}`, ok = qd[tela.qd][n].length > 0;
        return `<div class="m-quadra ${ok ? 'ok' : 'pend'}" onclick="abrirQuadra('${id}')">${n}<small>${ok ? '✔ abrir' : 'em conversão'}</small></div>`;
      }).join('') + '</div>';
  }
  c.innerHTML = h;
  if (info) mostrarNoVisor($('visorPrc'), { f: info.f });
}
window.escolherQuadrante = function (k) {
  tela.qd = tela.qd === k ? null : k;
  const st = $('mapaCorpo').scrollTop;
  renderCorpo();
  if (tela.qd) { const s = document.querySelectorAll('#mapaCorpo .m-sec')[1]; if (s) s.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  else $('mapaCorpo').scrollTop = st;
};

// ─────────────── TELA DA QUADRA ───────────────
window.abrirQuadra = function (id) {
  const q = BYID.get(id); if (!q) return;
  window._quadraAtual = id;
  $('quadraTela').classList.add('aberta');
  inscMostrar(true);
  $('quadraTitulo').textContent = 'Quadra ' + id;
  const abas = $('quadraAbas'), area = $('visorQuadra');
  if (!q.arqs.length) {
    abas.style.display = 'none';
    area.innerHTML = `<div class="m-vazio" style="color:#ddd">📐 A planta da quadra ${id} ainda não foi convertida.<br><br>Ela existe só em DWG. Exporte para PDF e rode o script de preparação.</div>`;
    area.dataset.url = ''; return;
  }
  if (q.arqs.length > 1) {
    abas.style.display = 'flex';
    abas.innerHTML = q.arqs.map((a, i) => `<button class="${i ? '' : 'ativo'}" data-i="${i}">${esc(a.t || 'Folha ' + (i + 1))}</button>`).join('');
    abas.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      abas.querySelectorAll('button').forEach(x => x.classList.remove('ativo')); b.classList.add('ativo');
      mostrarNoVisor(area, q.arqs[+b.dataset.i]);
    };
  } else abas.style.display = 'none';
  mostrarNoVisor(area, q.arqs[0]);
};
window.abrirZoneamento = function () {
  window._quadraAtual = null;
  $('quadraTela').classList.add('aberta');
  inscMostrar(false);
  $('quadraTitulo').textContent = 'Mapa de Zoneamento';
  $('quadraAbas').style.display = 'none';
  mostrarNoVisor($('visorQuadra'), { f: 'zoneamento.webp', loc: true });
};

// ─────────────── COMPARTILHAR PRC / PLANTA QUADRA ───────────────
const baseSite = () => window.SITE_URL || (location.origin + location.pathname.replace(/[^/]*$/, ''));
let _compart = null;
window.compartilhar = function (tipo) {
  let id, area, titulo, param;
  if (tipo === 'prc') { id = tela && tela.prc; area = $('visorPrc'); titulo = 'PRC ' + id; param = 'prc=' + id; }
  else { id = window._quadraAtual; area = $('visorQuadra'); titulo = 'Quadra ' + id; param = 'quadra=' + id; }
  if (!id) { toast('Abra uma PRC ou uma planta de quadra para compartilhar.'); return; }
  _compart = { titulo, url: baseSite() + '?' + param, arq: area && area._arq, area };
  abrirModal('📤 Compartilhar', `
    <p style="font-size:14px;color:#555;margin-bottom:12px"><b>${esc(titulo)}</b></p>
    <button class="bairro-opcao" onclick="compartilharLink()"><span class="ic">🔗</span><div>Enviar o link<small>Quem receber abre direto nesta ${tipo === 'prc' ? 'PRC' : 'planta'} (precisa entrar no app)</small></div></button>
    <button class="bairro-opcao" onclick="compartilharArquivo()"><span class="ic">📎</span><div>Enviar o arquivo<small>${tipo === 'prc' ? 'Imagem do mapa' : 'PDF ou imagem da planta'}, para WhatsApp, e-mail etc.</small></div></button>`);
};
window.compartilharLink = async function () {
  const c = _compart; if (!c) return;
  fecharModal();
  const texto = c.titulo + ' · FiscMap';
  try { if (navigator.share) { await navigator.share({ title: c.titulo, text: texto, url: c.url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(c.url); toast('🔗 Link copiado. Cole onde quiser enviar.'); }
  catch (e) { abrirModal('🔗 Link', `<p style="font-size:13px;word-break:break-all;user-select:all">${esc(c.url)}</p><p class="d-nota">Selecione e copie o link acima.</p>`); }
};
window.compartilharArquivo = async function () {
  const c = _compart; if (!c) return;
  const url = c.area && c.area.dataset.url;
  if (!url || !c.arq) { toast('Este arquivo ainda não está disponível.'); return; }
  try {
    toast('Preparando o arquivo…');
    const blob = await (await fetch(url)).blob();
    const ext = ((c.arq.f.match(/\.(\w+)$/) || [])[1] || 'pdf').toLowerCase();
    const tipoMime = blob.type || (ext === 'pdf' ? 'application/pdf' : 'image/' + (ext === 'jpg' ? 'jpeg' : ext));
    const file = new File([blob], c.titulo.replace(/\s+/g, '_') + '.' + ext, { type: tipoMime });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      fecharModal();
      await navigator.share({ files: [file], title: c.titulo });
    } else toast('Este aparelho não envia arquivos daqui. Use "Enviar o link".');
  } catch (e) { if (!e || e.name !== 'AbortError') toast('Não foi possível enviar o arquivo. Tente o link.'); }
};
// Abre direto numa PRC/quadra a partir de um link compartilhado (?prc=44433 ou ?quadra=44433-21-27)
window.abrirLink = function (p) {
  if (!p) return;
  const prc = p.quadra ? p.quadra.split('-')[0] : p.prc;
  if (!/^\d{5}$/.test(prc || '')) return;
  if (p.quadra && !/^\d{5}-\d{2}-\d{2}$/.test(p.quadra)) return;
  (IDX ? Promise.resolve() : carregarIndice()).then(() => {
    abrirPrc(prc);
    if (p.quadra) abrirQuadra(p.quadra);
  }).catch(() => {});
};
window.fecharQuadra = () => { $('quadraTela').classList.remove('aberta'); inscMostrar(false); };

// ─────────────── BLOCO DE NOTAS: INSCRIÇÃO IMOBILIÁRIA ───────────────
const SITE_PREFEITURA = 'https://itaquaquecetuba.siltecnologia.com.br/';
let inscEl = null, inscArrasto = null, inscRot = 0;
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
function inscCriar() {
  if (inscEl) return inscEl;
  const el = document.createElement('div');
  el.className = 'insc';
  el.innerHTML = `<div class="insc-topo" id="inscTopo"><span>📝 Inscrição imobiliária</span>
      <button id="inscGirar" title="Girar o bloco" aria-label="Girar o bloco">⟳</button>
      <button id="inscMin" title="Minimizar" aria-label="Minimizar">–</button></div>
    <div class="insc-corpo">
      <input id="inscTxt" placeholder="ex: 44453-10-60-0060" autocomplete="off" autocapitalize="off" spellcheck="false">
      <div class="insc-btns"><button id="inscCopiar" class="cop">📋 Copiar</button><button id="inscLimpar" title="Apagar" aria-label="Apagar">🗑️</button></div>
    </div>`;
  document.body.appendChild(el);
  inscEl = el;
  const txt = el.querySelector('#inscTxt'), topo = el.querySelector('#inscTopo');
  txt.value = lsGet('insc_txt', '');
  txt.addEventListener('input', () => lsSet('insc_txt', txt.value));
  txt.addEventListener('keydown', e => { if (e.key === 'Enter') inscCopiar(); });
  el.querySelector('#inscCopiar').onclick = inscCopiar;
  el.querySelector('#inscLimpar').onclick = () => { txt.value = ''; lsSet('insc_txt', ''); txt.focus(); };
  el.querySelector('#inscMin').onclick = () => inscMinimizar(!el.classList.contains('min'));
  inscRot = (+lsGet('insc_rot', '0') || 0) % 4;
  el.querySelector('#inscGirar').onclick = () => { inscRot = (inscRot + 1) % 4; lsSet('insc_rot', String(inscRot)); inscPosicionar(el.offsetLeft, el.offsetTop); };
  inscMinimizar(lsGet('insc_min', '0') === '1', true);
  // posição (arrastar pelo cabeçalho)
  let pos = null; try { pos = JSON.parse(lsGet('insc_pos', 'null')); } catch (e) {}
  inscPosicionar(pos ? pos.x : 10, pos ? pos.y : 130);
  topo.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    inscArrasto = { dx: e.clientX - el.offsetLeft, dy: e.clientY - el.offsetTop };
    try { topo.setPointerCapture(e.pointerId); } catch (_) {}
  });
  topo.addEventListener('pointermove', e => { if (inscArrasto) inscPosicionar(e.clientX - inscArrasto.dx, e.clientY - inscArrasto.dy); });
  const fim = () => { if (!inscArrasto) return; inscArrasto = null; lsSet('insc_pos', JSON.stringify({ x: el.offsetLeft, y: el.offsetTop })); };
  topo.addEventListener('pointerup', fim); topo.addEventListener('pointercancel', fim);
  window.addEventListener('resize', () => inscPosicionar(el.offsetLeft, el.offsetTop));
  return el;
}
function inscPosicionar(x, y) {
  const el = inscEl; if (!el) return;
  const w = el.offsetWidth, h = el.offsetHeight, impar = inscRot % 2 === 1;
  const bw = impar ? h : w, bh = impar ? w : h;       // tamanho que ocupa na tela, já girado
  const mx = Math.max(0, window.innerWidth - bw), my = Math.max(0, window.innerHeight - bh);
  el.style.left = Math.min(Math.max(0, x), mx) + 'px';
  el.style.top = Math.min(Math.max(0, y), my) + 'px';
  el.style.transformOrigin = '0 0';
  el.style.transform = inscRot === 0 ? '' : inscRot === 1 ? `translate(${h}px,0) rotate(90deg)`
    : inscRot === 2 ? `translate(${w}px,${h}px) rotate(180deg)` : `translate(0,${w}px) rotate(270deg)`;
}
function inscMinimizar(min, semSalvar) {
  inscEl.classList.toggle('min', min);
  const b = inscEl.querySelector('#inscMin'); b.textContent = min ? '+' : '–'; b.title = min ? 'Abrir' : 'Minimizar';
  if (!semSalvar) lsSet('insc_min', min ? '1' : '0');
  inscPosicionar(inscEl.offsetLeft, inscEl.offsetTop);
}
function inscMostrar(on) {
  if (on) { inscCriar().classList.add('on'); inscPosicionar(inscEl.offsetLeft, inscEl.offsetTop); }
  else if (inscEl) inscEl.classList.remove('on');
}
async function inscCopiar() {
  const txt = inscEl.querySelector('#inscTxt'), v = txt.value.trim();
  if (!v) { toast('Digite o número da inscrição primeiro.'); txt.focus(); return; }
  let ok = false;
  try { await navigator.clipboard.writeText(v); ok = true; } catch (e) {}
  if (!ok) {
    try { txt.select(); txt.setSelectionRange(0, 999); ok = document.execCommand('copy'); txt.blur(); } catch (e) {}
  }
  if (!ok) { toast('Não foi possível copiar. Selecione o texto e copie manualmente.'); return; }
  abrirModal('✅ Copiado!', `
    <p style="font-size:15px;color:#333;margin-bottom:4px">A inscrição <b>${esc(v)}</b> foi copiada.</p>
    <p style="font-size:14px;color:#555;margin-bottom:14px">Deseja entrar no site da Prefeitura para consultar?</p>
    <div class="btn-row" style="flex-direction:column">
      <button class="btn btn-blue" onclick="window.open('${SITE_PREFEITURA}','_blank','noopener');fecharModal()">🌐 Entrar no site</button>
      <button class="btn btn-gray" onclick="fecharModal()">Não entrar</button>
    </div>`);
}

// ─────────────── BAIRRO: Google Maps ou PRC ───────────────
function prcsDoBairro(b) {
  const e = bairroPrc.find(x => norm(x.b) === norm(b));
  return e ? e.p : [];
}
window.escolherBairro = function (b) {
  const ps = prcsDoBairro(b);
  const sub = ps.length ? `${ps.length === 1 ? 'PRC' : 'PRCs'} ${ps.join(', ')}` : 'Nenhuma PRC vinculada a este bairro ainda';
  abrirModal('📍 ' + esc(b), `
    <button class="bairro-opcao" onclick="fecharModal();abrirMaps('${b.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}')">
      <span class="ic">🗺️</span><div>Abrir no Google Maps<small>Ver a localização do bairro</small></div></button>
    <button class="bairro-opcao" ${ps.length ? '' : 'style="opacity:.55"'} onclick="prcDoBairro('${ps.join(',')}')">
      <span class="ic">📘</span><div>Abrir a(s) PRC(s) do bairro<small>${esc(sub)}</small></div></button>
    <div id="prcEscolha"></div>
    ${ps.length ? '' : '<p class="d-nota">O administrador pode vincular o bairro às PRCs em ⚙️ Gerenciar → “Vincular bairros às PRCs”.</p>'}`);
};
window.prcDoBairro = function (lista) {
  const ps = lista ? lista.split(',') : [];
  if (!ps.length) { toast('Este bairro ainda não tem PRC vinculada.'); return; }
  if (ps.length === 1) { abrirPrc(ps[0]); return; }
  $('prcEscolha').innerHTML = `<div class="m-sec">Escolha a PRC</div><div class="prc-chips">` +
    ps.map(p => `<button onclick="abrirPrc('${p}')">${p}</button>`).join('') + '</div>';
};

// ─────────────── ADMIN: vincular bairros às PRCs ───────────────
window.abrirVincular = function () {
  const linhas = bairroPrc.map(x => `${x.b} = ${x.p.join(', ')}`).join('\n');
  abrirModal('🔗 Vincular bairros às PRCs', `
    <p class="d-nota" style="margin-top:0">Uma linha por bairro: <b>NOME DO BAIRRO = 44433, 44434</b></p>
    <textarea id="vincTxt" rows="12" style="font-size:12px;font-family:monospace;white-space:pre">${esc(linhas)}</textarea>
    <button class="btn btn-gray" style="width:100%;margin-top:10px" onclick="vincPreencher()">📋 Listar todos os bairros (sem vínculo)</button>
    <div id="vincErro" class="erro-msg"></div>
    <div class="btn-row"><button class="btn btn-gray" onclick="abrirGerenciar()">Cancelar</button>
    <button class="btn btn-blue" onclick="vincSalvar()">Salvar</button></div>`);
};
window.vincPreencher = function () {
  const ja = new Map(bairroPrc.map(x => [norm(x.b), x]));
  const todos = [...new Set(areas.flatMap(a => a.bairros))].sort();
  $('vincTxt').value = todos.map(b => { const e = ja.get(norm(b)); return `${b} = ${e ? e.p.join(', ') : ''}`; }).join('\n');
};
window.vincSalvar = async function () {
  const lista = [], desconhecidas = new Set(), known = IDX ? new Set(codigosPrc()) : null;
  $('vincTxt').value.split('\n').forEach(l => {
    const i = l.lastIndexOf('='); if (i < 0) return;
    const b = l.slice(0, i).trim(), p = [...new Set(l.slice(i + 1).match(/\d{5}/g) || [])];
    if (!b || !p.length) return;
    p.forEach(x => { if (known && !known.has(x)) desconhecidas.add(x); });
    lista.push({ b, p });
  });
  try {
    const { doc, setDoc } = window._fbModules;
    await setDoc(doc(window._db, 'config', 'bairro_prc'), { lista });
    bairroPrc = lista;
    try { localStorage.setItem('bairro_prc', JSON.stringify(lista)); } catch (e) {}
    fecharModal();
    toast(`✅ ${lista.length} bairro(s) vinculados` + (desconhecidas.size ? ` · PRC sem arquivo: ${[...desconhecidas].join(', ')}` : ''), true);
  } catch (e) { $('vincErro').textContent = 'Não foi possível salvar. Verifique a internet.'; }
};

// ─────────────── DOWNLOAD OFFLINE ───────────────
function lista(esc_) {
  const out = [];
  if (!IDX) return out;
  for (const k in IDX.prcs) out.push({ f: IDX.prcs[k].f, s: IDX.prcs[k].s || 0 });
  if (esc_ === 'tudo') ALLQ.forEach(q => q.arqs.forEach(a => out.push({ f: a.f, s: a.s || 0 })));
  return out;
}
window.abrirDownload = async function () {
  if (!IDX && !(await carregarIndice())) { toast('Conecte à internet para ver os arquivos.'); return; }
  let livre = '';
  try { const e = await navigator.storage.estimate(); livre = `<div class="d-linha"><span>💾 Espaço livre no aparelho</span><b>≈ ${fmt(e.quota - e.usage)}</b></div>`; } catch (e) {}
  const total = TOT.prc.b + TOT.pq.b;
  const feito = localStorage.getItem('dl_tudo') ? 'tudo' : (localStorage.getItem('dl_prc') ? 'prc' : '');
  abrirModal('⬇️ Arquivos do aplicativo', `
    <p style="font-size:14px;color:#555;margin-bottom:6px">Para abrir mapas e plantas sem depender da internet, o app baixa os arquivos para o aparelho <b>uma única vez</b>.</p>
    <div class="d-linha"><span>📘 PRCs (mapas) · ${TOT.prc.n} arquivos</span><b>${fmt(TOT.prc.b)}</b></div>
    <div class="d-linha"><span>📐 Plantas de quadra · ${TOT.pq.n} arquivos</span><b>${fmt(TOT.pq.b)}</b></div>
    <div class="d-linha" style="font-weight:700"><span>Total ocupado no aparelho</span><b style="font-size:16px">${fmt(total)}</b></div>
    ${livre}
    ${feito ? `<p class="d-nota" style="color:var(--green)">✔ ${feito === 'tudo' ? 'Tudo já foi baixado' : 'PRCs já baixadas'} neste aparelho.</p>` : ''}
    ${IDX.estimado ? '<p class="d-nota">⚠️ Tamanhos estimados. Os valores finais aparecem depois que os arquivos convertidos forem publicados.</p>' : ''}
    <div id="dlProg" style="display:none"><div class="d-barra"><i id="dlBar"></i></div><div class="d-nota" id="dlTxt" style="margin-top:0"></div></div>
    <div class="btn-row" id="dlBtns" style="flex-direction:column">
      <button class="btn btn-blue" onclick="baixar('tudo')">⬇️ Baixar tudo (${fmt(total)})</button>
      <button class="btn btn-green" onclick="baixar('prc')">📘 Baixar só as PRCs (${fmt(TOT.prc.b)})</button>
      <button class="btn btn-gray" onclick="dlFechar()">Agora não — abrir conforme eu usar</button>
    </div>
    <p class="d-nota">Dica: use Wi-Fi. Sem baixar, cada arquivo é carregado na hora em que você abre e precisa de internet.</p>`);
};
window.dlFechar = function () {
  if (baixando) { cancelar = true; }
  try { localStorage.setItem('dlVisto', '1'); } catch (e) {}
  fecharModal();
};
window.baixar = async function (modo) {
  if (baixando) return;
  try { localStorage.setItem('dlVisto', '1'); } catch (e) {}
  if (!window.caches) { toast('Este navegador não permite guardar arquivos.'); return; }
  const itens = lista(modo), totB = itens.reduce((s, x) => s + x.s, 0);
  baixando = true; cancelar = false;
  $('dlBtns').innerHTML = '<button class="btn btn-gray" onclick="dlFechar()">Cancelar</button>';
  $('dlProg').style.display = 'block';
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
  const cache = await caches.open(CN);
  let n = 0, b = 0, falhas = 0, i = 0;
  const atualiza = () => {
    if (!$('dlBar')) return;
    $('dlBar').style.width = (itens.length ? n / itens.length * 100 : 100) + '%';
    $('dlTxt').textContent = `${n} de ${itens.length} arquivos · ${fmt(b)} de ${fmt(totB)}` + (falhas ? ` · ${falhas} falha(s)` : '');
  };
  async function um() {
    while (i < itens.length && !cancelar) {
      const it = itens[i++], url = BASE + it.f;
      try {
        if (!(await cache.match(url))) {
          const r = await fetch(url);
          if (!r.ok) throw new Error(r.status);
          await cache.put(url, r);
        }
        b += it.s;
      } catch (e) { falhas++; }
      n++; atualiza();
    }
  }
  atualiza();
  await Promise.all([um(), um(), um(), um()]);
  baixando = false;
  if (!$('dlTxt')) return;
  if (cancelar) { toast('Download cancelado. O que já foi baixado fica guardado.'); return; }
  if (!falhas) { try { localStorage.setItem(modo === 'tudo' ? 'dl_tudo' : 'dl_prc', '1'); if (modo === 'tudo') localStorage.setItem('dl_prc', '1'); } catch (e) {} }
  $('dlBtns').innerHTML = '<button class="btn btn-blue" onclick="fecharModal()">Concluir</button>';
  $('dlTxt').innerHTML = falhas
    ? `⚠️ ${n - falhas} baixados, <b>${falhas} não encontrados</b> (provavelmente ainda não publicados). Os demais já funcionam sem internet.`
    : `✅ Pronto! ${n} arquivos (${fmt(b)}) guardados no aparelho.`;
};

// ─────────────── FIREBASE: vínculos bairro → PRC ───────────────
let ligado = false;
function ligarFirebase() {
  if (ligado || !window._db || !window._fbModules) return;
  ligado = true;
  const { doc, onSnapshot } = window._fbModules;
  onSnapshot(doc(window._db, 'config', 'bairro_prc'), s => {
    if (!s.exists()) return;
    bairroPrc = s.data().lista || [];
    try { localStorage.setItem('bairro_prc', JSON.stringify(bairroPrc)); } catch (e) {}
  }, () => {});
}
try { bairroPrc = JSON.parse(localStorage.getItem('bairro_prc') || '[]'); } catch (e) { bairroPrc = []; }
window.addEventListener('firebase-ready', ligarFirebase);
ligarFirebase();

// ─────────────── INÍCIO ───────────────
carregarIndice().then(ok => {
  if (ok && !localStorage.getItem('dlVisto')) setTimeout(() => window.abrirDownload(), 900);
});
// Sem internet / Firebase fora do ar: mostra as áreas padrão em vez de ficar carregando
setTimeout(() => {
  try {
    if (!areas.length) { areas = AREAS_INICIAIS; renderizar(); }
  } catch (e) {}
}, 5000);

// Permite instalar o app e abrir o "casco" sem internet
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

})();
