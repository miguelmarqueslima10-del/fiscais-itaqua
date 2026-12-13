/* ════════════════════════════════════════════════════════════════
   LOGIN · CADASTRO · APROVAÇÃO DO ADMIN · RECUPERAR SENHA
   (script clássico: usa sha256, hashAtual, abrirModal, fecharModal, toast do index.html)

   Como funciona:
   - Ao abrir o app, aparece a tela de login. Nada fica "lembrado": toda vez que abre, entra de novo.
   - Administrador: entra só com a senha de admin, sem aprovação.
   - Usuário: cria conta (e-mail confirmado por código), faz login e, na PRIMEIRA vez,
     o administrador precisa aceitar na aba ✅ Confirmações. Depois disso não precisa mais.
   - Contas ficam na coleção "usuarios" do Firestore. A senha é guardada só como hash (PBKDF2).
   - E-mails são enviados pelo EmailJS (config.js).
   ════════════════════════════════════════════════════════════════ */
(function () {
'use strict';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COL = 'usuarios';
const LIMITE_FALHAS = 5, BLOQUEIO_MS = 60000, CODIGO_MS = 10 * 60000, REENVIO_MS = 60000, CODIGO_TENT = 5;
const cfgEmail = () => window.EMAILJS || {};
const emailConfigurado = () => { const c = cfgEmail(); return !!(c.service && c.template && c.key); };

window.SESSAO = null;
let pend = null;          // cadastro ou recuperação em andamento (fica só na memória)
let unsubEspera = null;   // acompanha a aprovação enquanto a pessoa espera
let unsubPedidos = null;  // admin: avisos de novos pedidos
let linkPendente = null;  // link compartilhado que deve abrir depois do login

/* ─────────── utilidades ─────────── */
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const normUser = s => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const SENIOR_ID = 'senioradm', SENIOR_NOME = 'SêniorAdm';
const SENIOR_SALT = 'AAECAwQFBgcICQoLDA0ODw==', SENIOR_HASH = 'sah/JpDiSsnP1sJvS/KbjDN1ef2q28hCRaj+mPbe1/8=';
const RESERVADOS = [SENIOR_ID, 'admin', 'administrador', 'adm', 'senior'];
const userValido = s => /^[a-z0-9._-]{3,24}$/.test(s) && RESERVADOS.indexOf(s) < 0;
const normEmail = s => String(s || '').trim().toLowerCase();
const emailValido = s => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const deB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const novoSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)));
async function derivar(senha, saltB64) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: deB64(saltB64), iterations: 150000, hash: 'SHA-256' }, k, 256);
  return b64(bits);
}

/* ─────────── bloqueio por tentativas erradas (neste aparelho) ─────────── */
function falhas() { try { return JSON.parse(lsGet('lg_falhas', '{}')); } catch (e) { return {}; } }
function bloqueadoAte() { return falhas().ate || 0; }
function registrarFalha() {
  const f = falhas(); f.n = (f.n || 0) + 1;
  if (f.n >= LIMITE_FALHAS) { f.ate = Date.now() + BLOQUEIO_MS; f.n = 0; }
  lsSet('lg_falhas', JSON.stringify(f));
}
const zerarFalhas = () => lsSet('lg_falhas', '{}');
function checarBloqueio() {
  const resta = bloqueadoAte() - Date.now();
  if (resta > 0) { msg(`Muitas tentativas erradas. Espere ${Math.ceil(resta / 1000)} segundos.`); return true; }
  return false;
}

/* ─────────── Firebase ─────────── */
function fbPronto() {
  return new Promise(res => {
    if (window._db && window._fbModules) return res(true);
    const t = setTimeout(() => res(false), 8000);
    window.addEventListener('firebase-ready', () => { clearTimeout(t); res(true); }, { once: true });
  });
}
const refUser = id => { const m = window._fbModules; return m.doc(m.collection(window._db, COL), id); };
async function lerUsuario(id) { const s = await window._fbModules.getDoc(refUser(id)); return s.exists() ? s.data() : null; }
const gravarUsuario = (id, dados) => window._fbModules.setDoc(refUser(id), dados, { merge: true });
async function emailJaUsado(email) {
  const m = window._fbModules;
  const s = await m.getDocs(m.query(m.collection(window._db, COL), m.where('email', '==', email)));
  return !s.empty;
}

/* ─────────── e-mail (EmailJS) ─────────── */
async function enviarEmail(para, assunto, mensagem) {
  const c = cfgEmail();
  if (!emailConfigurado()) throw new Error('email-nao-configurado');
  const r = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ service_id: c.service, template_id: c.template, user_id: c.key,
      template_params: { to_email: para, subject: assunto, message: mensagem, app_name: 'FiscMap' } })
  });
  if (!r.ok) throw new Error('email-falhou');
}

/* ─────────── tela ─────────── */
function montar() {
  if ($('loginTela')) return;
  const d = document.createElement('div');
  d.id = 'loginTela';
  d.innerHTML = '<div class="lg-caixa"><div class="lg-logo">📋</div><h1>FiscMap</h1><div class="lg-sub">Agentes Fiscais de Obras e Posturas</div><div id="lgConteudo"></div></div>';
  document.body.appendChild(d);
}
function msg(t, tipo) { const m = $('lgMsg'); if (m) { m.textContent = t || ''; m.className = 'lg-msg' + (tipo ? ' ' + tipo : ''); } }
function ocupado(on, texto) {
  document.querySelectorAll('#lgConteudo .lg-btn').forEach(b => { b.disabled = on; });
  if (on && texto) msg(texto, 'info');
}
const enter = fn => `onkeydown="if(event.key==='Enter'){${fn}}"`;

