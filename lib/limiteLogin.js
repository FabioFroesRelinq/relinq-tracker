// Limite de tentativas de login (tabela login_tentativas, migration-16).
//
// - Mesmo e-mail: 5 senhas erradas em 15 min bloqueiam esse e-mail até a
//   mais antiga delas sair da janela. Protege uma conta de chute.
// - Mesmo IP: 30 erradas em 15 min bloqueiam o IP. Protege de quem testa
//   muitos e-mails.
// Acertar a senha não zera o contador (senão dava pra intercalar com uma
// conta própria); ele só esvazia com o tempo.

export const JANELA_MIN = 15;
const MAX_POR_EMAIL = 5;
const MAX_POR_IP = 30;

// null se pode tentar; senão quantos minutos faltam.
export async function bloqueio(pool, email, ip) {
  var [[porEmail]] = await pool.query(
    `SELECT COUNT(*) AS n, TIMESTAMPDIFF(SECOND, MIN(em), UTC_TIMESTAMP()) AS idade
       FROM login_tentativas
      WHERE email = ? AND ok = 0 AND em > DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? MINUTE)`,
    [email, JANELA_MIN]
  );
  var [[porIp]] = ip
    ? await pool.query(
        `SELECT COUNT(*) AS n, TIMESTAMPDIFF(SECOND, MIN(em), UTC_TIMESTAMP()) AS idade
           FROM login_tentativas
          WHERE ip = ? AND ok = 0 AND em > DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? MINUTE)`,
        [ip, JANELA_MIN]
      )
    : [[{ n: 0 }]];
  var espera = 0;
  if (Number(porEmail.n) >= MAX_POR_EMAIL) espera = Math.max(espera, JANELA_MIN * 60 - Number(porEmail.idade));
  if (Number(porIp.n) >= MAX_POR_IP) espera = Math.max(espera, JANELA_MIN * 60 - Number(porIp.idade));
  return espera > 0 ? Math.max(1, Math.ceil(espera / 60)) : null;
}

export async function registrarTentativa(pool, email, ip, ok) {
  await pool.query("INSERT INTO login_tentativas (email, ip, ok, em) VALUES (?, ?, ?, UTC_TIMESTAMP())", [
    String(email || "").slice(0, 190),
    ip,
    ok ? 1 : 0,
  ]);
  if (Math.random() < 0.05) {
    await pool.query("DELETE FROM login_tentativas WHERE em < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 DAY)");
  }
}

export function msgBloqueio(minutos) {
  return (
    "Muitas tentativas erradas. Espere " +
    minutos +
    (minutos === 1 ? " minuto" : " minutos") +
    " e tente de novo (ou peça a um admin pra resetar sua senha)."
  );
}
