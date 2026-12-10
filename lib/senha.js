// Senhas do painel: hash, conferência, regras e senha temporária.
// Só roda no servidor (usa o módulo "crypto" do Node).
//
// O hash é scrypt (lento de propósito e caro em memória, pra que um banco
// vazado não vire senhas descobertas em minutos), com sal aleatório por
// senha. O formato guardado leva os parâmetros junto, então dá pra
// endurecer no futuro sem invalidar as senhas antigas:
//   scrypt$N$r$p$sal(base64)$hash(base64)
import crypto from "crypto";

const N = 32768;
const R = 8;
const P = 1;
const TAMANHO = 64;
const MAXMEM = 96 * 1024 * 1024;

export const SENHA_MINIMO = 10;
export const SENHA_MAXIMO = 200;

function scrypt(senha, sal, n, r, p, tamanho) {
  return new Promise(function (resolve, reject) {
    crypto.scrypt(senha, sal, tamanho, { N: n, r: r, p: p, maxmem: MAXMEM }, function (erro, chave) {
      if (erro) reject(erro);
      else resolve(chave);
    });
  });
}

export async function gerarHash(senha) {
  var sal = crypto.randomBytes(16);
  var chave = await scrypt(String(senha), sal, N, R, P, TAMANHO);
  return ["scrypt", N, R, P, sal.toString("base64"), chave.toString("base64")].join("$");
}

// Hash de uma senha qualquer, calculado uma vez: quando o e-mail não existe,
// o login confere a senha contra ele mesmo assim, pra resposta demorar o
// mesmo tanto e não entregar quais e-mails têm conta.
var hashFalso = null;
async function obterHashFalso() {
  if (!hashFalso) hashFalso = await gerarHash(crypto.randomBytes(18).toString("base64"));
  return hashFalso;
}

function partesValidas(hash) {
  var partes = String(hash || "").split("$");
  return partes.length === 6 && partes[0] === "scrypt" ? partes : null;
}

export async function conferirSenha(senha, hashGuardado) {
  var real = partesValidas(hashGuardado);
  var partes = real || partesValidas(await obterHashFalso());
  var n = Number(partes[1]);
  var r = Number(partes[2]);
  var p = Number(partes[3]);
  var sal = Buffer.from(partes[4], "base64");
  var esperado = Buffer.from(partes[5], "base64");
  var chave = await scrypt(String(senha || ""), sal, n, r, p, esperado.length);
  var igual = chave.length === esperado.length && crypto.timingSafeEqual(chave, esperado);
  return !!real && igual;
}

const COMUNS = [
  "1234567890",
  "12345678910",
  "0123456789",
  "senha12345",
  "senha123456",
  "password123",
  "qwertyuiop",
  "abcdefghij",
  "relinq1234",
  "relinq12345",
  "relinq@123",
  "relinq@2026",
  "trocar1234",
  "mudar12345",
];

// Regras de senha (as que de fato ajudam: tamanho e não ser óbvia; sem
// exigir símbolo/maiúscula, que só leva a "Senha@123"). Devolve o texto do
// problema, ou null se a senha serve.
export function problemaNaSenha(senha, email) {
  var s = String(senha || "");
  if (s.length < SENHA_MINIMO) return "A senha precisa ter pelo menos " + SENHA_MINIMO + " caracteres.";
  if (s.length > SENHA_MAXIMO) return "A senha pode ter no máximo " + SENHA_MAXIMO + " caracteres.";
  var baixa = s.toLowerCase();
  var em = String(email || "").toLowerCase();
  if (em && (baixa === em || baixa === em.split("@")[0])) return "A senha não pode ser o seu e-mail.";
  if (/^(.)\1+$/.test(s)) return "A senha não pode ser um caractere repetido.";
  if (COMUNS.indexOf(baixa) >= 0) return "Essa senha é muito comum. Escolha outra.";
  return null;
}

// Senha temporária que o admin passa pra pessoa (ela troca no primeiro
// login). Sem letras que se confundem (0/O, 1/l/I). ~70 bits.
export function gerarSenhaTemporaria() {
  var alfabeto = "abcdefghjkmnpqrstuvwxyz23456789";
  var bytes = crypto.randomBytes(15);
  var s = "";
  for (var i = 0; i < 15; i++) {
    if (i > 0 && i % 5 === 0) s += "-";
    s += alfabeto[bytes[i] % alfabeto.length];
  }
  return s;
}