function ver(nome, d) {
  if (unsubEspera && nome !== 'aguardando') { try { unsubEspera(); } catch (e) {} unsubEspera = null; }
  const c = $('lgConteudo'); if (!c) return;
  const V = {
    entrar: () => `
      <div class="lg-abas"><button id="lgAbaU" class="ativo" onclick="LG.aba('u')">Usuário</button><button id="lgAbaA" onclick="LG.aba('a')">Administrador</button><button id="lgAbaS" onclick="LG.aba('s')">Sênior</button></div>
      <div id="lgFormU">
        <label for="lgUser">Nome de usuário</label>
        <input id="lgUser" autocapitalize="off" autocomplete="username" spellcheck="false" ${enter('LG.entrar()')}>
        <label for="lgSenha">Senha</label>
        <input id="lgSenha" type="password" autocomplete="current-password" ${enter('LG.entrar()')}>
        <button class="lg-btn" onclick="LG.entrar()">Confirmar</button>
        <div class="lg-links"><a onclick="LG.ver('cadastro')">Criar conta</a><a onclick="LG.ver('recuperar')">Esqueci a senha</a></div>
      </div>
      <div id="lgFormA" hidden>
        <label for="lgUserA">Seu nome de usuário</label>
        <input id="lgUserA" autocapitalize="off" autocomplete="off" spellcheck="false" ${enter('LG.entrarAdmin()')}>
        <label for="lgSenhaA">Senha de administrador</label>
        <input id="lgSenhaA" type="password" autocomplete="current-password" ${enter('LG.entrarAdmin()')}>
        <button class="lg-btn" onclick="LG.entrarAdmin()">Entrar como administrador</button>
        <p class="lg-nota">O administrador entra direto, sem precisar de aprovação. O nome de usuário aparece para o sênior, que pode remover o acesso.</p>
      </div>
      <div id="lgFormS" hidden>
        <label for="lgUserS">Usuário sênior</label>
        <input id="lgUserS" autocapitalize="off" autocomplete="off" spellcheck="false" ${enter('LG.entrarSenior()')}>
        <label for="lgSenhaS">Senha</label>
        <input id="lgSenhaS" type="password" autocomplete="off" ${enter('LG.entrarSenior()')}>
        <button class="lg-btn" onclick="LG.entrarSenior()">Entrar como sênior</button>
        <p class="lg-nota">O sênior gerencia tudo e não pode ser removido.</p>
      </div>
      <div id="lgMsg" class="lg-msg"></div>`,
    cadastro: () => `
      <h2>Criar conta</h2>
      <label for="cdUser">Nome de usuário</label>
      <input id="cdUser" autocapitalize="off" autocomplete="username" spellcheck="false" placeholder="ex: joao.silva">
      <label for="cdEmail">E-mail</label>
      <input id="cdEmail" type="email" autocomplete="email" autocapitalize="off" placeholder="seu@email.com">
      <label for="cdS1">Senha</label>
      <input id="cdS1" type="password" autocomplete="new-password" placeholder="mínimo 6 caracteres">
      <label for="cdS2">Confirmar a senha</label>
      <input id="cdS2" type="password" autocomplete="new-password" ${enter('LG.cadastro()')}>
      <label>Foto de perfil (opcional)</label>
      <div class="lg-foto"><span id="cdFotoPrev" class="av grande">👤</span>
        <div class="ft-botoes"><label class="lg-btn cinza lg-arq">🖼 Galeria<input id="cdFoto" type="file" accept="image/*" onchange="LG.fotoEscolhida(this,'cdFotoPrev')"></label><label class="lg-btn cinza lg-arq">📸 Tirar foto<input id="cdFotoCam" type="file" accept="image/*" capture="user" onchange="LG.fotoEscolhida(this,'cdFotoPrev')"></label></div></div>
      <button class="lg-btn" onclick="LG.cadastro()">Confirmar</button>
      <div class="lg-links"><a onclick="LG.ver('entrar')">← Voltar ao login</a></div>
      <div id="lgMsg" class="lg-msg"></div>`,
    criada: () => `
      <h2>✅ Conta criada!</h2>
      <p class="lg-nota">Agora faça o login com o seu usuário e senha. No primeiro acesso, o administrador precisa liberar a sua entrada.</p>
      <button class="lg-btn" onclick="LG.ver('entrar',{user:'${esc(d && d.user || '')}'})">Ir para o login</button>`,
    recuperar: () => `
      <h2>Recuperar a senha</h2>
      <p class="lg-nota">Digite o seu usuário e o e-mail cadastrado para criar uma senha nova.</p>
      <label for="rcUser">Nome de usuário</label>
      <input id="rcUser" autocapitalize="off" spellcheck="false">
      <label for="rcEmail">E-mail</label>
      <input id="rcEmail" type="email" autocapitalize="off" ${enter('LG.recuperar()')}>
      <button class="lg-btn" onclick="LG.recuperar()">Confirmar</button>
      <div class="lg-links"><a onclick="LG.ver('entrar')">← Voltar ao login</a></div>
      <div id="lgMsg" class="lg-msg"></div>`,
    recCodigo: () => `
      <h2>Nova senha</h2>
      <p class="lg-nota">Dados conferidos! Digite a senha nova e confirme.</p>
      <label for="rcS1">Senha nova</label>
      <input id="rcS1" type="password" autocomplete="new-password" placeholder="mínimo 6 caracteres">
      <label for="rcS2">Confirmar a senha nova</label>
      <input id="rcS2" type="password" autocomplete="new-password" ${enter('LG.redefinir()')}>
      <button class="lg-btn" onclick="LG.redefinir()">Confirmar</button>
      <div class="lg-links"><a onclick="LG.ver('recuperar')">← Voltar</a></div>
      <div id="lgMsg" class="lg-msg"></div>`,
    aguardando: () => `
      <h2>⏳ Aguardando liberação</h2>
      <p class="lg-nota">Olá, <b>${esc(d.nome)}</b>! Pedimos ao administrador para liberar a sua entrada. Mantenha esta tela aberta: ela entra sozinha quando ele aceitar.</p>
      <div class="lg-espera"></div>
      <button class="lg-btn cinza" onclick="LG.ver('entrar')">Voltar</button>`,
    recusado: () => `
      <h2>Acesso não liberado</h2>
      <p class="lg-nota">O administrador não liberou o seu acesso. Fale com ele se achar que foi um engano.</p>
      <button class="lg-btn cinza" onclick="LG.ver('entrar')">Voltar</button>`
  };
  c.innerHTML = V[nome]();
  if (nome === 'entrar' && d && d.user) { $('lgUser').value = d.user; setTimeout(() => $('lgSenha') && $('lgSenha').focus(), 50); }
  else setTimeout(() => { const i = c.querySelector('input'); if (i) i.focus(); }, 50);
  if (nome === 'entrar' && d && d.nota) msg(d.nota, 'ok');
}

