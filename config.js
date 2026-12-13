// Endereco onde ficam as pastas "data" e "arquivos".
// Deixe '' (vazio) se elas estiverem no mesmo site do app.
// Se estiverem no Cloudflare Pages, coloque o endereco completo, terminando com barra. Exemplo:
//   window.ARQUIVOS_BASE = 'https://fiscais-arquivos.pages.dev/';
window.ARQUIVOS_BASE = 'https://fiscais-arquivos.pages.dev/';

// ───── LOGIN: envio de e-mail (EmailJS) ─────
// Preencha os 3 campos abaixo com os dados da sua conta em emailjs.com (veja o LEIA-ME-LOGIN.md).
// Enquanto estiverem vazios, o cadastro e a recuperação de senha avisam que o e-mail não está configurado.
window.EMAILJS = { service: '', template: '', key: '' };
// E-mail do administrador: recebe um aviso quando alguém pede para entrar (opcional).
window.ADMIN_EMAIL = '';
// Endereço do app, usado nos links de compartilhar. Se deixar vazio, o app usa o endereço em que está aberto.
window.SITE_URL = 'https://miguelmarqueslima10-del.github.io/fiscais-itaqua/';
