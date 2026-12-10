// Gera dados FALSOS no banco LOCAL pra testar o painel sem depender de
// produção: 4 LPs de teste com 90 dias de eventos (visitas, cliques,
// WhatsApp, vídeo, rolagem, conversões, cards, quiz), o funil completo do
// onboarding do app (com abandonos e planos free/pago), clientes e jornadas.
//
// Uso (na pasta do projeto):
//   node scripts/gerar-dados-teste.mjs            gera (apaga antes o que este script gerou)
//   node scripts/gerar-dados-teste.mjs --apagar   só apaga o que este script gerou
//
// Segurança: só roda se o DB_HOST do .env.local for a própria máquina, e só
// mexe nas LPs de teste (slugs começando com "teste-"); o resto fica intacto.
import { readFileSync } from "node:fs";
import mysql from "mysql2/promise";

// ---------- configuração ----------
const DIAS = 90;
const PREFIXO = "teste-";

const LPS = [
  { slug: "teste-relinq-beauty", nome: "Relinq Beauty (teste)", dominio: "beauty.exemplo.com.br", cor: "#e11d48", meta: "conversao", tipo: "produto", porDia: 70 },
  { slug: "teste-workshop", nome: "Workshop de Beleza (teste)", dominio: "workshop.exemplo.com.br", cor: "#7c3aed", meta: "card_criado", tipo: "evento", porDia: 45 },
  { slug: "teste-relinq-sales", nome: "Relinq Sales (teste)", dominio: "sales.exemplo.com.br", cor: "#16a34a", meta: "whatsapp", tipo: "whatsapp", porDia: 35 },
  { slug: "teste-app-onboarding", nome: "App Onboarding (teste)", dominio: "app.exemplo.com.br", cor: "#0ea5e9", meta: "conversao", tipo: "onboarding", porDia: 30 },
];

