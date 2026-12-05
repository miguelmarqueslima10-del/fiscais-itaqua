// ═══════════════════════════════════════════════════════════════
//  Prepara os arquivos de PRC e Planta Quadra para o aplicativo.
//
//  Uso (no PowerShell, dentro da pasta "ferramentas"):
//     npm install
//     node preparar.mjs "C:\caminho\PRC" "C:\caminho\Planta Quadra NOVA" "C:\fiscais_publicar"
//
//  O que faz:
//   • TIF / JPG / PNG  → converte para WebP (leve, abre em qualquer celular)
//   • PDF              → copia (é o que você gera a partir dos DWG)
//   • DWG / DXF        → NÃO abre no celular: a quadra fica marcada como "em conversão"
//   • Gera  <saida>/data/index.json  com os tamanhos REAIS (a tela de download usa isso)
//   • Gera  <saida>/pendentes.txt    com as quadras que só existem em DWG
//   • Pode rodar de novo: o que já foi convertido é reaproveitado.
// ═══════════════════════════════════════════════════════════════
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const [, , pastaPrc, pastaPq, saida] = process.argv;
if (!pastaPrc || !pastaPq || !saida) {
  console.log('Uso: node preparar.mjs "<pasta PRC>" "<pasta Planta Quadra>" "<pasta de saida>"');
  process.exit(1);
}
const LARGURA_PRC = +(process.env.LARGURA_PRC || 3600);   // pixels (mapa da PRC)
const LARGURA_PQ  = +(process.env.LARGURA_PQ  || 2800);   // pixels (planta da quadra)
const QUALIDADE   = +(process.env.QUALIDADE   || 78);     // 1–100

const IMG = new Set(['.tif', '.tiff', '.jpg', '.jpeg', '.png']);
const CAD = new Set(['.dwg', '.dxf']);

function* varrer(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* varrer(p); else yield p;
  }
}
const mk = d => fs.mkdirSync(d, { recursive: true });
mk(path.join(saida, 'arquivos', 'prc')); mk(path.join(saida, 'arquivos', 'pq')); mk(path.join(saida, 'data'));

async function converter(origem, destino, largura) {
  if (fs.existsSync(destino) && fs.statSync(destino).size > 0) return fs.statSync(destino).size;
  await sharp(origem, { limitInputPixels: false, failOn: 'none' })
    .rotate()
    .resize({ width: largura, withoutEnlargement: true })
    .webp({ quality: QUALIDADE })
    .toFile(destino);
  return fs.statSync(destino).size;
}
async function fila(tarefas, n = 4) {
  let i = 0, feito = 0;
  const total = tarefas.length;
  async function w() {
    while (i < total) {
      const t = tarefas[i++];
      try { await t(); } catch (e) { console.log('  ⚠️  falhou:', e.message); }
      if (++feito % 25 === 0 || feito === total) process.stdout.write(`\r  ${feito}/${total}   `);
    }
  }
  await Promise.all(Array.from({ length: n }, w));
  process.stdout.write('\n');
}

const avisos = [];
const index = { gerado: new Date().toISOString(), prcs: {}, quadras: {} };

// ── PRCs ──
console.log('📘 PRCs…');
const tarefasPrc = [];
for (const f of varrer(pastaPrc)) {
  const ext = path.extname(f).toLowerCase(), nome = path.basename(f, path.extname(f));
  const m = nome.match(/^(\d{5})$/);
  if (!m) { if (IMG.has(ext) || ext === '.pdf') avisos.push(`PRC ignorada (nome fora do padrão): ${f}`); continue; }
  const cod = m[1];
  if (ext === '.pdf') {
    const rel = `arquivos/prc/${cod}.pdf`;
    tarefasPrc.push(async () => { fs.copyFileSync(f, path.join(saida, rel)); index.prcs[cod] = { f: rel, s: fs.statSync(path.join(saida, rel)).size }; });
  } else if (IMG.has(ext)) {
    const rel = `arquivos/prc/${cod}.webp`;
    tarefasPrc.push(async () => { index.prcs[cod] = { f: rel, s: await converter(f, path.join(saida, rel), LARGURA_PRC) }; });
  }
}
await fila(tarefasPrc);

