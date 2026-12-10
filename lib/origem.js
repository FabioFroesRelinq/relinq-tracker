// Classifica DE ONDE o visitante veio, a partir do que o tracker.js manda na
// "visita" (referrer, UTMs, ID de clique de anúncio, navegador interno de app
// e ?relinq_origem= quando veio de outro site nosso).
//
// Resultado: { canal, fonte }
//   canal: grupo fixo (ver CANAIS) — bom pra somar e filtrar no painel.
//   fonte: quem exatamente (ex: "Google", "ChatGPT", "Instagram", nome da LP,
//          ou o domínio do site que mandou a pessoa).
//
// Sem dependências de Node: é usado tanto no /api/track (gravação) quanto nas
// telas (rótulos) e nas APIs que classificam eventos antigos na hora.

export const CANAIS = {
  site_relinq: "Site Relinq",
  anuncio: "Anúncio pago",
  ia: "IA",
  busca: "Busca orgânica",
  social: "Rede social",
  email: "E-mail",
  referencia: "Outro site",
  campanha: "Campanha",
  interno: "Navegação interna",
  direto: "Direto / sem origem",
};

export function nomeDoCanal(canal) {
  return CANAIS[canal] || canal || "—";
}

// "Instagram · Rede social", "Google · Anúncio pago", "Direto / sem origem"
export function rotuloDaOrigem(origem) {
  if (!origem || !origem.canal) return "—";
  var canal = nomeDoCanal(origem.canal);
  if (!origem.fonte || origem.canal === "direto" || origem.canal === "interno") return canal;
  return origem.fonte + " · " + canal;
}

// ---------- tabelas de domínios conhecidos ----------
// Ordem importa: o primeiro que casar vence (ex: mail.google.com e
// gemini.google.com antes do google.* genérico).
var DOMINIOS = [
  // IA
  ["chatgpt.com", "ia", "ChatGPT"],
  ["chat.openai.com", "ia", "ChatGPT"],
  ["openai.com", "ia", "ChatGPT"],
  ["perplexity.ai", "ia", "Perplexity"],
  ["gemini.google.com", "ia", "Gemini"],
  ["bard.google.com", "ia", "Gemini"],
  ["claude.ai", "ia", "Claude"],
  ["copilot.microsoft.com", "ia", "Copilot"],
  ["deepseek.com", "ia", "DeepSeek"],
  ["meta.ai", "ia", "Meta AI"],
  ["grok.com", "ia", "Grok"],
  ["x.ai", "ia", "Grok"],
  ["you.com", "ia", "You.com"],
  ["poe.com", "ia", "Poe"],
  ["phind.com", "ia", "Phind"],
  ["mistral.ai", "ia", "Mistral"],
  // E-mail (webmails)
  ["mail.google.com", "email", "Gmail"],
  ["outlook.live.com", "email", "Outlook"],
  ["outlook.office.com", "email", "Outlook"],
  ["outlook.office365.com", "email", "Outlook"],
  ["mail.yahoo.com", "email", "Yahoo Mail"],
  ["mail.uol.com.br", "email", "UOL Mail"],
  ["mail.terra.com.br", "email", "Terra Mail"],
  // Busca
  ["search.yahoo.com", "busca", "Yahoo"],
  ["yahoo.com", "busca", "Yahoo"],
  ["bing.com", "busca", "Bing"],
  ["duckduckgo.com", "busca", "DuckDuckGo"],
  ["ecosia.org", "busca", "Ecosia"],
  ["search.brave.com", "busca", "Brave"],
  ["baidu.com", "busca", "Baidu"],
  ["startpage.com", "busca", "Startpage"],
  ["ask.com", "busca", "Ask"],
  // Redes sociais
  ["instagram.com", "social", "Instagram"],
  ["facebook.com", "social", "Facebook"],
  ["fb.com", "social", "Facebook"],
  ["fb.me", "social", "Facebook"],
  ["messenger.com", "social", "Messenger"],
  ["threads.net", "social", "Threads"],
  ["threads.com", "social", "Threads"],
  ["t.co", "social", "X (Twitter)"],
  ["twitter.com", "social", "X (Twitter)"],
  ["x.com", "social", "X (Twitter)"],
  ["linkedin.com", "social", "LinkedIn"],
  ["lnkd.in", "social", "LinkedIn"],
  ["youtube.com", "social", "YouTube"],
  ["youtu.be", "social", "YouTube"],
  ["tiktok.com", "social", "TikTok"],
  ["reddit.com", "social", "Reddit"],
  ["whatsapp.com", "social", "WhatsApp"],
  ["wa.me", "social", "WhatsApp"],
  ["t.me", "social", "Telegram"],
  ["telegram.org", "social", "Telegram"],
  ["kwai.com", "social", "Kwai"],
  ["snapchat.com", "social", "Snapchat"],
  ["linktr.ee", "social", "Linktree"],
];