// ---------- .env.local e trava de segurança ----------
const env = {};
for (const linha of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n")) {
  const m = linha.match(/^([A-Z_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}
if (!["localhost", "127.0.0.1", "::1"].includes(env.DB_HOST)) {
  console.error(`Recusado: DB_HOST é "${env.DB_HOST}", não o banco local. Este script só roda contra localhost.`);
  process.exit(1);
}

// ---------- aleatório reproduzível ----------
let semente = 20261209;
function rand() {
  semente |= 0;
  semente = (semente + 0x6d2b79f5) | 0;
  let t = Math.imul(semente ^ (semente >>> 15), 1 | semente);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const chance = (p) => rand() < p;
const entre = (a, b) => a + Math.floor(rand() * (b - a + 1));
const um = (lista) => lista[Math.floor(rand() * lista.length)];
function pesado(pares) {
  const total = pares.reduce((s, [, p]) => s + p, 0);
  let r = rand() * total;
  for (const [v, p] of pares) if ((r -= p) < 0) return v;
  return pares[pares.length - 1][0];
}
function poisson(media) {
  if (media > 30) return Math.max(0, Math.round(media + Math.sqrt(media) * (rand() + rand() + rand() - 1.5) * 2));
  const l = Math.exp(-media);
  let k = 0, p = 1;
  do { k++; p *= rand(); } while (p > l);
  return k - 1;
}
const idVisitante = () => "v_" + Array.from({ length: 16 }, () => "0123456789abcdef"[entre(0, 15)]).join("");

// ---------- dados de apoio ----------
const ORIGENS = [
  [{ s: "instagram", m: "paid_social" }, 30],
  [{ s: "google", m: "cpc" }, 25],
  [{ s: "facebook", m: "paid_social" }, 15],
  [{ s: "tiktok", m: "paid_social" }, 8],
  [{ s: "google", m: "organic" }, 7],
  [null, 15], // acesso direto, sem UTM
];
const CAMPANHAS = ["black-friday-2026", "lancamento-app", "remarketing-dezembro", "always-on"];
const CRIATIVOS = ["video-depoimento", "carrossel-precos", "story-oferta", "reels-antes-depois", "banner-search"];
const LOCAIS = [
  [["SP", "São Paulo"], 26], [["SP", "Campinas"], 5], [["RJ", "Rio de Janeiro"], 12], [["MG", "Belo Horizonte"], 9],
  [["PR", "Curitiba"], 6], [["RS", "Porto Alegre"], 5], [["BA", "Salvador"], 6], [["PE", "Recife"], 5],
  [["CE", "Fortaleza"], 5], [["DF", "Brasília"], 6], [["SC", "Florianópolis"], 4], [["GO", "Goiânia"], 4],
];
const NOMES = ["Ana", "Beatriz", "Camila", "Daniela", "Fernanda", "Gabriela", "Juliana", "Larissa", "Mariana", "Patrícia", "Renata", "Tatiane", "Vanessa", "Bruna", "Carla", "Lucas", "Rafael", "Thiago", "Bruno", "Diego"];
const SOBRENOMES = ["Silva", "Santos", "Oliveira", "Souza", "Lima", "Pereira", "Costa", "Rodrigues", "Almeida", "Nascimento", "Ferreira", "Carvalho", "Gomes", "Ribeiro", "Martins"];
const NEGOCIOS = ["Studio", "Espaço", "Salão", "Ateliê", "Clínica", "Barbearia"];
const ESTILOS = ["Bella", "Glamour", "Essência", "Divina", "Charme", "Raiz", "Lumière", "Bem-Estar", "Arte & Cor", "Navalha"];
const DDDS = ["11", "21", "31", "41", "51", "71", "81", "85", "61", "48", "62", "19"];
const sem = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");

function pessoaFalsa() {
  const nome = um(NOMES), sobrenome = um(SOBRENOMES);
  const negocio = `${um(NEGOCIOS)} ${um(ESTILOS)}`;
  return {
    nome: `${nome} ${sobrenome}`,
    email: `${sem(nome)}.${sem(sobrenome)}${entre(1, 99)}@exemplo.com`,
    celular: `(${um(DDDS)}) 9${entre(1000, 9999)}-${entre(1000, 9999)}`,
    negocio,
  };
}

// ---------- tempo ----------
// Gera em horário de Brasília e grava no relógio do banco (como o tracker faz).
let deslocBancoMin = 0;
let agoraMs = Date.now();
const DIA_MS = 86400000;
function paraBanco(ms) {
  return new Date(ms + deslocBancoMin * 60000).toISOString().slice(0, 19).replace("T", " ");
}
function horaDoDia() {
  // picos no almoço e à noite (horário de Brasília)
  return pesado([[0, 1], [1, 1], [6, 1], [7, 2], [8, 3], [9, 4], [10, 5], [11, 6], [12, 8], [13, 7], [14, 5], [15, 5], [16, 5], [17, 5], [18, 6], [19, 8], [20, 9], [21, 8], [22, 5], [23, 3]]);
}
function inicioDoDiaBrasilia(diasAtras) {
  const hojeBr = new Date(agoraMs - 3 * 3600000);
  return Date.UTC(hojeBr.getUTCFullYear(), hojeBr.getUTCMonth(), hojeBr.getUTCDate() - diasAtras) + 3 * 3600000;
}

// ---------- acumuladores ----------
const eventos = [];
const respostas = [];
const clientes = [];

function sessaoBase(site, vid, inicioMs, dispositivo) {
  const origem = pesado(ORIGENS);
  const local = chance(0.97) ? { pais: "BR", ...(([e, c]) => ({ estado: e, cidade: c }))(pesado(LOCAIS)) } : um([{ pais: "PT", estado: null, cidade: "Lisboa" }, { pais: "US", estado: null, cidade: "Miami" }]);
  return {
    site, vid, t: inicioMs, dispositivo,
    utm: origem ? { utm_source: origem.s, utm_medium: origem.m, utm_campaign: um(CAMPANHAS), utm_content: um(CRIATIVOS), utm_term: origem.m === "cpc" ? um(["agenda salao", "sistema para salao", "app de agendamento"]) : null } : {},
    local,
  };
}
function ev(s, tipo, { rotulo = null, valor = null, pagina = "/", video = null, depois = entre(2, 40) } = {}) {
  s.t += depois * 1000;
  if (s.t > agoraMs) return false; // não cria evento no futuro
  eventos.push([s.site.id, tipo, rotulo, pagina, video, valor, s.vid, s.dispositivo,
    s.utm.utm_source || null, s.utm.utm_medium || null, s.utm.utm_campaign || null, s.utm.utm_content || null, s.utm.utm_term || null,
    s.local.pais, s.local.estado, s.local.cidade, paraBanco(s.t)]);
  return true;
}
function resposta(s, passo, dados) {
  respostas.push([s.vid, s.site.id, passo, JSON.stringify(dados), paraBanco(s.t)]);
}

// Comportamento comum de uma LP: visita, rolagem e tempo na página.
function navegar(s) {
  if (!ev(s, "visita", { depois: 0 })) return false;
  let prof = 0;
  for (const [nivel, p] of [[25, 0.85], [50, 0.72], [75, 0.62], [100, 0.55]]) {
    if (!chance(p)) break;
    prof = nivel;
    ev(s, "scroll_profundidade", { valor: nivel, depois: entre(4, 25) });
  }
  const segundos = Math.min(900, Math.round(Math.exp(3.4 + rand() * 1.6) * (prof >= 75 ? 1.6 : 1)));
  const t = s.t;
  ev(s, "tempo_pagina", { valor: segundos, depois: segundos });
  s.t = t; // o tempo na página é enviado ao sair; as próximas ações acontecem antes
  return true;
}

function sessaoProduto(s) {
  if (!navegar(s)) return;
  // VSL de 95s, como o tracker.js manda: duração no play, marcos de 10% e,
  // ao sair da página, o segundo exato em que a pessoa parou (video_assistido).
  let assistiu = 0;
  if (chance(0.35)) {
    ev(s, "video_play", { video: "video-hero", valor: 95, depois: entre(5, 30) });
    let p = 0;
    while (p < 100 && chance(p < 30 ? 0.9 : 0.8)) {
      p += 10;
      ev(s, "video_progress", { video: "video-hero", valor: p, depois: 9 });
    }
    if (p === 100) ev(s, "video_complete", { video: "video-hero", valor: 95, depois: 1 });
    else if (chance(0.6)) ev(s, "video_pause", { video: "video-hero", valor: Math.round(p * 0.95), depois: 2 });
    const parou = p === 100 ? 95 : Math.min(94, Math.round(p * 0.95 + rand() * 9.5));
    if (chance(0.85)) ev(s, "video_assistido", { video: "video-hero", valor: parou, depois: 1 });
    assistiu = p;
  }
  if (chance(0.22)) ev(s, "clique_cta", { rotulo: um(["Testar grátis por 7 dias", "Ver planos", "Começar agora"]) });
  if (chance(0.1)) ev(s, "clique_whatsapp", { rotulo: um(["Falar com consultor", "Botão flutuante"]) });
  // Quem assiste até a oferta clica bem mais no checkout.
  const checkout = chance(assistiu >= 60 ? 0.18 : 0.05) && ev(s, "clique_checkout", { rotulo: um(["Assinar Pro", "Assinar Essencial"]) });
  if (checkout ? chance(0.55) : chance(0.015)) {
    const p = pessoaFalsa();
    ev(s, "conversao", { rotulo: p.email, pagina: "/obrigado", depois: entre(60, 400) });
    clientes.push([s.vid, s.site.id, p.nome, p.email, p.celular, p.negocio, chance(0.3) ? um(["BLACK30", "BEMVINDA10"]) : null, um(["essencial", "pro", "premium"]), um(["mensal", "anual"]), paraBanco(s.t)]);
  }
}

function sessaoEvento(s) {
  if (!navegar(s)) return;
  if (chance(0.25)) ev(s, "clique_cta", { rotulo: "Garantir minha vaga" });
  if (chance(0.3)) {
    ev(s, "quiz_finalizado", { rotulo: um(["Perfil: iniciante", "Perfil: intermediária", "Perfil: avançada"]), depois: entre(40, 180) });
    if (chance(0.65)) {
      const p = pessoaFalsa();
      ev(s, "lead_capturado", { rotulo: p.email });
      if (chance(0.7)) ev(s, "card_criado", { rotulo: p.nome, depois: entre(1, 5) });
      if (chance(0.4)) clientes.push([s.vid, s.site.id, p.nome, p.email, p.celular, p.negocio, null, null, null, paraBanco(s.t)]);
    }
  }
}

function sessaoWhatsapp(s) {
  if (!navegar(s)) return;
  if (chance(0.15)) ev(s, "clique_cta", { rotulo: um(["Quero uma demonstração", "Conhecer planos"]) });
  if (chance(0.2)) {
    ev(s, "clique_whatsapp", { rotulo: um(["Falar no WhatsApp", "Botão flutuante", "Tirar dúvidas"]) });
    ev(s, chance(0.75) ? "whatsapp_aberto" : "whatsapp_nao_abriu", { depois: entre(1, 4) });
    if (chance(0.18)) ev(s, "conversao", { rotulo: "venda via WhatsApp", depois: entre(600, 3600) });
  }
}

// Onboarding do app (mesmos ids e eventos de lib/onboardingTelas.js).
const TELAS = [
  ["welcome", "onboard_boas_vindas", 0.9],
  ["identity", "onboard_identificacao", 0.78],
  ["work_mode", "onboard_modo_trabalho", 0.92],
  ["area", "onboard_area_atuacao", 0.93],
  ["services", "onboard_servicos", 0.84],
  ["service_prices", "onboard_precos_duracao", 0.72],
  ["business", "onboard_negocio", 0.9],
  ["contacts", "onboard_contatos", 0.88],
  ["first_appointment", "onboard_primeiro_agendamento", 0.8],
  ["source", "onboard_como_conheceu", 0.96],
];
const AREAS = ["Cabelo", "Unhas", "Estética", "Maquiagem", "Sobrancelhas", "Barbearia"];
const SERVICOS = { Cabelo: ["Corte", "Escova", "Coloração", "Hidratação"], Unhas: ["Manicure", "Pedicure", "Alongamento"], Estética: ["Limpeza de pele", "Drenagem", "Massagem"], Maquiagem: ["Maquiagem social", "Noivas"], Sobrancelhas: ["Design", "Henna", "Micropigmentação"], Barbearia: ["Corte masculino", "Barba", "Pigmentação"] };

function sessaoOnboarding(s) {
  if (!navegar(s)) return;
  const ehApp = s.dispositivo.startsWith("app_");
  const p = pessoaFalsa();
  const area = um(AREAS);
  let seq = 0;
  for (const [tela, evento, continua] of TELAS) {
    if (tela === "contacts" && !ehApp) continue; // a tela de contatos só existe no app
    if (!ev(s, "tela_onboarding", { rotulo: tela, valor: ++seq, pagina: "/onboarding", depois: entre(2, 8) })) return;
    if (!chance(continua)) return; // abandonou nesta tela
    if (tela === "welcome") ev(s, "clique_cta", { rotulo: "Começar", pagina: "/onboarding", depois: entre(3, 15) });
    const naTela = entre(6, tela === "service_prices" ? 160 : 60);
    let rotulo = null;
    if (tela === "identity") {
      resposta(s, "dados_cadastro", { negocio: p.negocio, email: p.email, celular: p.celular, nome_responsavel: p.nome });
      ev(s, "dados_cadastro", { pagina: "/onboarding", depois: 1 });
    }
    if (tela === "work_mode") { rotulo = um(["Sozinha", "Com equipe"]); resposta(s, evento, rotulo); }
    if (tela === "area") { rotulo = area; resposta(s, evento, area); }
    if (tela === "services") resposta(s, evento, { selecionados: SERVICOS[area].filter(() => chance(0.6)).concat(SERVICOS[area][0]).filter((v, i, a) => a.indexOf(v) === i) });
    if (tela === "source") { rotulo = um(["Instagram", "Indicação", "Google", "TikTok", "YouTube"]); resposta(s, evento, rotulo); }
    if (!ev(s, evento, { rotulo, valor: naTela, pagina: "/onboarding", depois: naTela })) return;
  }
  // Tela de planos: free, pago, ou desiste.
  if (!ev(s, "tela_onboarding", { rotulo: "plan", valor: ++seq, pagina: "/onboarding" })) return;
  const escolha = pesado([["free", 55], ["pago", 33], ["saiu", 12]]);
  if (escolha === "saiu") return;
  let desfecho;
  if (escolha === "pago") {
    const plano = um(["essencial", "pro", "premium"]), ciclo = um(["mensal", "anual"]);
    clientes.push([s.vid, s.site.id, p.nome, p.email, p.celular, p.negocio, chance(0.25) ? "BLACK30" : null, plano, ciclo, paraBanco(s.t)]);
    ev(s, "clique_checkout", { rotulo: `Assinar ${plano}`, pagina: "/onboarding", depois: entre(15, 90) });
    if (!ev(s, "tela_onboarding", { rotulo: "plan_payment", valor: ++seq, pagina: "/onboarding" })) return;
    if (chance(0.3)) return; // desistiu no pagamento
    desfecho = { resultado: "pago", plano, ciclo, forma_pagamento: um(["cartao", "pix", "boleto"]), equipe: entre(1, 6) };
    ev(s, "onboard_plano", { rotulo: `${plano} (${ciclo})`, valor: entre(20, 120), pagina: "/onboarding", depois: entre(20, 120) });
    resposta(s, "onboard_plano", desfecho);
    ev(s, "quiz_finalizado", { rotulo: "Pagamento aprovado", pagina: "/onboarding" });
    ev(s, "conversao", { rotulo: p.email, pagina: "/onboarding", depois: 1 });
  } else {
    desfecho = { resultado: "free", plano: "FREE", ciclo: null, forma_pagamento: null, equipe: entre(1, 3) };
    ev(s, "clique_cta", { rotulo: "Continuar grátis", pagina: "/onboarding", depois: entre(10, 60) });
    ev(s, "onboard_plano", { rotulo: "FREE", valor: entre(10, 60), pagina: "/onboarding", depois: entre(10, 60) });
    resposta(s, "onboard_plano", desfecho);
    ev(s, "quiz_finalizado", { rotulo: "Continuar no plano grátis", pagina: "/onboarding" });
  }
  resposta(s, "quiz_finalizado", desfecho);
}

const SESSOES = { produto: sessaoProduto, evento: sessaoEvento, whatsapp: sessaoWhatsapp, onboarding: sessaoOnboarding };

function dispositivoPara(lp) {
  if (lp.tipo === "onboarding") return pesado([["mobile", 40], ["desktop", 20], ["app_ios", 18], ["app_android", 18], ["tablet", 4]]);
  return pesado([["mobile", 68], ["desktop", 28], ["tablet", 4]]);
}

// ---------- banco ----------
async function inserirEmLotes(con, sql, linhas, tamanho = 2000) {
  for (let i = 0; i < linhas.length; i += tamanho) {
    await con.query(sql, [linhas.slice(i, i + tamanho)]);
  }
}

async function apagarTeste(con) {
  const [sites] = await con.query("SELECT id FROM sites WHERE slug LIKE ?", [PREFIXO + "%"]);
  if (!sites.length) return 0;
  const ids = sites.map((s) => s.id);
  await con.query("DELETE FROM clientes WHERE site_id IN (?)", [ids]);
  await con.query("DELETE FROM onboarding_respostas WHERE site_id IN (?)", [ids]);
  await con.query("DELETE FROM events WHERE site_id IN (?)", [ids]);
  await con.query("DELETE FROM sites WHERE id IN (?)", [ids]);
  return ids.length;
}

const con = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT) || 3306, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME,
});
try {
  const apagadas = await apagarTeste(con);
  if (apagadas) console.log(`Apagadas ${apagadas} LPs de teste anteriores (e os dados delas).`);
  if (process.argv.includes("--apagar")) process.exit(0);

  const [[{ desl, agora }]] = await con.query("SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()) AS desl, UNIX_TIMESTAMP() * 1000 AS agora");
  deslocBancoMin = Math.round(Number(desl) / 15) * 15;
  agoraMs = Number(agora);

  for (const lp of LPS) {
    const [r] = await con.query(
      "INSERT INTO sites (slug, nome, dominio, cor, meta_principal, criado_em) VALUES (?, ?, ?, ?, ?, ?)",
      [lp.slug, lp.nome, lp.dominio, lp.cor, lp.meta, paraBanco(inicioDoDiaBrasilia(DIAS + 1))]
    );
    lp.id = r.insertId;
  }

  for (const lp of LPS) {
    const antigos = [];
    for (let d = DIAS; d >= 0; d--) {
      const inicioDia = inicioDoDiaBrasilia(d);
      const diaSemana = new Date(inicioDia - 3 * 3600000).getUTCDay();
      const tendencia = 0.75 + 0.4 * (1 - d / DIAS);
      const fimDeSemana = diaSemana === 0 || diaSemana === 6 ? 0.7 : 1;
      const blackFriday = lp.tipo === "produto" && d >= 11 && d <= 14 ? 1.9 : 1;
      const n = poisson(lp.porDia * tendencia * fimDeSemana * blackFriday);
      for (let i = 0; i < n; i++) {
        const inicio = inicioDia + horaDoDia() * 3600000 + entre(0, 3599) * 1000;
        if (inicio > agoraMs) continue;
        const volta = antigos.length > 20 && chance(0.15);
        const vid = volta ? um(antigos) : idVisitante();
        if (!volta) antigos.push(vid);
        SESSOES[lp.tipo](sessaoBase(lp, vid, inicio, dispositivoPara(lp)));
      }
    }
    // Movimento nos últimos minutos, pra "Saúde do tracking" e a TV mostrarem a LP ativa agora.
    for (let i = 0; i < 4; i++) SESSOES[lp.tipo](sessaoBase(lp, idVisitante(), agoraMs - entre(2, 12) * 60000, dispositivoPara(lp)));
  }

  // Na ordem do tempo, como chegariam de verdade (os avisos de "card novo" usam o id).
  eventos.sort((a, b) => (a[16] < b[16] ? -1 : a[16] > b[16] ? 1 : 0));
  await inserirEmLotes(con, `INSERT INTO events (site_id, tipo_evento, rotulo, pagina, video_id, valor, visitor_id, dispositivo,
    utm_source, utm_medium, utm_campaign, utm_content, utm_term, pais, estado, cidade, criado_em) VALUES ?`, eventos);
  await inserirEmLotes(con, "INSERT INTO onboarding_respostas (visitor_id, site_id, passo, respostas_json, criado_em) VALUES ?", respostas);
  await inserirEmLotes(con, "INSERT INTO clientes (visitor_id, site_id, nome, email, celular, empresa, cupom, plano, ciclo, criado_em) VALUES ? ON DUPLICATE KEY UPDATE nome = VALUES(nome)", clientes);

  console.log(`Pronto: ${LPS.length} LPs de teste, ${eventos.length} eventos, ${respostas.length} respostas de onboarding e ${clientes.length} clientes (últimos ${DIAS} dias).`);
} finally {
  await con.end();
}
