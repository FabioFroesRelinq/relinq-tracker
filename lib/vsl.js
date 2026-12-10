// Regras da aba VSL: metas de cada etapa do funil e o veredito "continuar
// ou não com o tráfego". Sem dependências de servidor: a API usa pra validar
// a configuração e a página usa pra montar o funil e o diagnóstico.

// Metas padrão de cada etapa, em %. São pontos de partida pra uma VSL de
// venda direta com tráfego frio; cada VSL pode ter as suas (aba /vsl →
// "Configurar VSL"), e o certo é trocar pelos números das VSLs que já deram
// certo na Relinq assim que houver histórico.
export const ETAPAS_META = [
  {
    chave: "play",
    rotulo: "Taxa de play",
    padrao: 50,
    explicacao: "Visitantes que deram play (ou ativaram o som, na VSL com prévia muda).",
    dica:
      "Pouca gente começa o vídeo. Teste a thumb e a primeira frase da VSL, deixe o botão de som mais evidente, confira se a página carrega rápido no celular e se o anúncio promete o mesmo que a página entrega.",
  },
  {
    chave: "pitch",
    rotulo: "Retenção no pitch",
    padrao: 20,
    explicacao: "De quem deu play, quantos chegaram no momento da oferta.",
    dica:
      "Muita gente sai antes da oferta. Revise o gancho dos primeiros 30 segundos e os trechos com maior queda na curva de retenção; cortar a parte mais longa antes do pitch costuma ajudar.",
  },
  {
    chave: "cta",
    rotulo: "Clique no CTA",
    padrao: 10,
    explicacao: "De quem chegou no pitch, quantos clicaram no botão (sem pitch configurado: de quem deu play).",
    dica:
      "Chegam na oferta mas não clicam. O problema é a oferta: preço, bônus, garantia, prova. Confira também se o botão aparece logo depois do pitch e funciona no celular.",
  },
  {
    chave: "conversao",
    rotulo: "Conversão do clique",
    padrao: 20,
    explicacao: "De quem clicou no CTA, quantos converteram.",
    dica:
      "Clicam mas não concluem. O gargalo está depois da VSL: checkout lento ou longo, preço diferente do anunciado, poucas formas de pagamento.",
  },
];

// ROAS mínimo pra considerar o tráfego "se pagando". 1 = a receita das
// conversões cobre o investimento em anúncio (sem descontar custo do
// produto e impostos; suba se a margem pedir).
export const ROAS_MINIMO_PADRAO = 1;

// Abaixo disso o funil não tem gente suficiente pra apontar gargalo.
export const BASE_MINIMA_ETAPA = 30;
// Conversões a partir das quais o ROAS/CPA já diz alguma coisa.
export const CONVERSOES_MINIMAS = 5;

function numeroOu(valor, padrao, min, max) {
  var n = Number(valor);
  if (valor === null || valor === undefined || valor === "" || !isFinite(n)) return padrao;
  return Math.min(max, Math.max(min, n));
}

// Metas efetivas da VSL: as salvas (JSON) por cima das padrão.
export function lerMetas(texto) {
  var salvas = {};
  if (typeof texto === "string" && texto.trim()) {
    try {
      salvas = JSON.parse(texto) || {};
    } catch (e) {
      salvas = {};
    }
  } else if (texto && typeof texto === "object") {
    salvas = texto;
  }
  var metas = {};
  ETAPAS_META.forEach(function (e) {
    metas[e.chave] = numeroOu(salvas[e.chave], e.padrao, 0.1, 100);
  });
  metas.roas = numeroOu(salvas.roas, ROAS_MINIMO_PADRAO, 0.1, 50);
  return metas;
}

// Só o que difere do padrão vai pro banco (vazio = padrão).
export function gravarMetas(metas) {
  var efetivas = lerMetas(metas);
  var diferentes = {};
  ETAPAS_META.forEach(function (e) {
    if (efetivas[e.chave] !== e.padrao) diferentes[e.chave] = efetivas[e.chave];
  });
  if (efetivas.roas !== ROAS_MINIMO_PADRAO) diferentes.roas = efetivas.roas;
  return Object.keys(diferentes).length ? JSON.stringify(diferentes) : null;
}