// ── Plantas de quadra ──
console.log('📐 Plantas de quadra… (isso pode demorar)');
const grupos = new Map();   // id -> { pdf:[], img:[], cad:[] }
for (const f of varrer(pastaPq)) {
  const ext = path.extname(f).toLowerCase(), nome = path.basename(f);
  const m = nome.match(/^(\d{5})-(\d{2})-(\d{2})/);
  if (!m) { if (IMG.has(ext) || CAD.has(ext) || ext === '.pdf') avisos.push(`Planta ignorada (nome fora do padrão): ${nome}`); continue; }
  const id = `${m[1]}-${m[2]}-${m[3]}`;
  const g = grupos.get(id) || { pdf: [], img: [], cad: [], m };
  if (ext === '.pdf') g.pdf.push(f); else if (IMG.has(ext)) g.img.push(f); else if (CAD.has(ext)) g.cad.push(f); else continue;
  grupos.set(id, g);
}
const pendentes = [], tarefasPq = [];
for (const [id, g] of [...grupos].sort((a, b) => a[0] < b[0] ? -1 : 1)) {
  const [, p, a, n] = [0, g.m[1], g.m[2], g.m[3]];
  ((index.quadras[p] ??= {})[a] ??= {})[n] = [];
  const usar = g.pdf.length ? g.pdf : g.img;
  if (!usar.length) { pendentes.push(id); continue; }
  usar.sort();
  usar.forEach((f, i) => {
    const sufixo = usar.length > 1 ? `_${i + 1}` : '';
    const isPdf = path.extname(f).toLowerCase() === '.pdf';
    const rel = `arquivos/pq/${id}${sufixo}.${isPdf ? 'pdf' : 'webp'}`;
    const item = { f: rel, t: usar.length > 1 ? `Folha ${i + 1}` : '', s: 0 };
    index.quadras[p][a][n].push(item);
    tarefasPq.push(async () => {
      item.s = isPdf ? (fs.copyFileSync(f, path.join(saida, rel)), fs.statSync(path.join(saida, rel)).size)
                     : await converter(f, path.join(saida, rel), LARGURA_PQ);
    });
  });
}
await fila(tarefasPq);

// ── Resultado ──
fs.writeFileSync(path.join(saida, 'data', 'index.json'), JSON.stringify(index));
fs.writeFileSync(path.join(saida, 'pendentes.txt'), pendentes.join('\r\n'));
fs.writeFileSync(path.join(saida, 'avisos.txt'), avisos.join('\r\n'));

let bytes = 0, arqs = 0;
for (const p of Object.values(index.prcs)) { bytes += p.s; arqs++; }
for (const c of Object.values(index.quadras)) for (const a of Object.values(c)) for (const q of Object.values(a)) for (const x of q) { bytes += x.s; arqs++; }
const mb = b => (b / 1e6).toFixed(1) + ' MB';
console.log('\n═══════════════ RESUMO ═══════════════');
console.log(`PRCs convertidas ........ ${Object.keys(index.prcs).length}`);
console.log(`Quadras no índice ....... ${grupos.size}`);
console.log(`  prontas para abrir .... ${grupos.size - pendentes.length}`);
console.log(`  só em DWG (pendentes) . ${pendentes.length}   → veja pendentes.txt`);
console.log(`Arquivos gerados ........ ${arqs}`);
console.log(`Tamanho total ........... ${mb(bytes)}   (é o que o app mostra no download)`);
if (avisos.length) console.log(`Avisos .................. ${avisos.length}   → veja avisos.txt`);
console.log(`\nPublique a pasta: ${saida}  (data\\index.json + arquivos\\)`);