/* ─────────── entrar ─────────── */
function liberar(s) {
  window.SESSAO = s;
  if (unsubEspera) { try { unsubEspera(); } catch (e) {} unsubEspera = null; }
  const t = $('loginTela'); if (t) t.remove();
  document.body.classList.remove('bloqueado');
  if (!s.foto) s.foto = lsGet('lg_foto_' + fotoChave(s), '');
  const chip = $('chipUser'); if (chip) { chip.style.display = ''; $('chipUserNome').textContent = nomeSessao(s) + (s.tipo === 'admin' ? ' (admin)' : s.tipo === 'senior' ? ' (sênior)' : ''); }
  pintarAvatar($('chipFoto'), s.foto, nomeSessao(s));
  if (s.tipo === 'admin' || s.tipo === 'senior') ouvirPedidos();
  if (s.tipo === 'admin' && s.id) vigiarAdmin(s.id);
  if (linkPendente && window.abrirLink) { const l = linkPendente; linkPendente = null; setTimeout(() => window.abrirLink(l), 150); }
  if (window.toast) toast('👋 Bem-vindo, ' + nomeSessao(s) + '!');
}

const ADM = id => 'adm~' + id;      // registro do administrador (fica junto das contas, mas com outro tipo)
async function entrarAdmin() {
  if (checarBloqueio()) return;
  const nome = $('lgUserA').value.trim(), id = normUser(nome), v = $('lgSenhaA').value;
  if (!nome || !v) return msg('Digite o seu nome de usuário e a senha de administrador.');
  if (!userValido(id)) return msg('Usuário: de 3 a 24 caracteres, só letras, números, ponto, traço e sublinhado (sem espaço).');
  ocupado(true, 'Conferindo…');
  try {
    if ((await sha256(v)) !== hashAtual()) { registrarFalha(); msg('Senha de administrador incorreta.'); $('lgSenhaA').value = ''; return; }
    let foto = '';
    try {
      if (await fbPronto()) {
        const r = await lerUsuario(ADM(id));
        if (r && r.status === 'removido') { msg('Este administrador foi removido pelo sênior.'); return; }
        foto = (r && r.foto) || '';
        await gravarUsuario(ADM(id), { usuario: nome, status: 'admin', ultimoAcesso: Date.now(), ...(r && r.criado ? {} : { criado: Date.now() }) });
      }
    } catch (e) { /* sem internet: entra mesmo assim, o registro é feito na próxima vez */ }
    zerarFalhas(); liberar({ tipo: 'admin', usuario: nome, id, foto });
  } finally { ocupado(false); }
}

async function entrarSenior() {
  if (checarBloqueio()) return;
  const id = normUser($('lgUserS').value), senha = $('lgSenhaS').value;
  if (!id || !senha) return msg('Preencha o usuário e a senha.');
  ocupado(true, 'Conferindo…');
  try {
    const h = await derivar(senha, SENIOR_SALT);
    if (id === SENIOR_ID && h === SENIOR_HASH) { zerarFalhas(); liberar({ tipo: 'senior' }); }
    else { registrarFalha(); msg('Usuário ou senha do sênior incorretos.'); $('lgSenhaS').value = ''; }
  } finally { ocupado(false); }
}