// "14:32" -> 872, "1:02:05" -> 3725, "90" -> 90. Inválido -> null.
export function tempoParaSegundos(texto) {
  if (texto === null || texto === undefined) return null;
  var t = String(texto).trim();
  if (!t) return null;
  if (!/^\d+(:\d{1,2}){0,2}$/.test(t)) return null;
  return t.split(":").reduce(function (total, parte) {
    return total * 60 + Number(parte);
  }, 0);
}

// 872 -> "14:32", 3725 -> "1:02:05".
export function segundosParaTempo(segundos) {
  if (segundos === null || segundos === undefined || !isFinite(segundos)) return "—";
  var s = Math.max(0, Math.round(segundos));
  var h = Math.floor(s / 3600);
  var m = Math.floor((s % 3600) / 60);
  var r = s % 60;
  var mmss = String(m).padStart(h ? 2 : 1, "0") + ":" + String(r).padStart(2, "0");
  return h ? h + ":" + mmss : mmss;
}

function pct(parte, base) {
  return base > 0 ? (parte / base) * 100 : null;
}

// Etapas do funil da VSL com a taxa de cada uma (sobre a etapa anterior) e a
// meta. Sem pitch configurado a etapa "pitch" some e o CTA é medido sobre
// quem deu play.
export function montarFunil(k, metas, temPitch) {
  var etapas = [{ chave: "visita", rotulo: "Visitaram a página", valor: k.visitantes, base: null }];
  etapas.push({ chave: "play", rotulo: "Deram play", valor: k.plays, base: k.visitantes });
  var antesDoCta = k.plays;
  if (temPitch) {
    etapas.push({ chave: "pitch", rotulo: "Chegaram no pitch", valor: k.chegaramPitch, base: k.plays });
    antesDoCta = k.chegaramPitch;
  }
  // Cliques e conversões aqui são só de quem passou pela etapa anterior,
  // pra a taxa de cada passo nunca passar de 100%.
  var cta = temPitch ? k.ctaDeQuemViuPitch : k.ctaDeQuemDeuPlay;
  etapas.push({ chave: "cta", rotulo: "Clicaram no CTA", valor: cta, base: antesDoCta });
  etapas.push({
    chave: "conversao",
    rotulo: "Converteram",
    valor: temPitch ? k.convDeQuemViuPitchEClicou : k.convDeQuemDeuPlayEClicou,
    base: cta,
  });

  etapas.forEach(function (e) {
    e.taxa = e.base === null ? null : pct(e.valor, e.base);
    e.doTopo = pct(e.valor, k.visitantes);
    e.meta = metas && metas[e.chave] !== undefined ? metas[e.chave] : null;
    e.abaixoDaMeta = e.taxa !== null && e.meta !== null && e.taxa < e.meta;
    e.amostraOk = e.base === null || e.base >= BASE_MINIMA_ETAPA;
  });
  return etapas;
}

// Etapa mais abaixo da própria meta (proporcionalmente), entre as que têm
// gente suficiente pra comparar. null = nenhuma abaixo da meta.
export function acharGargalo(etapas) {
  var pior = null;
  etapas.forEach(function (e) {
    if (!e.abaixoDaMeta || !e.amostraOk) return;
    var razao = e.taxa / e.meta;
    if (!pior || razao < pior.razao) pior = { chave: e.chave, rotulo: e.rotulo, razao: razao, taxa: e.taxa, meta: e.meta };
  });
  if (pior) {
    var info = ETAPAS_META.filter(function (m) {
      return m.chave === pior.chave;
    })[0];
    pior.dica = info ? info.dica : "";
  }
  return pior;
}

