// Cabeçalhos de segurança em todas as respostas do painel.
// - frame-ancestors/X-Frame-Options: ninguém coloca o painel dentro de um
//   iframe (evita "clickjacking": um site por cima enganando o clique).
// - nosniff: o navegador não "adivinha" o tipo dos arquivos.
// - Referrer-Policy: links pra fora não levam o endereço completo do painel
//   (que pode ter filtros, e-mails de clientes etc. na URL).
// - HSTS: depois da primeira visita, o navegador só fala HTTPS com o painel.
// O public/tracker.js e o /api/track continuam funcionando nas LPs: nada
// aqui restringe quem carrega o script nem quem manda eventos.
const CABECALHOS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

module.exports = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: CABECALHOS }];
  },
};