/* ─────────── foto de perfil ─────────── */
const fotoChave = s => s.tipo === 'usuario' ? s.id : (s.tipo === 'admin' && s.id ? 'adm_' + s.id : s.tipo);
const nomeSessao = s => s.tipo === 'senior' ? SENIOR_NOME : (s.usuario || 'Administrador');
function pintarAvatar(el, foto, nome) {
  if (!el) return;
  if (foto) { el.textContent = ''; el.style.backgroundImage = 'url(' + foto + ')'; el.classList.add('com-foto'); }
  else { el.style.backgroundImage = ''; el.classList.remove('com-foto'); el.textContent = (String(nome || '?').trim()[0] || '?').toUpperCase(); }
}
// reduz a foto para um quadrado de 160 px (fica com poucos KB e cabe no banco de dados)
function reduzirFoto(file) {
  return new Promise((ok, erro) => {
    if (!file || !/^image\//.test(file.type)) return erro(new Error('tipo'));
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      try {
        const T = 160, c = document.createElement('canvas'); c.width = c.height = T;
        const lado = Math.min(im.naturalWidth, im.naturalHeight);
        c.getContext('2d').drawImage(im, (im.naturalWidth - lado) / 2, (im.naturalHeight - lado) / 2, lado, lado, 0, 0, T, T);
        URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.8));
      } catch (e) { erro(e); }
    };
    im.onerror = () => { URL.revokeObjectURL(url); erro(new Error('img')); };
    im.src = url;
  });
}
let fotoCad = '', fotoNova = null;      // foto escolhida no cadastro / no editor de foto
async function fotoEscolhida(inp, prevId) {
  const f = inp.files && inp.files[0]; if (!f) return;
  try {
    const d = await reduzirFoto(f);
    if (prevId === 'cdFotoPrev') fotoCad = d; else fotoNova = d;
    pintarAvatar($(prevId), d, '');
  } catch (e) { if (window.toast) toast('Não foi possível usar essa imagem.'); }
}
const FT_BOX = 220;
let ft = null;     // editor: { im, nw, nh, cover, z, ox, oy }
function ftAplicar() {
  if (!ft) return;
  const sc = ft.cover * ft.z, w = ft.nw * sc, h = ft.nh * sc;
  ft.ox = Math.min(0, Math.max(FT_BOX - w, ft.ox)); ft.oy = Math.min(0, Math.max(FT_BOX - h, ft.oy));
  const im = $('ftImg'); if (!im) return;
  im.style.width = w + 'px'; im.style.height = h + 'px'; im.style.left = ft.ox + 'px'; im.style.top = ft.oy + 'px';
}
function ftCarregar(url, revogar) {
  const im = new Image();
  im.onload = () => {
    ft = { im, nw: im.naturalWidth, nh: im.naturalHeight, z: 1, ox: 0, oy: 0 };
    ft.cover = FT_BOX / Math.min(ft.nw, ft.nh);
    ft.ox = (FT_BOX - ft.nw * ft.cover) / 2; ft.oy = (FT_BOX - ft.nh * ft.cover) / 2;
    const el = $('ftImg'); if (!el) return;
    el.src = url; el.style.display = ''; const z = $('ftZoom'); if (z) { z.value = 1; z.disabled = false; }
    const v = $('ftVazio'); if (v) v.style.display = 'none';
    ftAplicar(); fotoNova = '';        // '' = há alteração para salvar
    if (revogar) setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  im.onerror = () => { if (window.toast) toast('Não foi possível usar essa imagem.'); };
  im.src = url;
}
function ftZoom(v) {
  if (!ft) return;
  const antes = ft.cover * ft.z, cx = (FT_BOX / 2 - ft.ox) / antes, cy = (FT_BOX / 2 - ft.oy) / antes;
  ft.z = Math.min(4, Math.max(1, +v || 1));
  const sc = ft.cover * ft.z; ft.ox = FT_BOX / 2 - cx * sc; ft.oy = FT_BOX / 2 - cy * sc;
  ftAplicar(); fotoNova = '';
}
function ftArrastar() {
  const box = $('ftBox'); if (!box) return;
  let d = null;
  box.addEventListener('pointerdown', e => { if (!ft) return; d = { x: e.clientX, y: e.clientY, ox: ft.ox, oy: ft.oy }; try { box.setPointerCapture(e.pointerId); } catch (x) {} });
  box.addEventListener('pointermove', e => { if (!d || !ft) return; ft.ox = d.ox + e.clientX - d.x; ft.oy = d.oy + e.clientY - d.y; ftAplicar(); fotoNova = ''; });
  const fim = () => { d = null; };
  box.addEventListener('pointerup', fim); box.addEventListener('pointercancel', fim);
  box.addEventListener('wheel', e => { if (!ft) return; e.preventDefault(); const z = $('ftZoom'); const n = Math.min(4, Math.max(1, ft.z * Math.exp(-e.deltaY * 0.002))); z.value = n; ftZoom(n); }, { passive: false });
}
function ftGerar() {   // recorta o que está dentro do círculo e reduz para 160 px
  const sc = ft.cover * ft.z, c = document.createElement('canvas'); c.width = c.height = 160;
  c.getContext('2d').drawImage(ft.im, -ft.ox / sc, -ft.oy / sc, FT_BOX / sc, FT_BOX / sc, 0, 0, 160, 160);
  return c.toDataURL('image/jpeg', 0.82);
}
let ftStream = null;
function ftParar() {
  if (ftStream) { try { ftStream.getTracks().forEach(t => t.stop()); } catch (e) {} ftStream = null; }
  const v = $('ftVideo'); if (v) v.remove();
  const bt = $('ftCamBt'); if (bt) { bt.textContent = '📸 Tirar foto agora'; bt.setAttribute('onclick', 'LG.ftCamera()'); }
}
async function ftCamera() {
  // celular: abre o app da câmera; computador: usa a webcam
  if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) { const i = $('ftCam'); if (i) i.click(); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { if (window.toast) toast('Este aparelho não deixa usar a câmera aqui. Escolha da galeria.'); return; }
  try {
    ftStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
    const v = document.createElement('video'); v.id = 'ftVideo'; v.autoplay = true; v.muted = true; v.setAttribute('playsinline', '');
    v.srcObject = ftStream; $('ftBox').appendChild(v);
    const bt = $('ftCamBt'); bt.textContent = '📸 Capturar'; bt.setAttribute('onclick', 'LG.ftCapturar()');
  } catch (e) { ftParar(); if (window.toast) toast('Não foi possível abrir a câmera. Permita o acesso ou escolha da galeria.'); }
}
function ftCapturar() {
  const v = $('ftVideo'); if (!v || !v.videoWidth) return;
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
  const x = c.getContext('2d'); x.translate(c.width, 0); x.scale(-1, 1); x.drawImage(v, 0, 0);   // espelhado, como na tela
  c.toBlob(bl => { ftParar(); if (bl) ftCarregar(URL.createObjectURL(bl), true); }, 'image/jpeg', 0.92);
}
function fotoCarregar(inp) {
  const f = inp.files && inp.files[0]; if (!f) return;
  if (!/^image\//.test(f.type)) { if (window.toast) toast('Escolha uma imagem.'); return; }
  ftCarregar(URL.createObjectURL(f), true);
}
function abrirFoto() {
  const s = window.SESSAO; if (!s) return;
  ftParar(); fotoNova = null; ft = null;
  abrirModal('📷 Foto de perfil', `
    <div id="ftBox" class="ft-box"><img id="ftImg" alt="" style="display:none"><span id="ftVazio" class="ft-vazio">${esc((nomeSessao(s)[0] || '?').toUpperCase())}</span></div>
    <p class="lg-nota" style="text-align:center;margin:8px 0 2px">Arraste a foto para posicionar e use a barra para aproximar.</p>
    <input id="ftZoom" type="range" min="1" max="4" step="0.01" value="1" disabled oninput="LG.ftZoom(this.value)" style="width:100%">
    <div class="ft-botoes"><label class="lg-btn cinza lg-arq">🖼 Escolher da galeria<input type="file" accept="image/*" onchange="LG.fotoCarregar(this)"></label><button id="ftCamBt" type="button" class="lg-btn cinza" onclick="LG.ftCamera()">📸 Tirar foto agora</button></div>
    <input id="ftCam" type="file" accept="image/*" capture="user" hidden onchange="LG.fotoCarregar(this)">
    <p style="color:#777;font-size:12px;text-align:center;margin-top:8px">${s.tipo === 'usuario' ? 'A foto fica salva na sua conta.' : (s.tipo === 'admin' && s.id ? 'A foto fica salva no seu registro de administrador.' : 'A foto fica salva só neste aparelho.')}</p>
    <div class="btn-row"><button class="btn btn-gray" onclick="LG.fotoRemover()">Remover</button><button class="btn btn-blue" onclick="LG.fotoSalvar()">Salvar</button></div>`);
  ftArrastar();
  if (s.foto) ftCarregar(s.foto, false);     // abre a foto atual para reajustar
}
async function fotoSalvar() {
  const s = window.SESSAO; if (!s) return;
  ftParar();
  if (fotoNova === null || !ft) { fecharModal(); return; }
  await gravarFoto(s, ftGerar());
}
async function fotoRemover() { ftParar(); const s = window.SESSAO; if (s) await gravarFoto(s, ''); }
async function gravarFoto(s, d) {
  try {
    if (s.tipo === 'usuario') await gravarUsuario(s.id, { foto: d });
    else if (s.tipo === 'admin' && s.id) { try { await gravarUsuario(ADM(s.id), { foto: d }); } catch (e) {} }
    lsSet('lg_foto_' + fotoChave(s), d);
    s.foto = d; pintarAvatar($('chipFoto'), d, nomeSessao(s));
    fecharModal(); if (window.toast) toast(d ? '✅ Foto salva.' : 'Foto removida.');
  } catch (e) { if (window.toast) toast('Não foi possível salvar a foto. Confira a internet.'); }
}

/* ─────────── olho para mostrar a senha ─────────── */
function olhos() {
  document.querySelectorAll('input[type=password]:not([data-olho])').forEach(inp => {
    inp.setAttribute('data-olho', '1');
    const w = document.createElement('span'); w.className = 'lg-olho';
    inp.parentNode.insertBefore(w, inp); w.appendChild(inp);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'lg-olho-bt';
    b.setAttribute('aria-label', 'Mostrar senha'); b.title = 'Mostrar senha'; b.textContent = '👁';
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => {
      const ver = inp.type === 'password'; inp.type = ver ? 'text' : 'password';
      b.textContent = ver ? '🙈' : '👁'; b.title = ver ? 'Ocultar senha' : 'Mostrar senha'; inp.focus();
    });
    w.appendChild(b);
  });
}
try { new MutationObserver(() => { olhos(); if (ftStream && !$('ftBox')) ftParar(); }).observe(document.body, { childList: true, subtree: true }); } catch (e) {}

function cacheLocal() { try { return JSON.parse(lsGet('lg_cache', '{}')); } catch (e) { return {}; } }
function guardarLocal(id, u) { const c = cacheLocal(); c[id] = { usuario: u.usuario, salt: u.salt, hash: u.hash }; lsSet('lg_cache', JSON.stringify(c)); }

async function entrar() {
  if (checarBloqueio()) return;
  const id = normUser($('lgUser').value), senha = $('lgSenha').value;
  if (!id || !senha) return msg('Preencha o usuário e a senha.');
  ocupado(true, 'Entrando…');
  try {
    let u = null, offline = false;
    try { if (!(await fbPronto())) throw new Error('sem-firebase'); u = await lerUsuario(id); } catch (e) { offline = true; }
    if (offline) {
      // sem internet: só entra quem já foi liberado neste aparelho
      const c = cacheLocal()[id];
      if (c && (await derivar(senha, c.salt)) === c.hash) { zerarFalhas(); return liberar({ tipo: 'usuario', usuario: c.usuario, id, foto: lsGet('lg_foto_' + id, '') }); }
      return msg('Sem conexão com o servidor. Na primeira vez é preciso estar com internet.');
    }
    const h = await derivar(senha, u ? u.salt : novoSalt());   // sempre calcula, para não revelar se o usuário existe
    if (!u || h !== u.hash) { registrarFalha(); return msg('Usuário ou senha incorretos.'); }
    zerarFalhas();
    if (u.status === 'aprovado') { guardarLocal(id, u); if (u.foto) lsSet('lg_foto_' + id, u.foto); return liberar({ tipo: 'usuario', usuario: u.usuario, id, foto: u.foto || '' }); }
    if (u.status === 'recusado') return ver('recusado');
    if (u.status !== 'aguardando') {
      await gravarUsuario(id, { status: 'aguardando', pedidoEm: Date.now() });
      avisarAdmin(u.usuario);
    }
    esperar(id, u);
  } catch (e) {
    msg('Não foi possível entrar agora. Confira a internet e tente de novo.');
  } finally { ocupado(false); }
}

function esperar(id, u) {
  ver('aguardando', { nome: u.usuario });
  const m = window._fbModules;
  unsubEspera = m.onSnapshot(refUser(id), snap => {
    const x = snap.exists() ? snap.data() : null; if (!x) return;
    if (x.status === 'aprovado') { guardarLocal(id, x); if (x.foto) lsSet('lg_foto_' + id, x.foto); liberar({ tipo: 'usuario', usuario: x.usuario, id, foto: x.foto || '' }); }
    else if (x.status === 'recusado') ver('recusado');
  });
}

async function avisarAdmin(nome) {
  if (!window.ADMIN_EMAIL || !emailConfigurado()) return;
  try { await enviarEmail(window.ADMIN_EMAIL, 'Pedido de acesso ao app', `${nome} quer entrar no app FiscMap.\n\nAbra o app e toque no ícone de confirmações (✅) para aceitar ou recusar.`); } catch (e) {}
}

/* ─────────── cadastro ─────────── */
function validarSenhas(s1, s2) {
  if (s1.length < 6) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (s1 !== s2) return 'A confirmação da senha não é igual à senha.';
  return '';
}

async function cadastro() {
  const nome = $('cdUser').value.trim(), id = normUser(nome), email = normEmail($('cdEmail').value);
  const s1 = $('cdS1').value, s2 = $('cdS2').value;
  if (!nome || !email || !s1 || !s2) return msg('Preencha todos os campos.');
  if (!userValido(id)) return msg('Usuário: de 3 a 24 caracteres, só letras, números, ponto, traço e sublinhado (sem espaço).');
  if (!emailValido(email)) return msg('Digite um e-mail válido.');
  const e = validarSenhas(s1, s2); if (e) return msg(e);
  ocupado(true, 'Criando a conta…');
  try {
    if (!(await fbPronto())) return msg('Sem conexão com o servidor.');
    if (await lerUsuario(id)) return msg('Esse nome de usuário já existe. Escolha outro.');
    if (await emailJaUsado(email)) return msg('Esse e-mail já tem uma conta. Use "Esqueci a senha" se precisar.');
    const salt = novoSalt(), hash = await derivar(s1, salt);
    await gravarUsuario(id, { usuario: nome, email, salt, hash, status: 'novo', criado: Date.now(), foto: fotoCad || '' });
    fotoCad = '';
    ver('criada', { user: id });
  } catch (er) {
    msg('Não foi possível criar a conta agora. Tente de novo.');
  } finally { ocupado(false); }
}

/* ─────────── recuperar a senha ─────────── */
async function recuperar() {
  const id = normUser($('rcUser').value), email = normEmail($('rcEmail').value);
  if (!id || !email) return msg('Preencha o usuário e o e-mail.');
  if (!emailValido(email)) return msg('Digite um e-mail válido.');
  ocupado(true, 'Conferindo…');
  try {
    if (!(await fbPronto())) return msg('Sem conexão com o servidor.');
    const u = await lerUsuario(id);
    if (!u || normEmail(u.email) !== email) return msg('Usuário e e-mail não conferem.');
    pend = { tipo: 'rec', id };
    ver('recCodigo');
  } catch (e) { msg('Não foi possível conferir agora. Tente de novo.'); }
  finally { ocupado(false); }
}

async function redefinir() {
  if (!pend || pend.tipo !== 'rec') return ver('recuperar');
  const s1 = $('rcS1').value, s2 = $('rcS2').value;
  if (!s1 || !s2) return msg('Preencha todos os campos.');
  const e = validarSenhas(s1, s2); if (e) return msg(e);
  ocupado(true, 'Salvando a senha nova…');
  try {
    const salt = novoSalt(), hash = await derivar(s1, salt);
    await gravarUsuario(pend.id, { salt, hash });     // mantém o status (aprovado etc.)
    const c = cacheLocal(); delete c[pend.id]; lsSet('lg_cache', JSON.stringify(c));
    pend = null;
    ver('entrar', { nota: '✅ Senha alterada! Entre com a senha nova.' });
  } catch (er) { msg('Não foi possível salvar agora. Tente de novo.'); }
  finally { ocupado(false); }
}

/* ─────────── administrador: aba de confirmações ─────────── */
let unsubAdm = null;
function vigiarAdmin(id) {      // se o sênior remover este administrador, ele sai do app na hora
  try {
    const m = window._fbModules; if (!m || !m.onSnapshot) return;
    unsubAdm = m.onSnapshot(refUser(ADM(id)), snap => {
      const d = snap.exists() ? snap.data() : null;
      if (d && d.status === 'removido') { alert('Seu acesso de administrador foi removido pelo sênior.'); location.reload(); }
    }, () => {});
  } catch (e) {}
}
function ouvirPedidos() {
  try {
    const m = window._fbModules; if (!m || !m.where) return;
    let antes = -1;
    unsubPedidos = m.onSnapshot(m.query(m.collection(window._db, COL), m.where('status', '==', 'aguardando')), snap => {
      const n = snap.docs ? snap.docs.length : 0;
      const b = $('cfBadge'); if (b) { b.textContent = n; b.style.display = n ? '' : 'none'; }
      if (antes >= 0 && n > antes && window.toast) toast('🔔 Novo pedido de acesso! Toque em ✅ Confirmações.');
      antes = n;
    }, () => {});
  } catch (e) {}
}

function abrirConfirmacoes() {
  if (window.SESSAO && (window.SESSAO.tipo === 'admin' || window.SESSAO.tipo === 'senior')) return listaConfirmacoes();
  abrirModal('🔒 Confirmações de acesso', `
    <p style="color:#555;margin-bottom:12px">Digite a senha do administrador para continuar:</p>
    <input type="password" id="cfSenha" placeholder="Senha de administrador" onkeydown="if(event.key==='Enter')LG.confirmarAdminCf()"/>
    <div id="cfErro" class="erro-msg"></div>
    <div class="btn-row"><button class="btn btn-gray" onclick="fecharModal()">Cancelar</button><button class="btn btn-blue" onclick="LG.confirmarAdminCf()">Entrar</button></div>`);
  setTimeout(() => { const i = $('cfSenha'); if (i) i.focus(); }, 100);
}
let _cfTent = 0;
async function confirmarAdminCf() {
  const v = $('cfSenha').value;
  if ((await sha256(v)) === hashAtual()) { _cfTent = 0; return listaConfirmacoes(); }
  _cfTent++;
  if (_cfTent >= 3) { _cfTent = 0; fecharModal(); if (window.toast) toast('❌ Máximo de tentativas atingido.'); return; }
  $('cfErro').textContent = `Senha incorreta. ${3 - _cfTent} tentativa(s) restante(s).`;
  $('cfSenha').value = '';
}

const quando = t => { try { return new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };
async function listaConfirmacoes() {
  abrirModal('✅ Confirmações de acesso', '<p style="color:#777">Carregando…</p>');
  let docs = [];
  try {
    const m = window._fbModules;
    const s = await m.getDocs(m.collection(window._db, COL));
    docs = s.docs.map(d => ({ id: d.id || (d.ref && d.ref.id), ...d.data() }));
  } catch (e) { abrirModal('✅ Confirmações de acesso', '<p class="erro-msg">Não foi possível carregar. Confira a internet.</p>'); return; }
  const por = st => docs.filter(u => u.status === st).sort((a, b) => (b.pedidoEm || b.criado || 0) - (a.pedidoEm || a.criado || 0));
  const item = (u, bt) => `<div class="cf-item"><span class="av ${u.foto ? 'com-foto' : ''}" style="${u.foto ? "background-image:url('" + esc(u.foto) + "')" : ''}">${u.foto ? '' : esc((u.usuario || '?')[0].toUpperCase())}</span><div class="cf-nome"><b>${esc(u.usuario)}</b><small>${esc(u.email || '')}${u.pedidoEm ? ' · pediu em ' + quando(u.pedidoEm) : ''}</small></div><div class="cf-btns">${bt}</div></div>`;
  const aceitar = u => `<button class="cf-ok" onclick="LG.decidir('${esc(u.id)}','aprovado')">✅ Aceitar</button>`;
  const recusar = u => `<button class="cf-no" onclick="LG.decidir('${esc(u.id)}','recusado')">❌ Recusar</button>`;
  const aguard = por('aguardando'), apr = por('aprovado'), rec = por('recusado'), novos = por('novo');
  const sr = !!(window.SESSAO && window.SESSAO.tipo === 'senior');
  const adms = docs.filter(u => String(u.id).indexOf('adm~') === 0 && u.status === 'admin').sort((a, b) => (b.ultimoAcesso || 0) - (a.ultimoAcesso || 0));
  const admsRem = docs.filter(u => String(u.id).indexOf('adm~') === 0 && u.status === 'removido');
  const quando = t => t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
  const admItem = (u, bt) => `<div class="cf-item"><span class="av ${u.foto ? 'com-foto' : ''}" style="${u.foto ? "background-image:url('" + esc(u.foto) + "')" : ''}">${u.foto ? '' : esc((u.usuario || '?')[0].toUpperCase())}</span><div class="cf-nome"><b>${esc(u.usuario)}</b><small>último acesso: ${quando(u.ultimoAcesso)}</small></div><div class="cf-btns">${bt}</div></div>`;
  const sec = (t, h) => `<div class="cf-sec">${t}</div>${h}`;
  let h = sec(`⏳ Querem entrar (${aguard.length})`, aguard.length ? aguard.map(u => item(u, aceitar(u) + recusar(u))).join('') : '<div class="cf-vazio">Nenhum pedido no momento.</div>');
  if (apr.length) h += sec(`👥 Com acesso (${apr.length})`, apr.map(u => item(u, `<button class="cf-no" onclick="LG.decidir('${esc(u.id)}','recusado')">Remover acesso</button>`)).join(''));
  if (rec.length) h += sec(`🚫 Recusados (${rec.length})`, rec.map(u => item(u, aceitar(u) + `<button class="cf-no" onclick="LG.excluir('${esc(u.id)}')">🗑 Excluir</button>`)).join(''));
  const euAdm = window.SESSAO && window.SESSAO.tipo === 'admin' ? ADM(window.SESSAO.id) : '';
  h += sec(`🛡 Administradores (${adms.length})`, adms.length ? adms.map(u => admItem(u, sr ? `<button class="cf-no" onclick="LG.admRemover('${esc(u.id)}')">Remover</button>` : (u.id === euAdm ? '<small style="color:#999">você</small>' : '<small style="color:#999">só o sênior remove</small>'))).join('') : '<div class="cf-vazio">Nenhum administrador registrado ainda.</div>');
  if (sr && admsRem.length) h += sec(`🚫 Administradores removidos (${admsRem.length})`, admsRem.map(u => admItem(u, `<button class="cf-ok" onclick="LG.admRestaurar('${esc(u.id)}')">Restaurar</button><button class="cf-no" onclick="LG.admExcluir('${esc(u.id)}')">🗑</button>`)).join(''));
  if (sr) h += '<button class="btn btn-gray" style="width:100%;margin-top:10px" onclick="abrirAlterarSenha()">🔑 Trocar a senha de administrador</button><p class="lg-nota" style="margin-top:6px">Quem foi removido só fica de fora com o mesmo nome. Para impedir que ele entre com outro nome, troque a senha de administrador.</p>';
  if (novos.length) h += `<div class="cf-vazio" style="margin-top:12px">${novos.length} conta(s) criada(s) que ainda não tentaram entrar.</div>`;
  abrirModal('✅ Confirmações de acesso', h);
}
async function admRemover(id) {
  if (!window.SESSAO || window.SESSAO.tipo !== 'senior' || String(id).indexOf('adm~') !== 0) return;
  if (!confirm('Remover este administrador? Ele sai do app na hora e não entra mais com esse nome.')) return;
  try { await gravarUsuario(id, { status: 'removido', removidoEm: Date.now() }); if (window.toast) toast('Administrador removido. Se quiser, troque a senha de administrador.'); }
  catch (e) { if (window.toast) toast('Não foi possível remover. Confira a internet.'); }
  listaConfirmacoes();
}
async function admRestaurar(id) {
  if (!window.SESSAO || window.SESSAO.tipo !== 'senior' || String(id).indexOf('adm~') !== 0) return;
  try { await gravarUsuario(id, { status: 'admin' }); if (window.toast) toast('✅ Administrador restaurado.'); } catch (e) { if (window.toast) toast('Não foi possível restaurar.'); }
  listaConfirmacoes();
}
async function admExcluir(id) {
  if (!window.SESSAO || window.SESSAO.tipo !== 'senior' || String(id).indexOf('adm~') !== 0) return;
  if (!confirm('Excluir o registro deste administrador de vez? Ele poderá entrar de novo com esse nome.')) return;
  try { await window._fbModules.deleteDoc(refUser(id)); } catch (e) { if (window.toast) toast('Não foi possível excluir.'); }
  listaConfirmacoes();
}
async function excluir(id) {
  if (id === SENIOR_ID) return;
  if (!window.SESSAO || (window.SESSAO.tipo !== 'senior' && window.SESSAO.tipo !== 'admin')) return;
  if (!confirm('Excluir esta conta de vez? A pessoa terá de criar a conta de novo.')) return;
  try { await window._fbModules.deleteDoc(refUser(id)); if (window.toast) toast('🗑 Conta excluída.'); }
  catch (e) { if (window.toast) toast('Não foi possível excluir. Tente de novo.'); }
  listaConfirmacoes();
}
async function decidir(id, status) {
  if (id === SENIOR_ID) return;
  try {
    await gravarUsuario(id, { status, decididoEm: Date.now() });
    if (window.toast) toast(status === 'aprovado' ? '✅ Acesso liberado.' : '❌ Acesso negado.');
  } catch (e) { if (window.toast) toast('Não foi possível salvar. Tente de novo.'); }
  listaConfirmacoes();
}

/* ─────────── sair e início ─────────── */
function sair() { if (confirm('Sair do app?')) location.reload(); }

window.LG = {
  ver, entrar, entrarAdmin, entrarSenior, admRemover, admRestaurar, admExcluir, cadastro, recuperar, redefinir, excluir,
  foto: abrirFoto, fotoEscolhida, fotoCarregar, ftZoom, ftCamera, ftCapturar, fotoSalvar, fotoRemover,
  abrirConfirmacoes, confirmarAdminCf, decidir, sair,
  aba(q) {
    $('lgAbaU').classList.toggle('ativo', q === 'u'); $('lgAbaA').classList.toggle('ativo', q === 'a'); $('lgAbaS').classList.toggle('ativo', q === 's');
    $('lgFormU').hidden = q !== 'u'; $('lgFormA').hidden = q !== 'a'; $('lgFormS').hidden = q !== 's';
    msg(''); const i = $(q === 'u' ? 'lgUser' : q === 'a' ? 'lgSenhaA' : 'lgUserS'); if (i) i.focus();
  }
};

// link compartilhado (?prc=44433 ou ?quadra=44433-21-27): guarda para abrir depois do login
try {
  const q = new URLSearchParams(location.search);
  const prc = q.get('prc'), quadra = q.get('quadra');
  if (quadra && /^\d{5}-\d{2}-\d{2}$/.test(quadra)) linkPendente = { quadra };
  else if (prc && /^\d{5}$/.test(prc)) linkPendente = { prc };
  if (linkPendente) history.replaceState(null, '', location.pathname);
} catch (e) {}

montar();
ver('entrar');
})();
