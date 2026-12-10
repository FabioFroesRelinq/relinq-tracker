// Tradução dos eventos que chegam do GTM server-side pro formato do painel.
//
// Nos sites que usam GTM (hoje, a Relinq Sales), o GTM e o tracker.js rodam
// juntos, cada um com a sua parte, sem nada contado duas vezes:
//   - tracker.js: navegação (visita, rolagem, tempo, cliques, vídeo, origem,
//     localização, Clarity);
//   - GTM: o que só ele vê (lead, compra), via /api/track.
// Por isso, evento do GTM que o tracker já mede é descartado (duplicaOTracker).
//
// O que vem do GTM ainda precisa ser traduzido:
//   - nome do evento: o GA4 fala "purchase", o painel conta "conversao"
//     (ver traduzirEvento e GTM_MAPA_EVENTOS);
//   - página e UTMs: saem da URL completa da página ({{Page Location}});
//   - dispositivo: sai do user-agent.
//
// As regras de dispositivo, app e IDs de clique são as mesmas do
// public/tracker.js — se mudar lá, mude aqui também.

// Tradução padrão. GTM_MAPA_EVENTOS acrescenta ou substitui
// (formato: "nome_ga4:nome_painel,outro:outro_painel").
const MAPA_PADRAO = {
  purchase: "conversao",
};

// Eventos GA4 que repetem o que o tracker.js já mede sozinho na mesma página.
const GA4_QUE_O_TRACKER_JA_MEDE = new Set([
  "page_view", "scroll", "user_engagement", "click",
  "video_start", "video_progress", "video_complete",
]);

// Nomes do painel que só o tracker.js gera.
const NOMES_DO_TRACKER = new Set(["visita", "scroll_profundidade", "tempo_pagina"]);
const PREFIXOS_DO_TRACKER = ["clique_", "video_", "whatsapp_"];

// true = esse evento do GTM duplicaria um do tracker.js: não grava.
export function duplicaOTracker(nomeGa4, nomePainel) {
  const ga4 = String(nomeGa4 || "").toLowerCase();
  const painel = String(nomePainel || "").toLowerCase();
  if (GA4_QUE_O_TRACKER_JA_MEDE.has(ga4)) return true;
  if (NOMES_DO_TRACKER.has(painel)) return true;
  return PREFIXOS_DO_TRACKER.some((p) => painel.indexOf(p) === 0);
}

const PARAMS_CLIQUE = ["gclid", "gbraid", "wbraid", "dclid", "fbclid", "msclkid", "ttclid", "li_fat_id", "twclid", "epik", "ScCid"];
const PARAMS_UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

function mapaDeEventos() {
  const mapa = { ...MAPA_PADRAO };
  for (const par of (process.env.GTM_MAPA_EVENTOS || "").split(",")) {
    const [de, para] = par.split(":").map((p) => (p || "").trim().toLowerCase());
    if (de && para) mapa[de] = para;
  }
  return mapa;
}

export function traduzirEvento(nomeGa4) {
  const nome = String(nomeGa4).toLowerCase();
  return mapaDeEventos()[nome] || nome;
}

function dispositivoDoUserAgent(ua) {
  if (!ua) return null;
  if (/tablet|ipad/i.test(ua)) return "tablet";
  if (/mobile|android|iphone/i.test(ua)) return "mobile";
  return "desktop";
}

function appNavegadorDoUserAgent(ua) {
  if (!ua) return null;
  if (/Instagram/i.test(ua)) return "instagram";
  if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(ua)) return "facebook";
  if (/musical_ly|Bytedance|TikTok/i.test(ua)) return "tiktok";
  if (/LinkedInApp/i.test(ua)) return "linkedin";
  if (/Pinterest/i.test(ua)) return "pinterest";
  if (/Snapchat/i.test(ua)) return "snapchat";
  if (/Twitter/i.test(ua)) return "twitter";
  if (/\bGSA\//.test(ua)) return "google_app";
  return null;
}

function vazio(v) {
  return v === undefined || v === null || v === "" || v === "undefined";
}

// Recebe o corpo mandado pela tag do GTM e devolve no mesmo formato que o
// tracker.js mandaria. Campo enviado explicitamente pela tag tem prioridade
// sobre o que for deduzido da URL/user-agent.
export function corpoDoGtm(corpo) {
  const entrada = corpo || {};
  const saida = { ...entrada };

  // O GTM manda "undefined"/vazio quando a variável não existe naquele evento.
  for (const chave of Object.keys(saida)) {
    if (vazio(saida[chave])) delete saida[chave];
  }

  saida.evento_ga4 = saida.evento;
  if (saida.evento) saida.evento = traduzirEvento(saida.evento);

  let url = null;
  try {
    if (saida.pagina) url = new URL(String(saida.pagina));
  } catch (e) {
    url = null; // não é URL completa: fica como veio
  }

  if (url) {
    // O tracker.js grava só o caminho (ex: "/planos"); igual aqui, pra
    // relatórios por página não separarem a mesma página em duas.
    saida.pagina = url.pathname;
    if (!saida.host) saida.host = url.hostname;

    for (const p of PARAMS_UTM) {
      if (!saida[p] && url.searchParams.get(p)) saida[p] = url.searchParams.get(p);
    }
    if (!saida.click_id_tipo) {
      for (const p of PARAMS_CLIQUE) {
        const valor = url.searchParams.get(p);
        if (valor) {
          saida.click_id_tipo = p.toLowerCase();
          saida.click_id = valor;
          break;
        }
      }
    }
    if (!saida.origem_site && url.searchParams.get("relinq_origem")) {
      saida.origem_site = url.searchParams.get("relinq_origem");
    }
  }

  const ua = saida.user_agent ? String(saida.user_agent) : "";
  if (!saida.dispositivo) saida.dispositivo = dispositivoDoUserAgent(ua);
  if (!saida.app_navegador) saida.app_navegador = appNavegadorDoUserAgent(ua);
  delete saida.user_agent;

  return saida;
}
