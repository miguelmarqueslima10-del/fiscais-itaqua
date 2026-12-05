# Fiscais Itaquaquecetuba — versão com Mapa de PRCs

## O que tem de novo
- Botão **🗺️ Mapa** na tela inicial → mapa com todas as PRCs → toque na PRC → mapa dela abre →
  toque no quadrante → lista de quadras → toque na quadra → a planta abre.
- Duas barras de pesquisa no mapa: **PRC** e **Planta Quadra** (e uma busca de quadra dentro de cada PRC).
- Ao tocar num bairro: escolher **Google Maps** ou **abrir a(s) PRC(s)** do bairro.
- Tela **⬇️ Arquivos**: aparece na primeira abertura, mostra o espaço que os arquivos ocupam e baixa para usar sem internet.

## Como colocar no ar (3 passos)

### 1) Converter os arquivos (no seu PC, uma vez)
Precisa do Node.js (você já tem). Na pasta `ferramentas`:
```
npm install
node preparar.mjs "C:\caminho\PRC-20241118T183224Z-001" "C:\caminho\Planta Quadra NOVA" "C:\fiscais_publicar"
```
- TIF/JPG/PNG viram WebP (bem menores). PDF é copiado.
- **DWG não abre no celular.** Exporte os DWG para PDF (AutoCAD ou DWG TrueView → comando PUBLICAR),
  salve os PDFs na mesma pasta com o mesmo nome (ex.: `44433-21-27.pdf`) e rode o comando de novo.
  O que já foi convertido é reaproveitado.
- Ao final ele mostra o **tamanho total real**, cria `data\index.json` e `pendentes.txt` (quadras que só têm DWG).

### 2) Publicar
Copie para o repositório do GitHub: `index.html`, `mapa.js`, `mapa.css`, `manifest.json`, `sw.js`, os ícones,
e de `C:\fiscais_publicar` as pastas `data` e `arquivos`.
Como são milhares de arquivos, use o **GitHub Desktop** (o site do GitHub aceita poucos arquivos por vez).
Atenção: o GitHub Pages recomenda até ~1 GB por site. Se passar disso, me avise para usar outra hospedagem.

### 3) Vincular bairros às PRCs
No app: 🔒 → senha → **Gerenciar** → **🔗 Vincular bairros às PRCs**. Use o botão
"Listar todos os bairros" e preencha cada linha: `NOME DO BAIRRO = 44433, 44434`.

## App Android (APK)
Copie os arquivos novos para `C:\fiscais_capacitor\www` (menos as pastas `arquivos` e `data`, que ficam no site),
rode `npx cap sync` e gere o APK de novo. No APK os arquivos são buscados do site.

## Observações
- O mapa é **esquemático**: o último número da PRC (1–4) define o canto dentro do bloco de 4 PRCs. Posição real
  exigiria coordenadas.
- `data\index.json` que acompanha este ZIP é uma **prévia estimada** (feita pela sua lista). Depois de rodar o
  script, substitua pelo gerado.
- PRCs 43344 e 44464 têm quadras mas não têm arquivo de PRC (aparecem com borda amarela).
- O arquivo `444362-31-87.dwg` tem nome fora do padrão (6 dígitos) e foi ignorado.