// Padrões que não cabem numa lista de domínio fixo (vários TLDs).
var PADROES = [
  [/(^|\.)google\.[a-z.]+$/, "busca", "Google"],
  [/(^|\.)yandex\.[a-z.]+$/, "busca", "Yandex"],
  [/(^|\.)pinterest\.[a-z.]+$/, "social", "Pinterest"],
  [/^(web)?mail\./, "email", "E-mail"],
];

// Referrer de app Android: "android-app://com.instagram.android/".
// É o único jeito de saber que veio do WhatsApp/Gmail quando o app manda isso.
var APPS_ANDROID = {
  "com.google.android.googlequicksearchbox": ["busca", "Google"],
  "com.google.android.gm": ["email", "Gmail"],
  "com.instagram.android": ["social", "Instagram"],
  "com.facebook.katana": ["social", "Facebook"],
  "com.facebook.lite": ["social", "Facebook"],
  "com.facebook.orca": ["social", "Messenger"],
  "com.whatsapp": ["social", "WhatsApp"],
  "com.whatsapp.w4b": ["social", "WhatsApp"],
  "com.linkedin.android": ["social", "LinkedIn"],
  "com.twitter.android": ["social", "X (Twitter)"],
  "com.zhiliaoapp.musically": ["social", "TikTok"],
  "com.ss.android.ugc.trill": ["social", "TikTok"],
  "com.google.android.youtube": ["social", "YouTube"],
  "org.telegram.messenger": ["social", "Telegram"],
  "com.pinterest": ["social", "Pinterest"],
  "com.reddit.frontpage": ["social", "Reddit"],
  "com.openai.chatgpt": ["ia", "ChatGPT"],
  "com.microsoft.office.outlook": ["email", "Outlook"],
};

// Navegador interno de app (o tracker.js lê do user-agent): o Instagram,
// por exemplo, muitas vezes abre o link sem mandar referrer nenhum.
var APPS_NAVEGADOR = {
  instagram: ["social", "Instagram"],
  facebook: ["social", "Facebook"],
  tiktok: ["social", "TikTok"],
  linkedin: ["social", "LinkedIn"],
  pinterest: ["social", "Pinterest"],
  snapchat: ["social", "Snapchat"],
  twitter: ["social", "X (Twitter)"],
  google_app: ["busca", "Google"],
};

// utm_source -> [canal "natural" da fonte, nome bonito]
var FONTES_UTM = {
  "chatgpt.com": ["ia", "ChatGPT"],
  chatgpt: ["ia", "ChatGPT"],
  openai: ["ia", "ChatGPT"],
  perplexity: ["ia", "Perplexity"],
  "perplexity.ai": ["ia", "Perplexity"],
  gemini: ["ia", "Gemini"],
  claude: ["ia", "Claude"],
  "claude.ai": ["ia", "Claude"],
  copilot: ["ia", "Copilot"],
  google: ["busca", "Google"],
  bing: ["busca", "Bing"],
  yahoo: ["busca", "Yahoo"],
  ig: ["social", "Instagram"],
  instagram: ["social", "Instagram"],
  fb: ["social", "Facebook"],
  facebook: ["social", "Facebook"],
  meta: ["social", "Meta (Facebook/Instagram)"],
  an: ["social", "Meta Audience Network"],
  msg: ["social", "Messenger"],
  threads: ["social", "Threads"],
  tiktok: ["social", "TikTok"],
  linkedin: ["social", "LinkedIn"],
  youtube: ["social", "YouTube"],
  twitter: ["social", "X (Twitter)"],
  x: ["social", "X (Twitter)"],
  pinterest: ["social", "Pinterest"],
  kwai: ["social", "Kwai"],
  whatsapp: ["social", "WhatsApp"],
  wa: ["social", "WhatsApp"],
  zap: ["social", "WhatsApp"],
  telegram: ["social", "Telegram"],
  email: ["email", "E-mail"],
  newsletter: ["email", "Newsletter"],
  rdstation: ["email", "RD Station"],
  mailchimp: ["email", "Mailchimp"],
};

var MEDIUMS_PAGOS = /^(cpc|ppc|cpm|cpv|cpa|paid|paid[_-]?(social|search|media)|ads?|display|retargeting|remarketing|trafego[_-]?pago|pago)$/;
var MEDIUMS_EMAIL = /^(e-?mail|newsletter)$/;
var MEDIUMS_SOCIAL = /^(social|social[_-]?(organic|organico)|organic[_-]?social|bio|stories|story|reels|post)$/;

