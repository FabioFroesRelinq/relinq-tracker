// O middleware.js roda no Edge Runtime, que não tem o módulo "crypto" do
// Node nem acesso ao banco. Por isso aqui só se confere o cookie em si
// (assinatura HMAC-SHA256 com SESSION_SECRET e validade), com a Web Crypto
// API, calculando a MESMA assinatura que lib/auth.js. Isso barra cedo quem
// não tem cookie nenhum; se a sessão foi encerrada ou o usuário desativado,
// quem barra são as API routes (comLogin em lib/auth.js), que olham o banco.

async function assinar(valor, segredo) {
  const chave = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(segredo),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const buffer = await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(valor));
  return Array.from(new Uint8Array(buffer))
    .map(function (b) {
      return b.toString(16).padStart(2, "0");
    })
    .join("");
}

function iguais(a, b) {
  if (a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

// Cookie "token.expira.assinatura" (ver lib/auth.js).
export async function cookieValidoEdge(valor, segredo) {
  if (!valor || !segredo || valor.length > 300) return false;

  const partes = valor.split(".");
  if (partes.length !== 3) return false;

  const [token, expira, assinatura] = partes;
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return false;
  const esperada = await assinar(token + "." + expira, segredo);
  if (!iguais(assinatura, esperada)) return false;

  const expiraEm = Number(expira);
  return !!expiraEm && Date.now() <= expiraEm;
}
