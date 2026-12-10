/**
 * Relinq Tracker — snippet de rastreamento para LPs.
 *
 * Instalação na LP:
 *   <script src="https://SEU-DOMINIO/tracker.js" data-site="relinq-beauty"></script>
 *
 * Disparar evento manual (clique em qualquer CTA):
 *   <a href="https://wa.me/..." onclick="relinqTrack('clique_whatsapp')">Falar no WhatsApp</a>
 *   <button onclick="relinqTrack('clique_cta')">Quero começar</button>
 *   <button onclick="relinqTrack('clique_checkout')">Finalizar compra</button>
 *
 * Convenção: qualquer evento com nome começando em "clique_" vira um tipo de
 * clique separado no painel (clique_whatsapp, clique_cta, clique_checkout, etc.
 * podem conviver na mesma LP, cada um contado à parte).
 *
 * WhatsApp: todo clique em link de WhatsApp (wa.me, api.whatsapp.com, whatsapp:)
 * gera "clique_whatsapp" e, em seguida, o tracker confere se o WhatsApp abriu de
 * verdade: "whatsapp_aberto" (a página saiu de cena) ou "whatsapp_nao_abriu"
 * (nada aconteceu em 3s). Clique duplo em menos de 3s conta uma vez só.
 *
 * Pra marcar uma conversão de verdade (ex: pagamento confirmado, cadastro concluído):
 *   relinqTrack('conversao')
 *
 * Rotulando qual botão específico foi clicado (ex: qual plano):
 * Isso é AUTOMÁTICO, sem precisar mexer no HTML da LP — o tracker olha o
 * "card" em volta do botão clicado e usa o título (h1–h6) mais próximo
 * como rótulo (ex: o card do plano "Essential" tem um <h3>Essential</h3>,
 * então cliques nesse botão específico ficam rotulados "Essential",
 * mesmo continuando a contar juntos em clique_whatsapp).
 * Se a LP tiver um seletor de período de cobrança com a classe "cycle-btn"
 * e "active" no botão selecionado (ex: <button class="cycle-btn active"
 * data-cycle="anual">Anual</button>), esse período entra junto no rótulo
 * automaticamente (ex: "Essential (anual)").
 * Em algum caso raro onde a detecção automática pegar o título errado,
 * dá pra forçar manualmente com data-plano="Nome" num elemento em volta
 * do botão — mas isso é só um ajuste fino opcional, não é necessário.
 *
 * FERRAMENTAS DE TERCEIROS (ex: quiz builders como InLead, checkouts, etc.)
 * Quando você não tem acesso ao código da página — só a um campo tipo
 * "Head/Pixel/Scripts" pra colar essa mesma tag de script — dois recursos
 * ajudam a cobrir o funil sem precisar de código:
 *
 * 1) Cliques continuam sendo auto-detectados normalmente (respostas do
 *    quiz, botões de avançar, etc.), contanto que sejam <a> ou <button>.
 *
 * 2) Pra marcar uma etapa específica (ex: "quiz finalizado", "lead
 *    capturado") numa página de destino que você configura na própria
 *    ferramenta (ex: a "página de obrigado" depois do quiz/formulário),
 *    coloca esse parâmetro na URL de destino configurada na ferramenta:
 *      https://sua-pagina.com/obrigado?relinq_evento=quiz_finalizado
 *    O tracker detecta esse parâmetro sozinho ao carregar a página e
 *    dispara o evento — sem precisar editar nada no código da ferramenta.
 *    Também aceita &relinq_rotulo=algo, se quiser rotular esse evento.
 *    Reserve o evento "conversao" pra venda de verdade, não pra etapas
 *    intermediárias do funil como essa.
 *
 * 3) Se a ferramenta já empurra eventos pro dataLayer (GTM) — o que é
 *    bem comum em quiz builders como a InLead — o tracker escuta sozinho
 *    e replica cada evento como "quiz_<nome_original>" no painel, com
 *    tentativa automática de achar um rótulo (pergunta/resposta) e um
 *    valor numérico (progresso/percentual) dentro do objeto do evento.
 *    Não precisa configurar nada a mais pra isso funcionar.
 *    Em site que tem GTM próprio mandando eventos pro painel pelo
 *    server-side (ex: Relinq Sales), use data-datalayer="off" no <script>
 *    pra não contar tudo em dobro — ver "Sites que usam GTM" no README.
 *
 * ONBOARDING/QUIZ DE VÁRIAS TELAS DENTRO DO PRÓPRIO APP (ex: o fluxo de
 * configuração em app.relinqbeauty.com.br, sem troca de página entre os
 * passos): use relinqTrackPasso('onboard_algumacoisa', { valor, rotulo,
 * respostas }) a cada passo — ver a função enviarPasso mais abaixo pra
 * detalhes e convenção de nomes. Isso alimenta a tela /onboarding do painel.
 *
 * DESTINO COMPARTILHADO POR LPS DIFERENTES (ex: um único checkout que
 * recebe tráfego de duas ou mais LPs, cada uma com seu próprio link):
 * o parâmetro ?relinq_site=slug-da-lp na URL decide de qual LP é o
 * evento, tendo prioridade sobre o data-site fixo do <script>. Cada LP
 * inclui esse parâmetro no próprio link de saída pro destino compartilhado
 * (ex: .../checkout?relinq_site=relinq-beauty), do mesmo jeito que já
 * inclui ?relinq_visitor=... automaticamente — o destino só precisa
 * repassar esse parâmetro adiante até a página final onde o evento é
 * disparado (ex: a página de "pagamento aprovado").
 *
 * ORIGEM DO VISITANTE (automático): toda "visita" leva junto de onde a pessoa
 * veio — referrer, UTMs, ID de clique de anúncio (gclid, fbclid, ttclid...),
 * navegador interno de app (Instagram, Facebook, TikTok) e, quando veio por
 * link de outro site nosso, ?relinq_origem=slug (adicionado sozinho nos links
 * que saem pra outro domínio, junto do relinq_visitor). O servidor classifica
 * em canal + fonte (ex: "Busca orgânica · Google", "IA · ChatGPT",
 * "Rede social · Instagram", "Site Relinq · Relinq Beauty") — ver lib/origem.js.
 *
 * MICROSOFT CLARITY (automático): o tracker também carrega o Clarity
 * (gravação de sessões e mapas de calor), com as tags relinq_site e
 * relinq_visitor em cada sessão e os eventos do tracker repassados como
 * eventos do Clarity. Pra desligar numa LP: data-clarity="off" no <script>.
 * Os números agregados aparecem na aba /clarity do painel.
 */