// ID de clique de anúncio (parâmetro na URL) -> fonte do anúncio.
// fbclid NÃO está aqui: a Meta coloca em todo link que sai do Facebook/
// Instagram, inclusive post orgânico — sozinho ele não prova que é anúncio.
var CLIQUES_PAGOS = {
  gclid: "Google",
  gbraid: "Google",
  wbraid: "Google",
  dclid: "Google",
  msclkid: "Bing",
  ttclid: "TikTok",
  li_fat_id: "LinkedIn",
  twclid: "X (Twitter)",
  epik: "Pinterest",
  sccid: "Snapchat",
};

// ---------- utilitários ----------
function minusculo(texto) {
  return String(texto || "").trim().toLowerCase();
}

export function normalizarHost(host) {
  return minusculo(host).replace(/^www\./, "").replace(/\.$/, "");
}

// "https://www.relinq.com.br/lp" -> "relinq.com.br". Com mais de um domínio
// no cadastro, vale o primeiro (ver hostsDoDominio).
export function hostDoDominio(dominio) {
  return hostsDoDominio(dominio)[0] || "";
}

// O campo "Domínio" da LP aceita mais de um, separados por vírgula ou espaço
// (a mesma LP em dois endereços, ex: "app.relinqbeauty.com.br, app.relinq.com.br").
// "https://www.a.com/x, b.com" -> ["a.com", "b.com"]
export function hostsDoDominio(dominio) {
  return minusculo(dominio)
    .split(/[\s,;]+/)
    .map(function (d) {
      d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").split("/")[0].split("?")[0].split(":")[0];
      return normalizarHost(d);
    })
    .filter(function (d, i, lista) {
      return d && lista.indexOf(d) === i;
    });
}

export function hostCasa(host, dominio) {
  return host === dominio || host.slice(-(dominio.length + 1)) === "." + dominio;
}

// Domínio da LP que o host usa (o mais específico, se mais de um servir), ou "".
export function dominioQueCasa(host, dominio) {
  var melhor = "";
  hostsDoDominio(dominio).forEach(function (d) {
    if (hostCasa(host, d) && d.length > melhor.length) melhor = d;
  });
  return melhor;
}