// Números financeiros: tudo null quando falta o investimento (ou o valor da
// conversão, pra receita/ROAS).
export function calcularFinanceiro(conversoes, investimento, valorConversao) {
  var inv = Number(investimento) > 0 ? Number(investimento) : null;
  var valor = Number(valorConversao) > 0 ? Number(valorConversao) : null;
  var receita = valor !== null ? conversoes * valor : null;
  return {
    investimento: inv,
    valorConversao: valor,
    receita: receita,
    cpa: inv !== null && conversoes > 0 ? inv / conversoes : null,
    roas: inv !== null && receita !== null ? receita / inv : null,
    lucro: inv !== null && receita !== null ? receita - inv : null,
  };
}

// Veredito: status (bom | atencao | ruim | neutro), uma frase de decisão e os
// motivos. O dinheiro decide (ROAS contra a meta); o funil explica onde
// mexer. Sem investimento informado, o veredito fica neutro e só o funil fala.
export function diagnosticar(k, metas, temPitch, investimento, valorConversao) {
  var etapas = montarFunil(k, metas, temPitch);
  var gargalo = acharGargalo(etapas);
  var fin = calcularFinanceiro(k.conversoes, investimento, valorConversao);
  var motivos = [];
  var status = "neutro";
  var titulo;

  if (k.plays < BASE_MINIMA_ETAPA) {
    titulo = "Ainda cedo pra decidir";
    motivos.push("Só " + k.plays + " plays no período: espere passar de " + BASE_MINIMA_ETAPA + " antes de tirar conclusão do vídeo.");
  } else if (fin.investimento === null) {
    titulo = "Informe o investimento pra ver se o tráfego se paga";
    motivos.push("Com o valor gasto em anúncio no período, o painel calcula custo por conversão e ROAS.");
  } else if (fin.valorConversao === null) {
    titulo = k.conversoes > 0 ? "Custo por conversão calculado; falta o valor de cada conversão" : "Nenhuma conversão até agora";
    motivos.push("Informe quanto vale cada conversão (em Configurar VSL) pra comparar o custo com o retorno.");
  } else if (k.conversoes === 0) {
    if (fin.investimento >= 2 * fin.valorConversao) {
      status = "ruim";
      titulo = "Pausar ou mudar algo antes de investir mais";
      motivos.push("O investimento já passou de 2× o valor de uma conversão e nenhuma conversão veio.");
    } else {
      titulo = "Ainda sem conversão, mas o gasto é baixo";
      motivos.push("Espere o investimento chegar a cerca de 2× o valor de uma conversão antes de decidir.");
    }
  } else {
    var roas = fin.roas;
    if (roas >= metas.roas) {
      status = "bom";
      titulo = "O tráfego está se pagando: pode manter e testar escala";
    } else if (roas >= metas.roas * 0.8) {
      status = "atencao";
      titulo = "Perto do ponto de equilíbrio: otimize antes de escalar";
    } else {
      status = "ruim";
      titulo = "O tráfego está dando prejuízo";
    }
    motivos.push(
      "ROAS de " + roas.toFixed(2).replace(".", ",") + " (meta: " + String(metas.roas).replace(".", ",") + ")."
    );
    if (k.conversoes < CONVERSOES_MINIMAS) {
      motivos.push(
        "Só " + k.conversoes + " conversão(ões): o número ainda oscila bastante, confirme com mais dias antes de uma decisão grande."
      );
      if (status !== "ruim") status = "atencao";
    }
  }

  if (gargalo) {
    motivos.push(
      "Maior gargalo: " +
        gargalo.rotulo.toLowerCase() +
        " em " +
        gargalo.taxa.toFixed(1).replace(".", ",") +
        "% (meta " +
        String(gargalo.meta).replace(".", ",") +
        "%). " +
        gargalo.dica
    );
  } else if (k.plays >= BASE_MINIMA_ETAPA) {
    motivos.push("Todas as etapas com amostra suficiente estão na meta ou acima.");
  }
  if (!temPitch) {
    motivos.push("Configure o momento do pitch pra medir quantos chegam na oferta, a métrica mais importante da VSL.");
  }

  return { status: status, titulo: titulo, motivos: motivos, gargalo: gargalo, etapas: etapas, financeiro: fin };
}