(function () {
  var scriptTag = document.currentScript;
  var site = scriptTag ? scriptTag.getAttribute("data-site") : null;

  // Permite decidir a LP pela URL em vez do atributo data-site fixo no
  // <script> — útil quando uma mesma página de destino (ex: "sucesso" de
  // um checkout compartilhado por LPs diferentes) precisa atribuir o
  // evento a LPs diferentes, dependendo de qual LP originou a visita. O
  // link de saída de cada LP pra esse destino leva esse parâmetro (ex:
  // ...?relinq_site=relinq-beauty), do mesmo jeito que já leva
  // ?relinq_visitor=... hoje. Se presente, tem prioridade sobre o
  // data-site do script.
  var siteDaUrl = new URLSearchParams(window.location.search).get("relinq_site");
  if (siteDaUrl) site = siteDaUrl;

  if (!site) {
    console.warn("[Relinq Tracker] LP não identificada: falta data-site no <script> (ou ?relinq_site= na URL). Eventos não serão enviados.");
    return;
  }

  var apiBase = scriptTag.src.replace(/\/tracker\.js.*$/, "");
  var apiUrl = apiBase + "/api/track";

  // --- Visitante anônimo (persistente, pra contar visitantes únicos) ---
  var CHAVE_VISITOR = "relinq_visitor_id";
  var visitorId = null;

  // Se a pessoa chegou com ?relinq_visitor=... na URL (porque veio de outro
  // domínio que já leva esse mesmo tracker instalado — ex: saiu do quiz e
  // entrou na página de vendas), adota esse ID em vez de gerar um novo.
  // Isso é o que permite seguir a mesma pessoa de um domínio pro outro.
  var visitorDaUrl = new URLSearchParams(window.location.search).get("relinq_visitor");

  try {
    if (visitorDaUrl) {
      visitorId = visitorDaUrl;
      localStorage.setItem(CHAVE_VISITOR, visitorId);
    } else {
      visitorId = localStorage.getItem(CHAVE_VISITOR);
      if (!visitorId) {
        visitorId = "v_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
        localStorage.setItem(CHAVE_VISITOR, visitorId);
      }
    }
  } catch (e) {
    // localStorage pode estar bloqueado (modo privado, etc.) — segue sem persistir
    visitorId = visitorDaUrl || "v_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
  }

  // --- Microsoft Clarity (gravação de sessões e mapas de calor) ---
  // Carrega o Clarity junto com o tracker, então toda LP que tem o tracker
  // passa a ser gravada sem precisar colar outro script. Cada sessão leva as
  // tags "relinq_site" (slug da LP) e "relinq_visitor" (o mesmo ID da
  // Jornada no painel): no Clarity, filtre por Tags personalizadas pra achar
  // a gravação de uma LP ou de uma pessoa específica.
  // Pra desligar numa LP: data-clarity="off" no <script> do tracker.
  // Se a página já carrega o próprio Clarity, o tracker não carrega outro:
  // só acrescenta as tags no que já existe.
  var CLARITY_PROJETO = "zqir98b6vc";
  var clarityLigado = (function iniciarClarity() {
    var opcao = (scriptTag.getAttribute("data-clarity") || "").toLowerCase();
    if (opcao === "off" || opcao === "false" || opcao === "0") return false;
    try {
      if (typeof window.clarity !== "function") {
        (function (c, l, a, r, i, t, y) {
          c[a] =
            c[a] ||
            function () {
              (c[a].q = c[a].q || []).push(arguments);
            };
          t = l.createElement(r);
          t.async = 1;
          t.src = "https://www.clarity.ms/tag/" + i;
          y = l.getElementsByTagName(r)[0];
          y.parentNode.insertBefore(t, y);
        })(window, document, "clarity", "script", CLARITY_PROJETO);
      }
      window.clarity("identify", visitorId, undefined, undefined, visitorId);
      window.clarity("set", "relinq_visitor", visitorId);
      window.clarity("set", "relinq_site", site);
      return true;
    } catch (e) {
      return false; // Clarity nunca pode quebrar o tracker nem a LP
    }
  })();

  // Repassa os eventos do tracker pro Clarity ("Eventos inteligentes" lá),
  // pra filtrar gravações por "quem clicou no WhatsApp", "quem converteu"...
  // Os eventos contínuos (rolagem, tempo, progresso de vídeo) ficam de fora
  // porque o Clarity já mede isso sozinho. Conversão e cliques pedem
  // prioridade de gravação ("upgrade"), que só faz diferença se o projeto
  // passar de 100 mil sessões/dia e o Clarity começar a amostrar.
  var CLARITY_SEM_EVENTO = { visita: 1, scroll_profundidade: 1, tempo_pagina: 1, video_progress: 1, video_assistido: 1 };

  function repassarAoClarity(evento) {
    if (!clarityLigado || !evento || CLARITY_SEM_EVENTO[evento]) return;
    try {
      window.clarity("event", evento);
      if (evento === "conversao") {
        window.clarity("set", "relinq_conversao", "sim");
        window.clarity("upgrade", "conversao");
      } else if (evento.indexOf("clique_") === 0) {
        window.clarity("upgrade", evento);
      }
    } catch (e) {}
  }

  // --- Propaga o mesmo visitor_id pra links que saem pra OUTRO domínio ---
  // Sem isso, ao clicar num link pra outro site (ex: quiz -> página de
  // vendas em domínio diferente), o próximo domínio geraria um visitor_id
  // novo, e a jornada da pessoa entre os dois se perderia. Isso reaplica
  // periodicamente pra pegar links que aparecem depois (SPA, quiz builders
  // que montam a página aos poucos, etc.)
  (function propagarVisitorEntreDominios() {
    function marcarLinks() {
      var links = document.getElementsByTagName("a");
      for (var i = 0; i < links.length; i++) {
        var href = links[i].getAttribute("href");
        if (!href || href.indexOf("#") === 0 || href.toLowerCase().indexOf("javascript:") === 0) continue;
        try {
          var url = new URL(href, window.location.href);
          if (url.protocol !== "http:" && url.protocol !== "https:") continue;
          if (url.hostname === window.location.hostname) continue; // mesmo domínio: localStorage já resolve sozinho
          if (url.searchParams.get("relinq_visitor") === visitorId && url.searchParams.get("relinq_origem") === site) continue; // já marcado
          url.searchParams.set("relinq_visitor", visitorId);
          // De qual site nosso a pessoa saiu: o destino (se também tiver o
          // tracker) registra a visita como vinda deste site, mesmo que o
          // navegador não mande referrer.
          url.searchParams.set("relinq_origem", site);
          links[i].setAttribute("href", url.toString());
        } catch (e) {
          // href inválido ou relativo estranho — ignora esse link
        }
      }
    }
    marcarLinks();
    setInterval(marcarLinks, 1000);
  })();

  // --- Dispositivo (heurística simples via user-agent) ---
  function detectarDispositivo() {
    var ua = navigator.userAgent || "";
    if (/tablet|ipad/i.test(ua)) return "tablet";
    if (/mobile|android|iphone/i.test(ua)) return "mobile";
    return "desktop";
  }
  var dispositivo = detectarDispositivo();

  function pegarUtms() {
    var params = new URLSearchParams(window.location.search);
    return {
      utm_source: params.get("utm_source"),
      utm_medium: params.get("utm_medium"),
      utm_campaign: params.get("utm_campaign"),
      utm_content: params.get("utm_content"),
      utm_term: params.get("utm_term"),
    };
  }

  // --- De onde a pessoa veio (só vai junto da "visita") ---
  // O painel classifica isso em canal + fonte (Google, ChatGPT, Instagram,
  // outra LP nossa, anúncio...) — ver lib/origem.js. Aqui só coletamos:
  //   referrer:       página anterior (document.referrer)
  //   host:           domínio desta página (pra saber se é navegação interna)
  //   click_id:       ID de clique de anúncio na URL (gclid, fbclid, ttclid...)
  //   app_navegador:  navegador interno de app (Instagram, Facebook, TikTok...),
  //                   que muitas vezes abre o link SEM referrer nenhum
  //   origem_site:    ?relinq_origem= (link vindo de outro site nosso)
  var PARAMS_CLIQUE = ["gclid", "gbraid", "wbraid", "dclid", "fbclid", "msclkid", "ttclid", "li_fat_id", "twclid", "epik", "ScCid"];

  function detectarAppNavegador() {
    var ua = navigator.userAgent || "";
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

  function pegarOrigem() {
    var params = new URLSearchParams(window.location.search);
    var origem = {
      referrer: document.referrer || null,
      host: window.location.hostname,
      app_navegador: detectarAppNavegador(),
      origem_site: params.get("relinq_origem"),
    };
    for (var i = 0; i < PARAMS_CLIQUE.length; i++) {
      var valor = params.get(PARAMS_CLIQUE[i]);
      if (valor) {
        origem.click_id_tipo = PARAMS_CLIQUE[i].toLowerCase();
        origem.click_id = valor;
        break;
      }
    }
    return origem;
  }

  function enviarPayload(payload) {
    repassarAoClarity(payload.evento);
    if (navigator.sendBeacon) {
      var blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
      navigator.sendBeacon(apiUrl, blob);
    } else {
      fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(function () {
        // falha silenciosa: tracking nunca deve quebrar a LP
      });
    }
  }

  // --- Client ID do GA4 (só leitura do cookie _ga) ---
  // Em sites que também usam GTM, os eventos que vêm de lá (lead, compra)
  // chegam com o Client ID do GA4, não com o nosso visitor_id. Mandando os
  // dois juntos, o /api/track sabe que são a mesma pessoa e grava o evento
  // do GTM na jornada certa. Só lê o cookie: nada é escrito nele, e o GTM
  // não percebe nada. Vai junto uma vez por página (de novo se o cookie
  // mudar); o _ga costuma nascer depois da visita, então quem leva é o
  // próximo evento (rolagem, clique, tempo na página).
  var gaClientIdEnviado = null;
  function lerGaClientId() {
    try {
      var m = document.cookie.match(/(?:^|;\s*)_ga=GA\d+\.\d+\.(\d+\.\d+)/);
      return m ? m[1] : null;
    } catch (e) {
      return null;
    }
  }

  function montarPayload(evento, extra) {
    var payload = Object.assign(
      {
        site: site,
        evento: evento,
        pagina: window.location.pathname,
        visitor_id: visitorId,
        dispositivo: dispositivo,
      },
      pegarUtms(),
      extra || {}
    );
    var gaClientId = lerGaClientId();
    if (gaClientId && gaClientId !== gaClientIdEnviado) {
      payload.ga_client_id = gaClientId;
      gaClientIdEnviado = gaClientId;
    }
    return payload;
  }

  // --- Validação de abertura do WhatsApp ---
  // O site não sabe se a pessoa realmente mandou mensagem, mas sabe se o
  // WhatsApp ABRIU: quando o app (ou a aba do WhatsApp Web) assume a tela, a
  // página fica oculta ("visibilitychange") ou é descarregada ("pagehide").
  // Depois de cada clique em WhatsApp o tracker vigia isso:
  //   - página saiu de cena em até 3s  -> "whatsapp_aberto" (valor = ms até sair)
  //   - nada aconteceu em 3s           -> "whatsapp_nao_abriu"
  //   - saiu depois, até 15s (ex: o iPhone pergunta "Abrir no WhatsApp?" antes)
  //                                     -> "whatsapp_aberto" também; o painel conta
  //                                        por visitante, então quem abriu não vira "não abriu".
  // Clique duplo (mesmo visitante em menos de 3s) conta uma vez só. O clique
  // segue sendo registrado como "clique_whatsapp", como sempre.
  var WA_JANELA_MS = 3000;
  var WA_JANELA_TARDIA_MS = 15000;
  var WA_DUPLO_MS = 3000;
  var waUltimoClique = 0;

  function vigiarAberturaWhatsapp(extra) {
    var inicio = Date.now();
    var abriu = false;
    var tNaoAbriu = null;
    var tFim = null;

    function limpar() {
      document.removeEventListener("visibilitychange", aoMudarVisibilidade);
      window.removeEventListener("pagehide", aoSair);
      clearTimeout(tNaoAbriu);
      clearTimeout(tFim);
    }

    function marcarAberto() {
      if (abriu) return;
      abriu = true;
      limpar();
      enviarPayload(montarPayload("whatsapp_aberto", Object.assign({ valor: Date.now() - inicio }, extra)));
    }

    function aoMudarVisibilidade() {
      if (document.visibilityState === "hidden") marcarAberto();
    }

    function aoSair() {
      marcarAberto();
    }

    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    window.addEventListener("pagehide", aoSair);

    tNaoAbriu = setTimeout(function () {
      if (!abriu) enviarPayload(montarPayload("whatsapp_nao_abriu", extra));
    }, WA_JANELA_MS);

    tFim = setTimeout(limpar, WA_JANELA_TARDIA_MS);
  }

  function tratarCliqueWhatsapp(rotulo) {
    var agora = Date.now();
    if (agora - waUltimoClique < WA_DUPLO_MS) return; // clique duplo: conta uma vez só
    waUltimoClique = agora;

    var extra = rotulo ? { rotulo: rotulo } : {};
    enviarPayload(montarPayload("clique_whatsapp", extra));
    vigiarAberturaWhatsapp(extra);
  }

  function enviar(evento) {
    if (evento === "clique_whatsapp") return tratarCliqueWhatsapp(null);
    enviarPayload(montarPayload(evento));
  }

  function enviarComRotulo(evento, rotulo) {
    if (evento === "clique_whatsapp") return tratarCliqueWhatsapp(rotulo);
    enviarPayload(montarPayload(evento, { rotulo: rotulo }));
  }

  function enviarVideo(evento, videoId, valor) {
    enviarPayload(montarPayload(evento, { video_id: videoId, valor: valor }));
  }

  // Duração em segundos inteiros, ou 0 se o player ainda não sabe (ao vivo,
  // metadados não carregados). Vai no "valor" do video_play: a aba VSL usa
  // pra converter "segundo assistido" em % do vídeo.
  function duracaoInteira(segundos) {
    return segundos > 0 && isFinite(segundos) ? Math.round(segundos) : 0;
  }

  // "video_assistido": até que segundo do vídeo a pessoa chegou nesta página
  // (valor = posição mais longe, em segundos). É o que dá a retenção exata
  // da aba VSL (ex: quantos chegaram no pitch aos 14:32), em vez de só os
  // marcos de 10% do video_progress. Vai quando a página sai de cena (troca
  // de aba, fechar, ir pro checkout) e só se avançou desde o último envio:
  // quem volta e assiste mais manda de novo, e o painel fica com o maior.
  function vigiarAssistido(videoId) {
    var maisLonge = 0;
    var enviado = 0;

    function enviarSeAvancou() {
      var s = Math.floor(maisLonge);
      if (s > enviado) {
        enviado = s;
        enviarVideo("video_assistido", videoId, s);
      }
    }

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") enviarSeAvancou();
    });
    window.addEventListener("pagehide", enviarSeAvancou);

    return function registrarPosicao(segundos) {
      if (segundos > maisLonge && isFinite(segundos)) maisLonge = segundos;
    };
  }

  function enviarComValor(evento, valor) {
    enviarPayload(montarPayload(evento, { valor: valor }));
  }

  /**
   * Dispara uma etapa de um fluxo interno de várias telas dentro do PRÓPRIO
   * app (ex: o onboarding/quiz de configuração em app.relinqbeauty.com.br,
   * onde não há troca de página — só de "passo" dentro do mesmo JS).
   *
   * Convenção: use um nome de evento começando com "onboard_" (ex:
   * "onboard_servicos") — qualquer evento com esse prefixo vira uma etapa
   * do funil automaticamente na tela /onboarding do painel, na ordem em
   * que mais visitantes passaram por elas. Ao concluir o fluxo inteiro,
   * dispare "quiz_finalizado" (convenção já usada pra marcos do meio do
   * funil que não são a venda em si).
   *
   * Uso:
   *   relinqTrackPasso('onboard_servicos', {
   *     valor: 14,                                  // segundos gastos nesse passo (opcional)
   *     rotulo: 'Corte feminino, Hidratação',        // resposta curta, pra quebra no painel (opcional)
   *     respostas: { selecionados: ['Corte feminino', 'Hidratação'] }, // resposta estruturada (opcional)
   *   });
   *
   * "respostas" aceita qualquer objeto/array serializável em JSON — é o
   * jeito certo de guardar coisas como múltipla seleção, preço/duração por
   * serviço ou horário de atendimento por dia da semana, que não cabem
   * como texto curto em "rotulo". Fica guardado à parte (tabela
   * "onboarding_respostas"), sem afetar a contagem do funil.
   */
  // Gancho opcional que o onboarding (ver abaixo) usa pra enriquecer certos
  // passos antes de sair — ex: o "quiz_finalizado" ganha plano/ciclo/desfecho.
  var antesDoPasso = null;

  function enviarPasso(evento, opcoes) {
    opcoes = opcoes || {};
    if (antesDoPasso) {
      try {
        opcoes = antesDoPasso(evento, opcoes) || opcoes;
      } catch (e) {
        // enriquecer é um extra: nunca pode impedir o passo de ser registrado
      }
    }
    var extra = {};
    if (opcoes.rotulo) extra.rotulo = opcoes.rotulo;
    if (opcoes.valor !== undefined && opcoes.valor !== null) extra.valor = opcoes.valor;
    if (opcoes.respostas !== undefined && opcoes.respostas !== null) extra.respostas = opcoes.respostas;
    enviarPayload(montarPayload(evento, extra));
  }

  // --- Dados de quem se cadastra DENTRO do onboarding (leitura da própria tela) ---
  // No onboarding do app (relinq-onboarding) a conta nasce na 2ª tela, e o
  // app não manda esses dados pro tracker — então o script lê os campos da
  // tela e dispara "dados_cadastro" com { respostas: { negocio, email,
  // celular, nome_responsavel } }. Nada no app precisa mudar: ele já carrega
  // este script.
  //
  // Só lê os campos que identificam QUEM está se cadastrando, reconhecidos
  // pelo atributo autocomplete que o app já marca neles: organization
  // (negócio), email, tel (celular, com o país do seletor ao lado) e name
  // (nome de quem atende sozinha). Fica de fora, de propósito:
  //   - senha (nunca é lida);
  //   - qualquer campo sem esses autocomplete — preço, duração, busca de
  //     contatos e os dados da CLIENTE do primeiro agendamento (dado de
  //     terceiros). O celular só é lido na tela que também tem o campo de
  //     e-mail, pra não confundir com o WhatsApp da cliente.
  //
  // Dispara assim que o campo é preenchido (não só ao concluir a tela):
  // quem digita e desiste também fica registrado. O evento NÃO começa com
  // "onboard_" de propósito, pra não virar uma etapa do funil nem mexer na
  // contagem de abandono (que usa o último "onboard_*").
  //
  // Ligado só no site abaixo; outro site pode ligar com
  // data-capturar-cadastro="true" na tag do script.
  var SITES_COM_CAPTURA = ["relinq-onboarding"];
  var capturaDoOnboardingLigada =
    SITES_COM_CAPTURA.indexOf(site) !== -1 ||
    (scriptTag && scriptTag.getAttribute("data-capturar-cadastro") === "true");

  (function capturarCadastroDoOnboarding() {
    if (!capturaDoOnboardingLigada) return;
    // No funil da InLead o cadastro vem do dataLayer, não da tela (ver
    // capturarCadastroDaInlead, na ponte do dataLayer).
    if (/^(on|true|1)$/i.test(scriptTag.getAttribute("data-inlead") || "")) return;

    var dados = {};
    var temporizador = null;

    function valorDe(el) {
      return el && typeof el.value === "string" ? el.value.trim() : "";
    }

    function codigoDoPais(inputTel) {
      // O seletor de país fica na mesma caixa do campo; a opção marcada
      // traz o código no texto, ex: "🇧🇷 Brasil (+55)".
      var caixa = inputTel.closest ? inputTel.closest(".onb-phone") : null;
      var seletor = caixa ? caixa.querySelector("select") : null;
      var opcao = seletor ? seletor.options[seletor.selectedIndex] : null;
      var m = opcao ? /\(\+(\d+)\)/.exec(opcao.textContent || "") : null;
      return m ? "+" + m[1] : "";
    }

    function lerDaTela() {
      var achados = {};

      var email = document.querySelector('input[autocomplete="email"]');
      if (email) {
        var enderecoEmail = valorDe(email).toLowerCase();
        if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(enderecoEmail)) achados.email = enderecoEmail;

        var negocio = valorDe(document.querySelector('input[autocomplete="organization"]'));
        if (negocio.length >= 2) achados.negocio = negocio;

        var tel = document.querySelector('input[autocomplete="tel"]');
        var digitos = valorDe(tel).replace(/\D+/g, "");
        if (tel && digitos.length >= 8) achados.celular = codigoDoPais(tel) + digitos;
      }

      var nome = valorDe(document.querySelector('input[autocomplete="name"]'));
      if (nome.length >= 2) achados.nome_responsavel = nome;

      return achados;
    }

    // Só envia o que mudou desde o último envio (cada tela relê os mesmos
    // campos várias vezes: blur, clique, pausa na digitação).
    function enviarSeMudou() {
      clearTimeout(temporizador);
      var achados = lerDaTela();
      var mudou = false;
      Object.keys(achados).forEach(function (chave) {
        if (dados[chave] !== achados[chave]) {
          dados[chave] = achados[chave];
          mudou = true;
        }
      });
      if (!mudou) return;
      enviarPayload(montarPayload("dados_cadastro", { respostas: Object.assign({}, dados) }));
    }

    document.addEventListener("change", enviarSeMudou, true);
    document.addEventListener("focusout", enviarSeMudou, true);
    // Clique em qualquer lugar (ex: "Continuar") roda ANTES do app avançar de
    // tela — captura a fase de captura do documento — e cobre o iOS, onde
    // tocar num botão nem sempre tira o foco do campo.
    document.addEventListener("click", enviarSeMudou, true);
    // Pausa na digitação / preenchimento automático do navegador.
    document.addEventListener(
      "input",
      function () {
        clearTimeout(temporizador);
        temporizador = setTimeout(enviarSeMudou, 1500);
      },
      true
    );
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") enviarSeMudou();
    });
    window.addEventListener("pagehide", enviarSeMudou);
  })();

  // --- Telas do onboarding que o app não reporta + desfecho do plano ---
  // O app dispara um "onboard_*" ao concluir cada tela, mas deixa de fora a
  // identificação (onde a conta nasce), o modo de trabalho e a agenda de
  // contatos — e a tela de planos termina só com "quiz_finalizado", sem dizer
  // qual plano nem se a pessoa pagou. Pra fechar o funil até o fim sem mexer
  // no app, o tracker usa o rascunho que o próprio app guarda no navegador
  // (localStorage "relinq:onboarding:draft": tela atual, plano, ciclo, equipe).
  // É só leitura, e se o rascunho não existir ou mudar de formato nada quebra:
  // essas telas só deixam de aparecer.
  //
  //   1) Ao SAIR (pra frente) de identificação, modo de trabalho ou contatos,
  //      dispara onboard_identificacao / onboard_modo_trabalho / onboard_contatos
  //      — assim quem abandona logo depois aparece no ponto certo do funil.
  //   2) No "quiz_finalizado" (fim do fluxo), dispara onboard_plano e anexa ao
  //      quiz_finalizado o desfecho: resultado "free" ou "pago", plano, ciclo,
  //      forma de pagamento (cartão/PIX) e tamanho da equipe.
  //
  // "Pago": o app só conclui o fluxo pelo caminho do pagamento DEPOIS que o
  // Mercado Pago aprova (cartão na hora, PIX quando cai) — por isso o rótulo
  // "Foi pro pagamento" dele é lido aqui como pagamento aprovado. Quem escolhe
  // um plano e desiste no meio do pagamento não gera desfecho nenhum.
  (function acompanharTelasDoOnboarding() {
    if (!capturaDoOnboardingLigada) return;

    var CHAVE_RASCUNHO = "relinq:onboarding:draft";
    var CHAVE_ENVIADOS = "relinq_onb_enviados";
    var ORDEM_DAS_TELAS = [
      "welcome", "identity", "work_mode", "area", "services", "service_prices",
      "business", "contacts", "first_appointment", "source", "plan",
    ];

    // Eventos das telas que o app não reporta. Só dispara na saída pra frente.
    var EVENTO_DA_TELA = {
      identity: function () {
        return ["onboard_identificacao", {}];
      },
      work_mode: function (rascunho) {
        var rotulo = rascunho.workMode === "team" ? "Com equipe" : rascunho.workMode === "solo" ? "Sozinha" : null;
        var opcoes = { respostas: { modo: rascunho.workMode || null, equipe: Number(rascunho.teamSize) || null } };
        if (rotulo) opcoes.rotulo = rotulo;
        return ["onboard_modo_trabalho", opcoes];
      },
      contacts: function () {
        return ["onboard_contatos", {}];
      },
    };

    var enviados = {};
    try {
      enviados = JSON.parse(localStorage.getItem(CHAVE_ENVIADOS)) || {};
    } catch (e) {}

    function guardarEnviados() {
      try {
        localStorage.setItem(CHAVE_ENVIADOS, JSON.stringify(enviados));
      } catch (e) {}
    }

    function lerRascunho() {
      try {
        return JSON.parse(localStorage.getItem(CHAVE_RASCUNHO)) || {};
      } catch (e) {
        return {};
      }
    }

    var telaAtual = null;
    var telaVista = null;
    var entrouEm = Date.now();

    function segundosNaTela() {
      return Math.round((Date.now() - entrouEm) / 1000);
    }

    // Número de sequência das telas abertas: só cresce, mesmo entre recargas.
    // É o que diz qual foi a ÚLTIMA tela aberta — o horário do banco tem
    // resolução de 1 segundo e os envios podem chegar fora de ordem. Parte do
    // relógio (em segundos) pra continuar crescendo mesmo sem localStorage.
    var CHAVE_SEQUENCIA = "relinq_onb_seq";
    function proximaSequencia() {
      var ultima = 0;
      try {
        ultima = parseInt(localStorage.getItem(CHAVE_SEQUENCIA), 10) || 0;
      } catch (e) {}
      var seq = Math.max(ultima + 1, Math.floor(Date.now() / 1000));
      try {
        localStorage.setItem(CHAVE_SEQUENCIA, String(seq));
      } catch (e) {}
      return seq;
    }

    // Tela em que a pessoa ESTÁ agora. A escolha do plano tem duas fases na
    // mesma tela do app; a de pagamento (formas de pagamento visíveis) conta
    // à parte, pra separar quem desistiu de escolher de quem desistiu de pagar.
    function telaEfetiva(rascunho) {
      var tela = rascunho.stepId;
      if (!tela) return null;
      if (tela === "plan" && document.querySelector(".onb-methods")) return "plan_payment";
      return tela;
    }

    function verificarTela() {
      var rascunho = lerRascunho();

      // Toda tela aberta vira um registro — é ele que diz ONDE a pessoa
      // parou (a última tela aberta de quem não finalizou).
      var efetiva = telaEfetiva(rascunho);
      if (efetiva && efetiva !== telaVista) {
        telaVista = efetiva;
        enviarPayload(montarPayload("tela_onboarding", { rotulo: efetiva, valor: proximaSequencia() }));
      }

      var tela = rascunho.stepId;
      if (!tela || tela === telaAtual) return;

      var anterior = telaAtual;
      var segundos = segundosNaTela();
      telaAtual = tela;
      entrouEm = Date.now();

      // Primeira leitura: só aprende onde a pessoa está.
      if (!anterior) return;

      var avancou = ORDEM_DAS_TELAS.indexOf(tela) > ORDEM_DAS_TELAS.indexOf(anterior) && ORDEM_DAS_TELAS.indexOf(anterior) !== -1;
      if (!avancou || !EVENTO_DA_TELA[anterior] || enviados[anterior]) return;
      // Sem conta criada, a tela de identificação não foi concluída (ex: foi
      // pro login) — não conta como passo feito.
      if (anterior === "identity" && !rascunho.accountCreated) return;

      var evento = EVENTO_DA_TELA[anterior](rascunho);
      enviados[anterior] = 1;
      guardarEnviados();
      evento[1].valor = segundos;
      enviarPayload(montarPayload(evento[0], evento[1]));
    }

    setInterval(verificarTela, 500);
    verificarTela();

    function formaDePagamentoNaTela() {
      var el = document.querySelector(".onb-method--on .onb-method__name");
      var texto = el ? el.textContent || "" : "";
      if (/pix/i.test(texto)) return "PIX";
      if (/cart/i.test(texto)) return "Cartão";
      return null;
    }

    antesDoPasso = function (evento, opcoes) {
      if (evento === "onboard_plano") {
        enviados.plano = 1;
        guardarEnviados();
        return opcoes;
      }
      if (evento !== "quiz_finalizado") return opcoes;

      var rascunho = lerRascunho();
      var pago = /pagamento/i.test(opcoes.rotulo || "");
      // No Free, o plano do rascunho é só o que ela estava olhando na vitrine.
      var plano = pago ? rascunho.planId || null : "FREE";
      var ciclo = pago ? rascunho.billingCycle || null : null;

      var desfecho = {
        resultado: pago ? "pago" : "free",
        plano: plano,
        ciclo: ciclo,
        forma_pagamento: pago ? formaDePagamentoNaTela() : null,
        equipe: Number(rascunho.teamSize) || null,
      };

      // Se o app não mandou o passo do plano (o normal), manda agora.
      if (!enviados.plano) {
        enviarPayload(
          montarPayload("onboard_plano", {
            rotulo: pago ? (plano || "—") + (ciclo ? " (" + ciclo + ")" : "") : "FREE",
            valor: segundosNaTela(),
            respostas: desfecho,
          })
        );
      }

      // Fim do fluxo: zera, pro próximo onboarding feito neste mesmo navegador.
      enviados = {};
      guardarEnviados();

      return Object.assign({}, opcoes, { respostas: desfecho });
    };
  })();

  // --- Auto-detecção de CTAs (sem precisar de onclick="relinqTrack(...)") ---
  // Detecta destinos conhecidos (WhatsApp, tel, mailto, lojas de app, redes
  // sociais) e qualquer link/botão cuja classe pareça um CTA (cta/btn/pricing).
  // Elementos que já têm onclick="relinqTrack(...)" manual são ignorados aqui,
  // pra não disparar o evento em dobro.
  //
  // ROTULAGEM: quando o elemento clicado (ou um ancestral próximo) tem o
  // atributo data-plano="Essential", isso vira o "rotulo" do evento — o
  // tipo_evento continua o mesmo (ex: clique_whatsapp), então a contagem
  // agregada não muda, mas agora dá pra ver a quebra por botão no painel.
  // Se a página tiver um seletor de período de cobrança com a classe
  // "cycle-btn" e "active" no botão selecionado (ex: <button class="cycle-btn
  // active" data-cycle="anual">), esse período entra junto no rótulo.
  (function autoTrackCtas() {
    function destinoConhecido(href) {
      if (!href) return null;
      var h = href.toLowerCase();
      if (h.indexOf("wa.me") !== -1 || h.indexOf("api.whatsapp.com") !== -1 || h.indexOf("whatsapp:") === 0)
        return "clique_whatsapp";
      if (h.indexOf("tel:") === 0) return "clique_telefone";
      if (h.indexOf("mailto:") === 0) return "clique_email";
      if (h.indexOf("apps.apple.com") !== -1) return "clique_app_store";
      if (h.indexOf("play.google.com") !== -1) return "clique_google_play";
      if (h.indexOf("instagram.com") !== -1) return "clique_instagram";
      if (h.indexOf("facebook.com") !== -1) return "clique_facebook";
      if (h.indexOf("linkedin.com") !== -1) return "clique_linkedin";
      if (h.indexOf("tiktok.com") !== -1) return "clique_tiktok";
      return null;
    }

    function pareceCta(el) {
      var cls = (el.className && el.className.toString()) || "";
      return /\b(cta|btn|button|pricing)\b/i.test(cls);
    }

    function slugify(texto) {
      return texto
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 40);
    }

    function nomeDoEvento(el, destino) {
      if (destino) return destino;
      var texto = (el.textContent || "").trim();
      var slug = texto ? slugify(texto) : "";
      return slug ? "clique_cta_" + slug : "clique_cta";
    }

    function comCiclo(rotulo) {
      // Se a página tiver um seletor de período de cobrança (padrão comum:
      // botão com classe "cycle-btn" e "active" quando selecionado), esse
      // período entra junto no rótulo automaticamente. Se a LP não tiver
      // esse padrão, isso simplesmente não encontra nada e é ignorado.
      var cicloAtivo = document.querySelector(".cycle-btn.active[data-cycle]");
      var ciclo = cicloAtivo ? cicloAtivo.getAttribute("data-cycle") : null;
      return ciclo ? rotulo + " (" + ciclo + ")" : rotulo;
    }

    // Descobre automaticamente qual "card" ou bloco o botão pertence, sem
    // precisar de nenhuma marcação manual no HTML da LP — funciona em
    // qualquer LP com o padrão comum de "card com título + botão".
    //
    // Sobe pelos elementos-pai a partir do botão clicado. A cada nível,
    // olha se aquele container tem só ESSE botão dentro dele (não vários) —
    // se tiver mais de um link/botão, já passou do "card" e entrou numa
    // seção que lista vários CTAs juntos (ex: a fileira inteira de planos),
    // então para a busca ali, pra não pegar um título errado. Dentro do
    // nível certo, usa o texto do primeiro título (h1–h6) que encontrar
    // como rótulo — normalmente é o nome do plano/produto daquele card.
    //
    // Continua aceitando um data-plano="..." manual no HTML como forma de
    // corrigir um caso específico, mas isso deixou de ser necessário.
    function pegarRotulo(el) {
      var comPlanoManual = el.closest ? el.closest("[data-plano]") : null;
      if (comPlanoManual) {
        return comCiclo(comPlanoManual.getAttribute("data-plano"));
      }

      var atual = el.parentElement;
      var nivel = 0;

      while (atual && nivel < 6) {
        var interativosDentro = atual.querySelectorAll("a[href], button").length;
        if (interativosDentro > 1) break; // container amplo demais — não é mais um card específico

        var titulo = atual.querySelector("h1, h2, h3, h4, h5, h6");
        if (titulo && titulo.textContent.trim()) {
          return comCiclo(titulo.textContent.trim());
        }

        atual = atual.parentElement;
        nivel++;
      }

      // Não achou nenhum card com título por perto — usa o próprio texto
      // do botão/link como rótulo (ex: "Falar com especialista"), que já
      // é bem mais útil do que ficar sem identificação nenhuma.
      var textoBotao = (el.textContent || "").trim();
      if (textoBotao) {
        return comCiclo(textoBotao.length > 60 ? textoBotao.slice(0, 60) + "…" : textoBotao);
      }

      // Botão só com ícone, sem texto nenhum (ex: o WhatsApp flutuante) —
      // tenta o aria-label ou title, que costumam existir justamente pra
      // descrever o que é o botão pra quem usa leitor de tela.
      var rotuloAcessivel = el.getAttribute("aria-label") || el.getAttribute("title");
      if (rotuloAcessivel && rotuloAcessivel.trim()) {
        return comCiclo(rotuloAcessivel.trim());
      }

      // Último recurso: identifica pelo destino do link (ex: o próprio
      // número/endereço de WhatsApp), melhor do que não saber nada.
      var href = el.getAttribute("href");
      if (href) {
        return comCiclo(href.length > 60 ? href.slice(0, 60) + "…" : href);
      }

      return null;
    }

    function jaTemTrackingManual(el) {
      var onclick = el.getAttribute("onclick") || "";
      return onclick.indexOf("relinqTrack(") !== -1;
    }

    function elegivel(el) {
      if (el.tagName !== "A" && el.tagName !== "BUTTON") return false;
      if (jaTemTrackingManual(el)) return false;
      if (el.dataset.relinqBound) return false;
      var href = el.getAttribute("href");
      return !!destinoConhecido(href) || pareceCta(el);
    }

    function ligar(el) {
      el.dataset.relinqBound = "1";
      var destino = destinoConhecido(el.getAttribute("href"));
      var evento = nomeDoEvento(el, destino);
      el.addEventListener("click", function () {
        var rotulo = pegarRotulo(el);
        if (rotulo) {
          enviarComRotulo(evento, rotulo);
        } else {
          enviar(evento);
        }
      });
    }

    function escanear(raiz) {
      var root = raiz || document;
      if (!root.querySelectorAll) return;
      root.querySelectorAll("a, button").forEach(function (el) {
        if (elegivel(el)) ligar(el);
      });
    }

    function iniciar() {
      escanear();
      var observer = new MutationObserver(function (mutations) {
        mutations.forEach(function (m) {
          m.addedNodes.forEach(function (node) {
            if (node.nodeType !== 1) return;
            escanear(node);
          });
        });
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", iniciar);
    } else {
      iniciar();
    }
  })();

  // --- Auto-detecção de vídeo do YouTube (iframe já presente ou criado
  // depois, como em facades que só carregam o player ao clicar) ---
  (function autoTrackYoutube() {
    var apiCarregando = false;

    function carregarApiEntao(callback) {
      if (window.YT && window.YT.Player) {
        callback();
        return;
      }
      var anterior = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = function () {
        if (typeof anterior === "function") anterior();
        callback();
      };
      if (!apiCarregando && !document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        apiCarregando = true;
        var s = document.createElement("script");
        s.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(s);
      }
    }

    function garantirEnableJsApi(iframe) {
      try {
        var url = new URL(iframe.src, window.location.href);
        if (!url.searchParams.has("enablejsapi")) {
          url.searchParams.set("enablejsapi", "1");
          iframe.src = url.toString();
        }
      } catch (e) {}
    }

    var contadorVideos = 0;

    function ligarVideo(iframe) {
      if (iframe.dataset.relinqYt) return;
      iframe.dataset.relinqYt = "1";
      garantirEnableJsApi(iframe);

      var idPadrao = "video_" + ++contadorVideos;

      carregarApiEntao(function () {
        var marcosDisparados = {};
        var tick = null;
        var jaTocou = false;
        var registrarPosicao = null;

        function videoId(player) {
          try {
            return player.getVideoData().video_id || idPadrao;
          } catch (e) {
            return idPadrao;
          }
        }

        function pararProgresso() {
          if (tick) {
            clearInterval(tick);
            tick = null;
          }
        }

        new YT.Player(iframe, {
          events: {
            onStateChange: function (e) {
              var id = videoId(e.target);
              if (e.data === YT.PlayerState.PLAYING) {
                if (!jaTocou) {
                  jaTocou = true;
                  registrarPosicao = vigiarAssistido(id);
                  enviarVideo("video_play", id, duracaoInteira(e.target.getDuration()));
                }
                marcosDisparados = {};
                pararProgresso();
                tick = setInterval(function () {
                  if (!e.target.getDuration) return;
                  var dur = e.target.getDuration();
                  if (dur > 0) {
                    registrarPosicao(e.target.getCurrentTime());
                    var percentual = Math.floor((e.target.getCurrentTime() / dur) * 100);
                    var marco = Math.floor(percentual / 10) * 10;
                    if (marco > 0 && marco <= 100 && !marcosDisparados[marco]) {
                      marcosDisparados[marco] = true;
                      enviarVideo("video_progress", id, marco);
                    }
                  }
                }, 1000);
              } else if (e.data === YT.PlayerState.PAUSED) {
                pararProgresso();
                enviarVideo("video_pause", id, Math.floor(e.target.getCurrentTime()));
              } else if (e.data === YT.PlayerState.ENDED) {
                pararProgresso();
                if (registrarPosicao) registrarPosicao(e.target.getDuration());
                enviarVideo("video_complete", id, Math.floor(e.target.getDuration()));
              }
            },
          },
        });
      });
    }

    function escanear(raiz) {
      var root = raiz || document;
      if (!root.querySelectorAll) return;
      root
        .querySelectorAll('iframe[src*="youtube.com"], iframe[src*="youtube-nocookie.com"]')
        .forEach(ligarVideo);
    }

    function iniciar() {
      escanear();
      var observer = new MutationObserver(function (mutations) {
        mutations.forEach(function (m) {
          m.addedNodes.forEach(function (node) {
            if (node.nodeType !== 1) return;
            if (node.tagName === "IFRAME") escanear(node.parentNode || document);
            else escanear(node);
          });
        });
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", iniciar);
    } else {
      iniciar();
    }
  })();

  // --- Profundidade de rolagem (25%, 50%, 75%, 100%) ---
  (function rastrearScroll() {
    var marcosDisparados = {};

    function checar() {
      var alturaTotal = document.documentElement.scrollHeight - window.innerHeight;
      if (alturaTotal <= 0) return;

      var percentual = Math.min(100, Math.round(((window.scrollY || window.pageYOffset) / alturaTotal) * 100));
      var marco = Math.floor(percentual / 25) * 25; // 0, 25, 50, 75, 100

      if (marco > 0 && !marcosDisparados[marco]) {
        marcosDisparados[marco] = true;
        enviarComValor("scroll_profundidade", marco);
      }
    }

    window.addEventListener("scroll", throttle(checar, 500));
  })();

  function throttle(fn, espera) {
    var ultimaExecucao = 0;
    return function () {
      var agora = Date.now();
      if (agora - ultimaExecucao >= espera) {
        ultimaExecucao = agora;
        fn();
      }
    };
  }

  // --- Tempo na página (enviado quando o usuário sai ou troca de aba) ---
  (function rastrearTempoNaPagina() {
    var inicio = Date.now();
    var jaEnviado = false;

    function enviarTempo() {
      if (jaEnviado) return;
      jaEnviado = true;
      var segundos = Math.round((Date.now() - inicio) / 1000);
      enviarComValor("tempo_pagina", segundos);
    }

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") enviarTempo();
    });
    window.addEventListener("pagehide", enviarTempo);
  })();

  /**
   * Conecta o tracker a um elemento <video> (a VSL hospedada na LP) e passa
   * a rastrear automaticamente: play, marcos de progresso a cada 10%,
   * pausa (com segundos assistidos) e conclusão.
   *
   * Uso na LP:
   *   <video id="vsl" src="video.mp4" controls></video>
   *   <script>
   *     relinqTrackVideo(document.getElementById('vsl'), 'vsl-principal');
   *   </script>
   */
  // opcoes.somenteComSom: ignora o vídeo enquanto ele toca sem som. Pra VSL
  // que começa com uma prévia muda em loop e só "começa de verdade" quando a
  // pessoa clica pra ouvir: sem isso, todo visitante contaria como play e a
  // prévia em loop passaria por todos os marcos, falseando a retenção. O play
  // é contado quando o vídeo toca com som pela primeira vez (mesmo que ele já
  // estivesse rodando mudo, caso em que o navegador não dispara "play").
  function relinqTrackVideo(videoEl, videoId, opcoes) {
    if (!videoEl) {
      console.warn("[Relinq Tracker] elemento de vídeo não encontrado.");
      return;
    }

    var id = videoId || videoEl.id || "video";
    var somenteComSom = !!(opcoes && opcoes.somenteComSom);
    var jaTocou = false;
    var marcosDisparados = {};
    var registrarPosicao = vigiarAssistido(id);

    function contaAgora() {
      return !somenteComSom || !videoEl.muted;
    }

    function registrarPlay() {
      if (!jaTocou && contaAgora()) {
        jaTocou = true;
        enviarVideo("video_play", id, duracaoInteira(videoEl.duration));
      }
    }

    videoEl.addEventListener("play", registrarPlay);

    videoEl.addEventListener("timeupdate", function () {
      if (!videoEl.duration || !contaAgora()) return;
      if (!videoEl.paused) registrarPlay();
      if (jaTocou) registrarPosicao(videoEl.currentTime);

      var percentual = Math.floor((videoEl.currentTime / videoEl.duration) * 100);
      var marco = Math.floor(percentual / 10) * 10;

      if (marco > 0 && marco <= 100 && !marcosDisparados[marco]) {
        marcosDisparados[marco] = true;
        enviarVideo("video_progress", id, marco);
      }
    });

    videoEl.addEventListener("pause", function () {
      if (videoEl.ended || !contaAgora() || !jaTocou) return;
      enviarVideo("video_pause", id, Math.floor(videoEl.currentTime));
    });

    videoEl.addEventListener("ended", function () {
      if (!contaAgora() || !jaTocou) return;
      enviarVideo("video_complete", id, Math.floor(videoEl.duration));
    });
  }

  // --- Mensagem de sucesso de formulário -> evento (sem mexer no código da LP) ---
  // Muitos formulários (ex: o da LP do evento) escondem o form e mostram
  // uma caixa de "sucesso" só DEPOIS que o servidor confirmou o envio. Esse
  // momento é exatamente quando o card/lead foi criado, então o tracker
  // observa essa caixa e dispara o evento quando ela passa de escondida pra
  // visível — a LP não precisa chamar relinqTrack().
  //
  // Vale para qualquer elemento que comece escondido (atributo "hidden",
  // display:none ou uma classe) e apareça no sucesso. Dispara no máximo uma
  // vez por carregamento de página, e só na transição escondida -> visível
  // (uma caixa que já estava visível ao abrir a página não dispara nada).
  //
  // Fontes de configuração:
  //  1) SUCESSOS_CONHECIDOS (abaixo) — LPs já mapeadas, ativas sem nenhum
  //     atributo extra no <script>. Se a página não tiver o elemento, nada
  //     acontece.
  //  2) Atributos no próprio <script> de instalação, pra LPs novas:
  //       <script src=".../tracker.js" data-site="slug"
  //               data-sucesso="#minha-caixa-de-sucesso"
  //               data-sucesso-evento="lead_capturado"></script>
  //     (data-sucesso-evento é opcional; o padrão é "card_criado".)
  var SUCESSOS_CONHECIDOS = [
    { seletor: "#reg-success", evento: "card_criado" }, // LP do evento (Relinq Beauty)
  ];

  function observarSucesso(seletor, nomeEvento) {
    var jaDisparou = false;
    var visivelAntes = null;

    function visivel(el) {
      // Considera "hidden", display:none e ancestrais escondidos.
      return el.getClientRects().length > 0;
    }

    function checar(el) {
      var agora = visivel(el);
      if (visivelAntes === false && agora && !jaDisparou) {
        jaDisparou = true;
        enviar(nomeEvento);
      }
      visivelAntes = agora;
    }

    function ligar(el) {
      visivelAntes = visivel(el);
      if (typeof MutationObserver === "undefined") return;
      var obs = new MutationObserver(function () {
        checar(el);
      });
      // Observa o elemento e seus ancestrais (só atributos, sem subtree) pra
      // pegar tanto "hidden" no próprio elemento quanto num container.
      for (var no = el; no && no !== document.documentElement; no = no.parentElement) {
        obs.observe(no, { attributes: true, attributeFilter: ["hidden", "style", "class"] });
      }
    }

    function procurar() {
      var el = document.querySelector(seletor);
      if (el) ligar(el);
    }

    try {
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", procurar);
      } else {
        procurar();
      }
    } catch (e) {
      // seletor inválido ou erro de DOM: falha silenciosa, tracking nunca quebra a LP
    }
  }

  (function iniciarSucessos() {
    var lista = SUCESSOS_CONHECIDOS.slice();
    var seletorAttr = scriptTag ? scriptTag.getAttribute("data-sucesso") : null;
    if (seletorAttr) {
      lista.push({
        seletor: seletorAttr,
        evento: scriptTag.getAttribute("data-sucesso-evento") || "card_criado",
      });
    }
    lista.forEach(function (item) {
      observarSucesso(item.seletor, item.evento);
    });
  })();

  // Expõe funções globais pra disparar eventos manuais no HTML da LP
  window.relinqTrack = enviar;
  window.relinqTrackVideo = relinqTrackVideo;
  window.relinqTrackPasso = enviarPasso;

  // --- Evento automático via parâmetro na URL ---
  // Útil pra ferramentas de terceiros (quiz builders, checkout, etc.) onde
  // você não tem acesso ao código da página, mas consegue configurar pra
  // onde ela redireciona depois de uma ação (ex: "página de obrigado" após
  // capturar um lead). Configurando essa página de destino com
  // ?relinq_evento=conversao (ou qualquer nome de evento) na URL, o evento
  // é disparado sozinho ao carregar, sem precisar de nenhum código extra.
  // Também aceita ?relinq_rotulo=algo pra rotular esse evento.
  (function eventoViaUrl() {
    var params = new URLSearchParams(window.location.search);
    var evento = params.get("relinq_evento");
    if (!evento) return;
    var rotulo = params.get("relinq_rotulo");
    if (rotulo) {
      enviarComRotulo(evento, rotulo);
    } else {
      enviar(evento);
    }
  })();

  // --- Ponte com o dataLayer (Google Tag Manager) ---
  // Útil pra ferramentas de terceiros que já empurram eventos estruturados
  // pro dataLayer (ex: quiz builders como a InLead, que costumam disparar
  // algo tipo {event: 'quiz_question_answered', question: '...', answer: '...'}
  // a cada resposta). Sem precisar saber o formato exato de antemão, isso
  // escuta TODO evento que chega no dataLayer e replica pro Relinq Tracker
  // automaticamente — tanto os que já estavam lá quando essa página carregou
  // quanto os que chegarem depois.
  //
  // Nome do evento no painel: "quiz_" + o nome do evento original (ex:
  // dataLayer manda "question_answered" -> vira "quiz_question_answered").
  //
  // Tenta também achar um rótulo e um valor numérico dentro do objeto do
  // evento, olhando por nomes de campo comuns (funciona com qualquer
  // ferramenta que siga essa convenção, não só a InLead):
  //   rótulo: quiz_question, question, pergunta, answer, resposta, label, title
  //   valor:  percent, progress, value  (quando forem número)
  //
  // Em site que usa GTM (ex: Relinq Sales), desligue com data-datalayer="off"
  // no <script>: lá o GTM já manda os eventos dele pro painel pelo
  // server-side, e a ponte contaria tudo em dobro. Desligada, o tracker nem
  // encosta no dataLayer — o GTM (e o que ele manda pra Meta) fica
  // exatamente como estava.
  (function ponteDataLayer() {
    var opcao = (scriptTag.getAttribute("data-datalayer") || "").toLowerCase();
    if (opcao === "off" || opcao === "false" || opcao === "0") return;
    if (!window.dataLayer) window.dataLayer = [];

    function ignoravel(nomeEvento) {
      return /^gtm\.|^optimize\.|^page_view$/i.test(nomeEvento);
    }

    // --- Funil da InLead (data-inlead="on" no <script>) ---
    // A InLead empurra {event: "StepView", stepIndex, stepName, ...} a cada
    // etapa aberta. Em vez da cópia genérica ("quiz_stepview" pra todas, sem
    // dizer qual etapa), cada etapa vira uma linha do funil da aba Onboarding,
    // no mesmo formato do onboarding do app:
    //   - "tela_onboarding" (rotulo = evento da etapa, valor = sequência) a
    //     cada etapa aberta: diz quantos chegaram e onde cada um parou;
    //   - "onboard_NN_nome_da_etapa" quando a pessoa AVANÇA pra uma etapa
    //     seguinte: marca a anterior como concluída (valor = segundos nela).
    // O lead (conclusão) NÃO sai daqui: vem do "generate_lead" do GTM, o
    // mesmo que vai pra Meta, traduzido pra "quiz_finalizado" no servidor.
    // Do "content" (as respostas), só os dados de quem preenche, e só com
    // data-capturar-cadastro="true" — ver capturarCadastroDaInlead.
    // Com o modo ligado, o resto do dataLayer não é copiado.
    var modoInlead = /^(on|true|1)$/i.test(scriptTag.getAttribute("data-inlead") || "");
    var etapaAtual = null; // { indice, evento, desde }
    var etapasConcluidas = {};
    var CHAVE_SEQ_INLEAD = "relinq_inlead_seq";

    function sequenciaInlead() {
      var ultima = 0;
      try {
        ultima = parseInt(localStorage.getItem(CHAVE_SEQ_INLEAD), 10) || 0;
      } catch (e) {}
      var seq = Math.max(ultima + 1, Math.floor(Date.now() / 1000));
      try {
        localStorage.setItem(CHAVE_SEQ_INLEAD, String(seq));
      } catch (e) {}
      return seq;
    }

    // "Qual o tamanho do seu time?" na etapa 3 -> "onboard_03_qual_o_tamanho_do_seu_time"
    // (cabe nos 50 caracteres da coluna tipo_evento).
    function eventoDaEtapa(indice, nome) {
      var numero = (indice < 10 ? "0" : "") + indice;
      var texto = String(nome || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      // Corta na última palavra inteira que cabe.
      if (texto.length > 38) texto = texto.slice(0, 39).replace(/_[^_]*$/, "");
      return "onboard_" + numero + (texto ? "_" + texto : "");
    }

    // --- Cadastro de quem preenche o funil (data-capturar-cadastro="true") ---
    // A InLead manda em "content" tudo o que a pessoa respondeu até ali. Daqui
    // sai SÓ o que identifica quem preenche, pelo nome do campo no funil:
    //   email            -> qualquer valor com cara de e-mail
    //   celular          -> campo com tel/fone/phone/cel/whats/zap no nome
    //   nome_responsavel -> campo com nome/name no nome (que não seja empresa)
    //   negocio          -> campo com empresa/negocio/company/loja/fantasia/razao
    // As outras respostas do quiz não são enviadas. Vai como "dados_cadastro",
    // o mesmo do onboarding do app: card Cadastro e lista de pessoas da
    // Jornada. Dispara assim que o campo aparece preenchido (a etapa seguinte
    // já traz), então quem preenche e desiste antes do fim também fica.
    var cadastroInlead = {};

    function semAcento(texto) {
      return String(texto).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    }

    function celularNormalizado(valor) {
      var texto = String(valor);
      var digitos = texto.replace(/\D+/g, "");
      if (digitos.length < 10 || digitos.length > 15) return null;
      if (texto.trim().charAt(0) === "+") return "+" + digitos;
      if (digitos.length <= 11) return "+55" + digitos; // DDD + número, sem país
      return "+" + digitos;
    }

    function capturarCadastroDaInlead(conteudo) {
      var achados = {};
      function olhar(chave, valor) {
        if (valor && typeof valor === "object" && !Array.isArray(valor)) {
          Object.keys(valor).forEach(function (k) { olhar(chave + "." + k, valor[k]); });
          return;
        }
        if (typeof valor !== "string" && typeof valor !== "number") return;
        var texto = String(valor).trim();
        if (texto.length < 2 || texto.length > 150) return;
        var nomeCampo = semAcento(chave);
        if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(texto)) {
          if (!achados.email) achados.email = texto.toLowerCase();
          return;
        }
        if (/(tel|fone|phone|cel|whats|zap)/.test(nomeCampo)) {
          var cel = celularNormalizado(texto);
          if (cel && !achados.celular) achados.celular = cel;
          return;
        }
        if (/(empresa|negocio|company|loja|fantasia|razao)/.test(nomeCampo)) {
          if (!achados.negocio) achados.negocio = texto;
          return;
        }
        if (/(nome|name)/.test(nomeCampo) && !/^\d+$/.test(texto)) {
          if (!achados.nome_responsavel) achados.nome_responsavel = texto;
        }
      }
      Object.keys(conteudo).forEach(function (k) { olhar(k, conteudo[k]); });

      var mudou = false;
      Object.keys(achados).forEach(function (chave) {
        if (cadastroInlead[chave] !== achados[chave]) {
          cadastroInlead[chave] = achados[chave];
          mudou = true;
        }
      });
      if (mudou) {
        enviarPayload(montarPayload("dados_cadastro", { respostas: Object.assign({}, cadastroInlead) }));
      }
    }

    function processarInlead(item) {
      if (capturaDoOnboardingLigada && item.content && typeof item.content === "object") {
        try {
          capturarCadastroDaInlead(item.content);
        } catch (e) {}
      }
      if (item.event !== "StepView") return;
      var indice = parseInt(item.stepIndex, 10);
      if (!indice || indice < 1) return;
      var evento = eventoDaEtapa(indice, item.stepName);
      if (etapaAtual && etapaAtual.evento === evento) return; // mesma etapa de novo

      // Avançou: a etapa anterior foi concluída (uma vez só por página).
      if (etapaAtual && indice > etapaAtual.indice && !etapasConcluidas[etapaAtual.evento]) {
        etapasConcluidas[etapaAtual.evento] = true;
        var segundos = Math.min(3600, Math.round((Date.now() - etapaAtual.desde) / 1000));
        enviarPayload(montarPayload(etapaAtual.evento, { valor: segundos }));
      }

      etapaAtual = { indice: indice, evento: evento, desde: Date.now() };
      enviarPayload(montarPayload("tela_onboarding", { rotulo: evento, valor: sequenciaInlead() }));
    }

    function processar(item) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return;
      if (modoInlead) return processarInlead(item);
      var nomeEvento = item.event;
      if (!nomeEvento || ignoravel(String(nomeEvento))) return;

      var nomeFinal = "quiz_" + String(nomeEvento).toLowerCase().replace(/[^a-z0-9]+/g, "_");

      var rotulo =
        item.quiz_question || item.question || item.pergunta ||
        item.answer || item.resposta || item.label || item.title || null;

      var valor =
        typeof item.percent === "number" ? item.percent :
        typeof item.progress === "number" ? item.progress :
        typeof item.value === "number" ? item.value :
        null;

      var extra = {};
      if (rotulo) extra.rotulo = String(rotulo);
      if (valor !== null) extra.valor = valor;

      enviarPayload(montarPayload(nomeFinal, extra));
    }

    // Processa o que já estava no dataLayer antes desse script carregar
    window.dataLayer.forEach(function (item) {
      try {
        processar(item);
      } catch (e) {}
    });

    // Intercepta os próximos pushes, sem deixar de funcionar normalmente
    // pro resto do que já usa o dataLayer (GTM, GA4, etc. continuam OK)
    var pushOriginal = window.dataLayer.push;
    window.dataLayer.push = function () {
      // Erro na cópia pro tracker nunca pode impedir o push original
      // (é ele que alimenta o GTM, o GA4 e a Meta).
      for (var i = 0; i < arguments.length; i++) {
        try {
          processar(arguments[i]);
        } catch (e) {}
      }
      return pushOriginal.apply(window.dataLayer, arguments);
    };
  })();

  // Dispara pageview automaticamente ao carregar, com a origem da visita
  enviarPayload(montarPayload("visita", pegarOrigem()));
})();