// Referrer sem query string nem #: o que interessa é de qual site/página veio,
// não parâmetros (que podem levar tokens de outros sistemas).
export function limparReferrer(referrer) {
  var r = String(referrer || "").trim();
  if (!r) return null;
  if (/^android-app:\/\//i.test(r)) return r.slice(0, 500);
  try {
    var u = new URL(r);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return (u.origin + u.pathname).slice(0, 500);
  } catch (e) {
    return null;
  }
}

function hostDoReferrer(referrer) {
  try {
    return normalizarHost(new URL(referrer).hostname);
  } catch (e) {
    return "";
  }
}

function porHost(host) {
  for (var i = 0; i < DOMINIOS.length; i++) {
    if (hostCasa(host, DOMINIOS[i][0])) return { canal: DOMINIOS[i][1], fonte: DOMINIOS[i][2] };
  }
  for (var j = 0; j < PADROES.length; j++) {
    if (PADROES[j][0].test(host)) return { canal: PADROES[j][1], fonte: PADROES[j][2] };
  }
  return null;
}

// O domínio mais específico vence: referrer de app.relinq.com.br é do site
// "app.relinq.com.br", não do "relinq.com.br", se os dois estiverem cadastrados.
function siteNossoPorHost(host, sitesNossos) {
  var melhor = null;
  var tamanhoMelhor = 0;
  for (var i = 0; i < sitesNossos.length; i++) {
    var d = dominioQueCasa(host, sitesNossos[i].dominio);
    if (d && d.length > tamanhoMelhor) {
      melhor = sitesNossos[i];
      tamanhoMelhor = d.length;
    }
  }
  return melhor;
}

function siteNossoPorSlug(slug, sitesNossos) {
  var s = minusculo(slug);
  for (var i = 0; i < sitesNossos.length; i++) {
    if (minusculo(sitesNossos[i].slug) === s) return sitesNossos[i];
  }
  return null;
}

/**
 * Decide canal e fonte de uma visita.
 *
 * dados: {
 *   referrer,          document.referrer (cru ou já limpo)
 *   host,              location.hostname da página onde a visita aconteceu
 *   utm_source, utm_medium,
 *   click_id_tipo,     ex: "gclid", "fbclid" (o tracker manda o primeiro que achar)
 *   app_navegador,     ex: "instagram" (navegador interno de app, pelo user-agent)
 *   origem_site,       slug do site nosso que mandou a pessoa (?relinq_origem=)
 * }
 * sitesNossos: [{ slug, nome, dominio }] — pra reconhecer links entre sites nossos.
 *
 * Ordem de prioridade: link entre sites nossos > anúncio (ID de clique ou
 * utm_medium pago) > UTM > referrer > navegador de app > navegação interna > direto.
 */
export function classificarOrigem(dados, sitesNossos) {
  dados = dados || {};
  sitesNossos = sitesNossos || [];

  var refHost = dados.referrer && !/^android-app:/i.test(dados.referrer) ? hostDoReferrer(dados.referrer) : "";
  var hostAtual = normalizarHost(dados.host);
  var source = minusculo(dados.utm_source);
  var medium = minusculo(dados.utm_medium);
  var clique = minusculo(dados.click_id_tipo);
  var app = minusculo(dados.app_navegador);

  // 1) Veio por link de outro site nosso (o tracker de lá marca o link).
  if (dados.origem_site) {
    var doLink = siteNossoPorSlug(dados.origem_site, sitesNossos);
    var mesmoSite = doLink && hostAtual && !!dominioQueCasa(hostAtual, doLink.dominio);
    if (!mesmoSite) {
      return { canal: "site_relinq", fonte: doLink ? doLink.nome : String(dados.origem_site).slice(0, 100) };
    }
  }

  var deFonteUtm = FONTES_UTM[source] || null;
  var deReferrer = refHost && refHost !== hostAtual ? porHost(refHost) : null;

  // 2) Anúncio pago: ID de clique de rede de anúncio, ou utm_medium pago.
  if (CLIQUES_PAGOS[clique]) {
    return { canal: "anuncio", fonte: CLIQUES_PAGOS[clique] };
  }
  if (medium && MEDIUMS_PAGOS.test(medium)) {
    var fontePaga = deFonteUtm ? deFonteUtm[1] : source || (deReferrer && deReferrer.fonte) || "Anúncio";
    return { canal: "anuncio", fonte: String(fontePaga).slice(0, 100) };
  }

  // 3) UTM sem ser anúncio.
  if (source) {
    var canalUtm =
      MEDIUMS_EMAIL.test(medium) ? "email" :
      MEDIUMS_SOCIAL.test(medium) ? "social" :
      medium === "organic" ? "busca" :
      medium === "referral" ? "referencia" :
      deFonteUtm ? deFonteUtm[0] :
      "campanha";
    return { canal: canalUtm, fonte: (deFonteUtm ? deFonteUtm[1] : dados.utm_source).toString().slice(0, 100) };
  }

  // 4) Referrer.
  if (dados.referrer && /^android-app:\/\//i.test(dados.referrer)) {
    var pacote = minusculo(dados.referrer.replace(/^android-app:\/\//i, "").split("/")[0]);
    var doApp = APPS_ANDROID[pacote];
    if (doApp) return { canal: doApp[0], fonte: doApp[1] };
    return { canal: "referencia", fonte: ("App " + pacote).slice(0, 100) };
  }

  if (refHost) {
    if (refHost === hostAtual) {
      // fbclid em navegação interna é sobra da URL de entrada; segue interno.
      return { canal: "interno", fonte: null };
    }
    var nosso = siteNossoPorHost(refHost, sitesNossos);
    if (nosso) return { canal: "site_relinq", fonte: nosso.nome };
    if (deReferrer) return deReferrer;
    return { canal: "referencia", fonte: refHost.slice(0, 100) };
  }

  // 5) Sem referrer, mas abriu dentro do app (Instagram, Facebook, TikTok...).
  if (APPS_NAVEGADOR[app]) {
    return { canal: APPS_NAVEGADOR[app][0], fonte: APPS_NAVEGADOR[app][1] };
  }

  // fbclid sem referrer nem app: certamente Facebook/Instagram, orgânico.
  if (clique === "fbclid") {
    return { canal: "social", fonte: "Meta (Facebook/Instagram)" };
  }

  // 6) Nada: link digitado, favorito, WhatsApp/Telegram (não mandam referrer),
  //    apps de e-mail, QR code, etc.
  return { canal: "direto", fonte: null };
}

/**
 * Origem de um evento já gravado. Usa a classificação guardada na hora
 * (migration-10); em eventos antigos, sem ela, tenta pelas UTMs da visita.
 * Só "visita" carrega origem — os outros eventos voltam null.
 */
export function origemDoEvento(ev) {
  if (!ev || ev.tipo_evento !== "visita") return null;
  if (ev.origem_canal) {
    return {
      canal: ev.origem_canal,
      fonte: ev.origem_fonte || null,
      referrer: ev.referrer || null,
      campanha: ev.utm_campaign || null,
      click_id_tipo: ev.click_id_tipo || null,
    };
  }
  if (ev.utm_source || ev.click_id_tipo) {
    var o = classificarOrigem(ev, []);
    return {
      canal: o.canal,
      fonte: o.fonte,
      referrer: ev.referrer || null,
      campanha: ev.utm_campaign || null,
      click_id_tipo: ev.click_id_tipo || null,
    };
  }
  return null;
}

// Origem que conta pra jornada: tudo menos navegação interna.
export function ehEntradaExterna(origem) {
  return !!origem && origem.canal !== "interno";
}
