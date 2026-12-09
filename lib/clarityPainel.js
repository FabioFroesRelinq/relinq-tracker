// O que as telas do painel usam do Microsoft Clarity (pode rodar no
// navegador: nada de segredo aqui). A parte do servidor — chamada à API e
// leitura da resposta — fica em lib/clarity.js.

// Projeto que grava as sessões (o mesmo fixo no public/tracker.js).
export const CLARITY_PROJETO = "zqir98b6vc";

// Dia em que o tracker passou a carregar o Clarity: visitas antes disso não
// têm gravação.
export const CLARITY_INSTALADO_EM = "2026-12-09";

// O Clarity guarda as gravações por cerca de 30 dias (as marcadas como
// favoritas ficam mais).
export const CLARITY_RETENCAO_DIAS = 30;

// Lista de gravações já filtrada por uma tag nossa (relinq_visitor ou
// relinq_site). Formato tirado do próprio Clarity: ao filtrar por
// Etiquetas personalizadas, o endereço ganha "Variables=chave:valor". O
// período cobre todo o tempo em que o Clarity guarda as gravações.
export function urlGravacoes(tag, valor) {
  return (
    urlClarity("impressions") +
    "?date=" +
    encodeURIComponent("Last " + CLARITY_RETENCAO_DIAS + " days") +
    "&Variables=" +
    encodeURIComponent(tag + ":" + valor)
  );
}

// secao: "dashboard", "impressions" (gravações) ou "heatmaps".
export function urlClarity(secao, projeto) {
  return "https://clarity.microsoft.com/projects/view/" + (projeto || CLARITY_PROJETO) + "/" + (secao || "dashboard");
}

var nf = new Intl.NumberFormat("pt-BR");
var nf1 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export function fmtN(n) {
  return n == null ? "—" : nf.format(n);
}

export function fmtDec(n) {
  return n == null ? "—" : nf1.format(n);
}

export function fmtPct(n) {
  return n == null ? "—" : nf1.format(n) + "%";
}

// 75 -> "1 min 15 s"
export function fmtTempo(seg) {
  if (seg == null) return "—";
  var s = Math.round(seg);
  if (s < 60) return s + " s";
  var m = Math.floor(s / 60);
  var r = s % 60;
  return m + " min" + (r ? " " + String(r).padStart(2, "0") + " s" : "");
}

// "há 5 min", "há 3 h", "há 2 dias"
export function haQuanto(iso) {
  if (!iso) return "";
  var min = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (min < 1) return "agora há pouco";
  if (min < 60) return "há " + min + " min";
  if (min < 1440) return "há " + Math.floor(min / 60) + " h";
  var d = Math.floor(min / 1440);
  return "há " + d + (d === 1 ? " dia" : " dias");
}

// Sinais de frustração, na ordem e com os nomes usados no painel.
export const FRUSTRACOES = [
  {
    chave: "rage",
    rotulo: "Rage clicks",
    ajuda: "Sessões em que a pessoa clicou várias vezes seguidas no mesmo lugar, sinal de irritação (botão que não responde, página lenta).",
  },
  {
    chave: "dead",
    rotulo: "Cliques mortos",
    ajuda: "Sessões com clique em algo que não fez nada: texto, imagem ou ícone que parece clicável e não é.",
  },
  {
    chave: "quickback",
    rotulo: "Voltas rápidas",
    ajuda: "Sessões em que a pessoa entrou numa página e voltou logo em seguida: o que ela encontrou não era o que esperava.",
  },
  {
    chave: "scrollExcessivo",
    rotulo: "Rolagem excessiva",
    ajuda: "Sessões em que a pessoa rolou pra cima e pra baixo mais que o normal, procurando algo que não achou.",
  },
  {
    chave: "erroScript",
    rotulo: "Erros de JavaScript",
    ajuda: "Sessões com erro de JavaScript na página. Pode quebrar botões, formulários ou o próprio tracking.",
  },
  {
    chave: "cliqueErro",
    rotulo: "Cliques com erro",
    ajuda: "Sessões em que um clique disparou um erro de JavaScript: o botão provavelmente não funcionou.",
  },
];
