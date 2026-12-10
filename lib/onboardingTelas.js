// Telas do onboarding do app (relinq-onboarding), NA ORDEM EM QUE APARECEM.
//
// É a fonte da ordem do funil e de "onde a pessoa parou". Sem isso a ordem
// vinha de quantos visitantes chegaram em cada etapa, que embaralha com
// empate e com etapa opcional — e aí não dá pra ter certeza da tela em que
// alguém abandonou.
//
//   tela     — id da tela no app (é o stepId do rascunho que o tracker.js lê)
//   evento   — evento que marca a tela CONCLUÍDA (a linha dela no funil)
//   nome     — como aparece no painel
//
// Se o app ganhar, perder ou reordenar uma tela, é só aqui — e no tracker.js
// (ORDEM_DAS_TELAS), que reporta a tela em que a pessoa está — que isso
// precisa mudar.
//
// Fluxo atual (dez/2026): o app manda sozinho o "onboard_*" de TODAS as telas.
// A conta nasce em "identity" (quem já tem conta pula essa tela) e o fluxo
// termina em "build", com o "quiz_finalizado" (cadastro concluído). Não há
// mais escolha de plano nem pagamento no onboarding.
export const TELAS_DO_ONBOARDING = [
  { tela: "welcome", evento: "onboard_boas_vindas", nome: "Boas-vindas" },
  { tela: "area", evento: "onboard_area_atuacao", nome: "Área de atuação" },
  { tela: "goals", evento: "onboard_objetivos", nome: "Objetivos" },
  { tela: "source", evento: "onboard_como_conheceu", nome: "Como conheceu" },
  { tela: "services", evento: "onboard_precos_duracao", nome: "Serviços e preços" },
  { tela: "result", evento: "onboard_resultado", nome: "Negócio e horários" },
  { tela: "identity", evento: "onboard_conta", nome: "Criação da conta" },
  { tela: "build", evento: "onboard_montagem", nome: "Montando a agenda" },
];

// Fluxo anterior (até dez/2026). Não aparece mais em dados novos, mas os
// períodos antigos continuam com nome e ordem certos no funil: as telas que
// só existiam nele entram depois das do fluxo atual.
export const TELAS_DO_FLUXO_ANTERIOR = [
  { tela: "welcome", evento: "onboard_boas_vindas", nome: "Boas-vindas" },
  { tela: "identity", evento: "onboard_identificacao", nome: "Identificação (fluxo antigo)" },
  { tela: "work_mode", evento: "onboard_modo_trabalho", nome: "Modo de trabalho (fluxo antigo)" },
  { tela: "area", evento: "onboard_area_atuacao", nome: "Área de atuação" },
  { tela: "services", evento: "onboard_servicos", nome: "Serviços (fluxo antigo)" },
  { tela: "service_prices", evento: "onboard_precos_duracao", nome: "Preços e duração" },
  { tela: "business", evento: "onboard_negocio", nome: "Sobre o negócio (fluxo antigo)" },
  { tela: "contacts", evento: "onboard_contatos", nome: "Contatos (fluxo antigo)" },
  { tela: "first_appointment", evento: "onboard_primeiro_agendamento", nome: "Primeiro agendamento (fluxo antigo)" },
  { tela: "source", evento: "onboard_como_conheceu", nome: "Como conheceu" },
  { tela: "plan", evento: "onboard_plano", nome: "Escolha do plano (fluxo antigo)" },
];

// Subtela da escolha do plano do fluxo anterior: a pessoa já tinha escolhido
// e estava na hora de pagar. Só existe em dados antigos.
export const TELA_PAGAMENTO = "plan_payment";
export const NOME_TELA_PAGAMENTO = "Pagamento do plano (fluxo antigo)";

// Evento que o tracker.js manda a cada tela aberta (rotulo = id da tela,
// valor = número de sequência que só cresce, pra ordenar sem depender do
// horário, que tem resolução de 1 segundo).
export const EVENTO_TELA_VISTA = "tela_onboarding";

// Ordem do funil: o fluxo atual e, depois, o que só existia no anterior.
const ORDEM_DOS_EVENTOS = TELAS_DO_ONBOARDING.map((t) => t.evento).concat(
  TELAS_DO_FLUXO_ANTERIOR.map((t) => t.evento).filter(
    (ev) => !TELAS_DO_ONBOARDING.some((t) => t.evento === ev)
  )
);

const EVENTOS_DO_FLUXO_ATUAL = new Set(TELAS_DO_ONBOARDING.map((t) => t.evento));

// Ids que mudaram de sentido entre os fluxos ("identity", "services", "source"
// e "area" existem nos dois): sem saber de quando é o registro, vale o atual.
export function telaPorId(tela) {
  if (tela === TELA_PAGAMENTO) return TELAS_DO_FLUXO_ANTERIOR.find((t) => t.tela === "plan");
  return (
    TELAS_DO_ONBOARDING.find((t) => t.tela === tela) ||
    TELAS_DO_FLUXO_ANTERIOR.find((t) => t.tela === tela) ||
    null
  );
}

export function telaPorEvento(evento) {
  return (
    TELAS_DO_ONBOARDING.find((t) => t.evento === evento) ||
    TELAS_DO_FLUXO_ANTERIOR.find((t) => t.evento === evento) ||
    null
  );
}

export function nomeDaTela(tela) {
  if (tela === TELA_PAGAMENTO) return NOME_TELA_PAGAMENTO;
  const t = telaPorId(tela);
  return t ? t.nome : tela;
}

// Posição do evento na ordem do funil (-1 se não for de uma tela conhecida).
export function posicaoDoEvento(evento) {
  return ORDEM_DOS_EVENTOS.indexOf(evento);
}

// Sem registro das telas abertas (dados antigos), estima onde a pessoa parou:
// a primeira tela depois da última concluída (a que ela estava vendo quando
// saiu), no fluxo a que o evento pertence. Concluiu a última tela e não
// finalizou: parou nela mesma. No fluxo anterior, Contatos fica de fora da
// estimativa porque só existia no app — contar ela jogaria no lugar errado
// todo mundo da web.
export function telaEstimadaDepoisDe(evento) {
  const fluxo = EVENTOS_DO_FLUXO_ATUAL.has(evento) ? TELAS_DO_ONBOARDING : TELAS_DO_FLUXO_ANTERIOR;
  const posicao = fluxo.findIndex((t) => t.evento === evento);
  if (posicao === -1) return null;
  for (let i = posicao + 1; i < fluxo.length; i++) {
    if (fluxo === TELAS_DO_FLUXO_ANTERIOR && fluxo[i].tela === "contacts") continue;
    return fluxo[i];
  }
  return fluxo[fluxo.length - 1];
}
