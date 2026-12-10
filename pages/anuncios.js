import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import Shell from "../components/Shell";
import CartaoKpi from "../components/CartaoKpi";
import EstadoVazio from "../components/EstadoVazio";
import Esqueleto from "../components/Esqueleto";
import Ajuda from "../components/Ajuda";
import Icone from "../components/Icones";
import MudancaAnuncio, { AcoesLinha } from "../components/MudancaAnuncio";
import CampanhasPausadas from "../components/CampanhasPausadas";
import { lerPeriodoInicial, salvarPeriodo } from "../lib/filtroUrl";
import { buscarJson } from "../lib/buscarJson";
import { haQuanto } from "../lib/clarityPainel";
import { dataHora, descreverMudancaMeta, resultadoMudancaMeta } from "../lib/formatoConta";
import estilos from "../styles/anuncios.module.css";

// Parâmetros de URL pra colar em cada anúncio. Anúncio por ID (casa exato,
// mesmo se renomearem), campanha e conjunto por nome (continuam legíveis nas
// outras abas do painel), e a fonte diz se veio do Facebook ou do Instagram.
const UTM_RECOMENDADA =
  "utm_source={{site_source_name}}&utm_medium=paid&utm_campaign={{campaign.name}}&utm_term={{adset.name}}&utm_content={{ad.id}}";

const nf = new Intl.NumberFormat("pt-BR");
const nf1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function fmtN(n) {
  return n == null || !isFinite(n) ? "—" : nf.format(Math.round(n));
}
function fmtPct(n) {
  return n == null || !isFinite(n) ? "—" : nf1.format(n) + "%";
}
function div(a, b) {
  return b > 0 ? a / b : null;
}
function pct(a, b) {
  return b > 0 ? (a / b) * 100 : null;
}
function formatarData(date) {
  return date.toISOString().slice(0, 10);
}

// Hoje (AAAA-MM-DD) no relógio de quem está olhando.
function hojeLocal() {
  var d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

// Enquanto a aba está aberta num período que inclui hoje, pede à Meta os
// números de ontem e hoje a cada 2 minutos (ver DIAS_RAPIDA em lib/meta.js).
const ATUALIZACAO_RAPIDA_MS = 2 * 60 * 1000;

// "Chegaram" (visitantes ÷ cliques no link) acima de 100% quase sempre é a
// Meta ainda contando os cliques (ela atualiza o gasto na hora e os cliques
// com horas de atraso), não visitante a mais.
const TEXTO_CLIQUES_ATRASADOS =
  "Mais visitantes que cliques: a Meta ainda está contando os cliques do período (eles chegam com algumas horas de atraso; o gasto chega antes).";

function fmtChegada(l) {
  if (l.chegada != null && l.chegada > 100) return "—";
  return fmtPct(l.chegada);
}

function criarFmtDinheiro(moeda) {
  var f;
  try {
    f = new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda || "BRL" });
  } catch (e) {
    f = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  }
  return function (n) {
    return n == null || !isFinite(n) ? "—" : f.format(n);
  };
}

var STATUS = {
  ACTIVE: { rotulo: "No ar", classe: "selo-ok" },
  PAUSED: { rotulo: "Pausado", classe: "selo-neutro" },
  CAMPAIGN_PAUSED: { rotulo: "Campanha pausada", classe: "selo-neutro" },
  ADSET_PAUSED: { rotulo: "Conjunto pausado", classe: "selo-neutro" },
  ARCHIVED: { rotulo: "Arquivado", classe: "selo-neutro" },
  DELETED: { rotulo: "Excluído", classe: "selo-neutro" },
  PENDING_REVIEW: { rotulo: "Em análise", classe: "selo-alerta" },
  IN_PROCESS: { rotulo: "Processando", classe: "selo-alerta" },
  PREAPPROVED: { rotulo: "Pré-aprovado", classe: "selo-alerta" },
  DISAPPROVED: { rotulo: "Reprovado", classe: "selo-perigo" },
  WITH_ISSUES: { rotulo: "Com problemas", classe: "selo-perigo" },
  PENDING_BILLING_INFO: { rotulo: "Pagamento pendente", classe: "selo-perigo" },
};

function SeloStatus({ status }) {
  if (!status) return null;
  var s = STATUS[status] || { rotulo: status, classe: "selo-neutro" };
  return <span className={"selo-status " + s.classe}>{s.rotulo}</span>;
}

var NIVEIS = [
  { chave: "campanha", rotulo: "Campanhas" },
  { chave: "conjunto", rotulo: "Conjuntos" },
  { chave: "anuncio", rotulo: "Anúncios" },
];

var ORDENS = [
  { chave: "gasto", rotulo: "Mais investimento" },
  { chave: "conversoes", rotulo: "Mais conversões" },
  { chave: "cpa", rotulo: "Menor custo por conversão" },
  { chave: "visitantes", rotulo: "Mais visitantes" },
  { chave: "ctr", rotulo: "Maior CTR" },
];

var METRICAS = [
  "gasto",
  "impressoes",
  "cliques",
  "cliquesLink",
  "lpViews",
  "leads",
  "cadastros",
  "compras",
  "valorCompras",
  "conversas",
  "visitantes",
  "conversoes",
];

function linhaVazia(extra) {
  var l = Object.assign({ anuncios: 0, noAr: 0 }, extra);
  METRICAS.forEach(function (m) {
    l[m] = 0;
  });
  return l;
}

function somarEm(destino, origem) {
  METRICAS.forEach(function (m) {
    destino[m] += origem[m] || 0;
  });
}

// Junta os anúncios no nível pedido. Visitantes que só casaram com o
// conjunto/campanha (UTM sem o anúncio) entram nas linhas desses níveis.
function agrupar(anuncios, semAnuncio, nivel) {
  if (nivel === "anuncio") {
    return anuncios.map(function (a) {
      return Object.assign({}, a, { chave: a.id, anuncios: 1, noAr: a.ativo ? 1 : 0 });
    });
  }
  var grupos = new Map();
  function grupo(chave, a) {
    if (!grupos.has(chave)) {
      grupos.set(
        chave,
        linhaVazia(
          nivel === "campanha"
            ? {
                chave: chave,
                nome: a.campanhaNome || "(campanha sem nome)",
                status: a.campanhaStatus,
                campanhaId: a.campanhaId,
                orcDiario: a.campanhaOrcDiario,
                orcTotal: a.campanhaOrcTotal,
                conta: a.conta,
              }
            : {
                chave: chave,
                nome: a.conjuntoNome || "(conjunto sem nome)",
                status: a.conjuntoStatus,
                campanhaId: a.campanhaId,
                campanhaNome: a.campanhaNome,
                orcDiario: a.conjuntoOrcDiario,
                orcTotal: a.conjuntoOrcTotal,
                orcNaCampanha: !!(a.campanhaOrcDiario || a.campanhaOrcTotal),
                conta: a.conta,
              }
        )
      );
    }
    var g = grupos.get(chave);
    // Estado e orçamento: o primeiro anúncio que tiver (os sem estado vêm só do histórico).
    if (!g.status && (nivel === "campanha" ? a.campanhaStatus : a.conjuntoStatus)) {
      g.status = nivel === "campanha" ? a.campanhaStatus : a.conjuntoStatus;
      g.orcDiario = nivel === "campanha" ? a.campanhaOrcDiario : a.conjuntoOrcDiario;
      g.orcTotal = nivel === "campanha" ? a.campanhaOrcTotal : a.conjuntoOrcTotal;
    }
    return g;
  }
  anuncios.forEach(function (a) {
    var chave = nivel === "campanha" ? a.campanhaId || "?" : a.conjuntoId || "?";
    var g = grupo(chave, a);
    somarEm(g, a);
    g.anuncios += 1;
    if (a.ativo) g.noAr += 1;
  });
  semAnuncio.forEach(function (s) {
    var chave = nivel === "campanha" ? s.campanhaId : s.conjuntoId;
    if (!chave || !grupos.has(chave)) return;
    var g = grupos.get(chave);
    g.visitantes += s.visitantes;
    g.conversoes += s.conversoes;
    g.soPelaCampanha = (g.soPelaCampanha || 0) + s.visitantes;
  });
  return Array.from(grupos.values());
}

function derivadas(l) {
  return Object.assign(l, {
    ctr: pct(l.cliquesLink, l.impressoes),
    cpc: div(l.gasto, l.cliquesLink),
    cpm: l.impressoes > 0 ? (l.gasto / l.impressoes) * 1000 : null,
    chegada: pct(l.visitantes, l.cliquesLink),
    taxaConv: pct(l.conversoes, l.visitantes),
    cpa: div(l.gasto, l.conversoes),
  });
}

function ordenar(linhas, ordem) {
  return linhas.slice().sort(function (a, b) {
    if (ordem === "cpa") {
      var x = a.cpa == null ? Infinity : a.cpa;
      var y = b.cpa == null ? Infinity : b.cpa;
      return x - y || b.gasto - a.gasto;
    }
    return (b[ordem] || 0) - (a[ordem] || 0) || b.gasto - a.gasto;
  });
}

// "12 leads · 3 conversas" — o que a própria Meta atribui ao anúncio.
function textoMeta(l, brl) {
  var p = [];
  if (l.leads) p.push(fmtN(l.leads) + (l.leads === 1 ? " lead" : " leads"));
  if (l.cadastros) p.push(fmtN(l.cadastros) + (l.cadastros === 1 ? " cadastro" : " cadastros"));
  if (l.compras) p.push(fmtN(l.compras) + (l.compras === 1 ? " compra" : " compras") + (l.valorCompras ? " (" + brl(l.valorCompras) + ")" : ""));
  if (l.conversas) p.push(fmtN(l.conversas) + (l.conversas === 1 ? " conversa" : " conversas"));
  return p.length ? p.join(" · ") : "—";
}

function textoOrcamento(l, brl) {
  if (l.orcDiario) return brl(l.orcDiario) + "/dia";
  if (l.orcTotal) return brl(l.orcTotal) + " no total";
  if (l.orcNaCampanha) return "orçamento na campanha";
  return null;
}

function linkGerenciador(conta, nivel, id) {
  if (!conta) return "https://adsmanager.facebook.com/adsmanager/manage/campaigns";
  var base = "https://adsmanager.facebook.com/adsmanager/manage/";
  if (!id) return base + "campaigns?act=" + conta;
  if (nivel === "campanha") return base + "campaigns?act=" + conta + "&selected_campaign_ids=" + id;
  if (nivel === "conjunto") return base + "adsets?act=" + conta + "&selected_adset_ids=" + id;
  return base + "ads?act=" + conta + "&selected_ad_ids=" + id;
}

function BlocoUtm() {
  const [copiado, setCopiado] = useState(false);
  function copiar() {
    try {
      navigator.clipboard.writeText(UTM_RECOMENDADA).then(function () {
        setCopiado(true);
        setTimeout(function () {
          setCopiado(false);
        }, 2000);
      });
    } catch (e) {}
  }
  return (
    <div className={estilos.utm}>
      <code>{UTM_RECOMENDADA}</code>
      <button type="button" className="btn-atalho" onClick={copiar}>
        <Icone nome={copiado ? "check" : "copiar"} tamanho={14} /> {copiado ? "Copiado" : "Copiar"}
      </button>
    </div>
  );
}

export default function Anuncios() {
  const router = useRouter();
  const [dataInicio, setDataInicio] = useState(formatarData(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000)));
  const [dataFim, setDataFim] = useState(formatarData(new Date()));
  const [conta, setConta] = useState("");
  const [conversao, setConversao] = useState("");
  const [hidratado, setHidratado] = useState(false);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [recarregar, setRecarregar] = useState(0);
  const [coletando, setColetando] = useState(false);
  const [msgColeta, setMsgColeta] = useState(null);
  const [nivel, setNivel] = useState("campanha");
  const [campanha, setCampanha] = useState("");
  const [soNoAr, setSoNoAr] = useState(false);
  const [ordem, setOrdem] = useState("gasto");
  const [mudando, setMudando] = useState(null); // { nivel, id, nome } na janela de mudança
  const autoFeito = useRef(false);

  useEffect(
    function () {
      if (!router.isReady || hidratado) return;
      var p = lerPeriodoInicial(router.query, dataInicio, dataFim);
      setDataInicio(p.inicio);
      setDataFim(p.fim);
      if (router.query.conta) setConta(String(router.query.conta));
      setHidratado(true);
    },
    [router.isReady]
  );

  useEffect(
    function () {
      if (!hidratado || dataInicio > dataFim) return;
      salvarPeriodo(dataInicio, dataFim);
      var cancelado = false;
      setCarregando(!dados);
      setErro("");
      var url =
        "/api/anuncios?inicio=" + dataInicio + "&fim=" + dataFim +
        (conta ? "&conta=" + encodeURIComponent(conta) : "") +
        (conversao ? "&conversao=" + encodeURIComponent(conversao) : "");
      buscarJson(url)
        .then(function (json) {
          if (cancelado) return;
          setDados(json);
          setCarregando(false);
        })
        .catch(function (e) {
          if (cancelado) return;
          setErro(e.message);
          setCarregando(false);
        });
      return function () {
        cancelado = true;
      };
    },
    [hidratado, dataInicio, dataFim, conta, conversao, recarregar]
  );

  function coletar(origem) {
    setColetando(true);
    setMsgColeta(origem === "auto" ? { ok: true, texto: "Buscando os números mais recentes na Meta…" } : null);
    buscarJson("/api/anuncios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ origem: origem }),
    })
      .then(function (json) {
        var falhas = (json.resultados || []).filter(function (r) {
          return !r.ok;
        });
        setMsgColeta(
          falhas.length
            ? { ok: false, texto: "A Meta recusou a coleta: " + falhas.map(function (f) { return "act_" + f.conta + ": " + f.erro; }).join("; ") }
            : origem === "auto"
            ? null
            : { ok: true, texto: "Números atualizados com a Meta." }
        );
        setRecarregar(function (n) {
          return n + 1;
        });
      })
      .catch(function (e) {
        // Na atualização automática, "espere um pouco" não é erro pra mostrar.
        setMsgColeta(origem === "auto" && e.status === 429 ? null : { ok: false, texto: e.message });
      })
      .finally(function () {
        setColetando(false);
      });
  }

  // Dados com mais de 1h (ou nunca coletados): a página pede uma coleta sozinha, uma vez.
  useEffect(
    function () {
      if (!dados || !dados.desatualizado || !dados.tabelaOk || autoFeito.current || coletando) return;
      autoFeito.current = true;
      coletar("auto");
    },
    [dados]
  );

  // Atualização rápida: a cada 2 minutos, só com a aba visível e um período
  // que inclua hoje. Busca a Meta (ontem e hoje) e relê o painel (visitantes
  // do tracker inclusive). "Espere" e "em andamento" do servidor são normais
  // aqui (outra aba ou a coleta completa chegou antes) e não aparecem.
  var incluiHoje = dataFim >= hojeLocal();
  var podeRapida = !!(dados && dados.configurado && dados.tabelaOk && dados.ultimaColeta);
  const ultimaRapida = useRef(0);
  useEffect(
    function () {
      if (!podeRapida || !incluiHoje) return;
      function tique() {
        if (document.hidden || Date.now() - ultimaRapida.current < ATUALIZACAO_RAPIDA_MS - 5000) return;
        ultimaRapida.current = Date.now();
        buscarJson("/api/anuncios", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ origem: "auto", rapida: true }),
        })
          .catch(function () {})
          .finally(function () {
            setRecarregar(function (n) {
              return n + 1;
            });
          });
      }
      var primeira = setTimeout(tique, 3000);
      var intervalo = setInterval(tique, ATUALIZACAO_RAPIDA_MS);
      function aoVoltar() {
        if (!document.hidden) tique();
      }
      document.addEventListener("visibilitychange", aoVoltar);
      return function () {
        clearTimeout(primeira);
        clearInterval(intervalo);
        document.removeEventListener("visibilitychange", aoVoltar);
      };
    },
    [podeRapida, incluiHoje]
  );

  function aplicarAtalho(dias) {
    setDataInicio(formatarData(new Date(Date.now() - dias * 24 * 60 * 60 * 1000)));
    setDataFim(formatarData(new Date()));
  }

  var contas = (dados && dados.contas) || [];
  var contaAtual = conta || (contas.length === 1 ? contas[0].id : "");
  var moeda = (contas.filter(function (c) { return c.id === contaAtual; })[0] || contas[0] || {}).moeda;
  var brl = criarFmtDinheiro(moeda);
  var moedasDiferentes =
    !contaAtual &&
    contas.some(function (c) {
      return c.moeda && contas[0].moeda && c.moeda !== contas[0].moeda;
    });

  var anuncios = (dados && dados.anuncios) || [];
  var semAnuncio = (dados && dados.semAnuncio) || [];

  // Lista de campanhas pro filtro (as que têm anúncio no período ou no ar).
  var campanhas = [];
  var vistas = {};
  anuncios.forEach(function (a) {
    if (a.campanhaId && !vistas[a.campanhaId]) {
      vistas[a.campanhaId] = true;
      campanhas.push({ id: a.campanhaId, nome: a.campanhaNome || a.campanhaId });
    }
  });
  campanhas.sort(function (x, y) {
    return String(x.nome).localeCompare(String(y.nome), "pt-BR");
  });

  var filtrados = anuncios.filter(function (a) {
    return (!campanha || a.campanhaId === campanha) && (!soNoAr || a.ativo);
  });
  var semAnuncioFiltrado = semAnuncio.filter(function (s) {
    return !campanha || s.campanhaId === campanha;
  });

  var linhas = ordenar(agrupar(filtrados, soNoAr ? [] : semAnuncioFiltrado, nivel).map(derivadas), ordem);

  var total = linhaVazia({});
  filtrados.forEach(function (a) {
    somarEm(total, a);
    total.anuncios += 1;
    if (a.ativo) total.noAr += 1;
  });
  if (!soNoAr) {
    semAnuncioFiltrado.forEach(function (s) {
      total.visitantes += s.visitantes;
      total.conversoes += s.conversoes;
    });
  }
  derivadas(total);

  var diario = (dados && dados.diario) || [];
  var serieGasto = diario.map(function (d) {
    return d.gasto;
  });
  var serieCliques = diario.map(function (d) {
    return d.cliquesLink;
  });
  var serieImpr = diario.map(function (d) {
    return d.impressoes;
  });

  // Orçamento diário do que está no ar agora (campanha com orçamento próprio
  // ou, sem ele, a soma dos conjuntos ativos).
  var orcDiarioNoAr = 0;
  var contados = {};
  anuncios.forEach(function (a) {
    if (!a.ativo || (campanha && a.campanhaId !== campanha)) return;
    if (a.campanhaOrcDiario) {
      if (!contados["c" + a.campanhaId]) orcDiarioNoAr += a.campanhaOrcDiario;
      contados["c" + a.campanhaId] = true;
    } else if (a.conjuntoOrcDiario) {
      if (!contados["s" + a.conjuntoId]) orcDiarioNoAr += a.conjuntoOrcDiario;
      contados["s" + a.conjuntoId] = true;
    }
  });

  var coberturaBaixa = total.cliquesLink >= 30 && total.visitantes / total.cliquesLink < 0.3;
  var semUtm = anuncios.filter(function (a) {
    return a.ativo && !a.utmOk;
  }).length;

  var acoes = (
    <>
      <button
        type="button"
        className="btn-atalho"
        onClick={function () {
          coletar("manual");
        }}
        disabled={coletando || !dados || !dados.configurado || !dados.tabelaOk}
        title={
          dados && !dados.tabelaOk
            ? "Rode o db/migration-15.sql no banco primeiro"
            : dados && !dados.configurado
            ? "Configure META_ACCESS_TOKEN e META_AD_ACCOUNT_IDS no servidor primeiro"
            : "Busca agora na Meta os números dos últimos 7 dias"
        }
      >
        {coletando ? "Atualizando…" : "Atualizar agora"}
      </button>
      <a className={"btn " + estilos.semMargem} href={linkGerenciador(contaAtual)} target="_blank" rel="noopener noreferrer">
        Abrir no Gerenciador <Icone nome="externo" tamanho={14} />
      </a>
    </>
  );

  var subtitulo = (
    <span>
      Quanto cada anúncio da Meta gasta e o que os visitantes dele fazem depois do clique
      {dados && dados.ultimaColeta ? " · Meta atualizada " + haQuanto(dados.ultimaColeta) : ""}
      {podeRapida && incluiHoje ? " (atualiza sozinha a cada 2 min)" : ""}
    </span>
  );

  var rotuloNivel = { campanha: "Campanha", conjunto: "Conjunto", anuncio: "Anúncio" }[nivel];
  var podeMudar = !!(dados && dados.podeMudar);
  var mudancas = (dados && dados.mudancas) || [];

  return (
    <Shell titulo="Anúncios" subtitulo={subtitulo} acoes={acoes} filtro={{ inicio: dataInicio, fim: dataFim }}>
      <div className="barra-filtros">
        <div className="filtros">
          {contas.length > 1 && (
            <span className="select-lp">
              <select
                value={conta}
                onChange={function (e) {
                  setConta(e.target.value);
                  setCampanha("");
                }}
                aria-label="Conta de anúncios"
              >
                <option value="">Todas as contas</option>
                {contas.map(function (c) {
                  return (
                    <option key={c.id} value={c.id}>
                      {c.nome || "act_" + c.id}
                    </option>
                  );
                })}
              </select>
            </span>
          )}
          <input type="date" value={dataInicio} onChange={function (e) { setDataInicio(e.target.value); }} aria-label="Início" />
          <input type="date" value={dataFim} onChange={function (e) { setDataFim(e.target.value); }} aria-label="Fim" />
          <div className="atalhos">
            <button className="btn-atalho" onClick={function () { aplicarAtalho(0); }}>Hoje</button>
            <button className="btn-atalho" onClick={function () { aplicarAtalho(6); }}>7 dias</button>
            <button className="btn-atalho" onClick={function () { aplicarAtalho(29); }}>30 dias</button>
          </div>
        </div>
      </div>

      {msgColeta && (
        <div className={estilos.aviso + (msgColeta.ok ? " " + estilos.avisoOk : "")} role="status">
          {msgColeta.texto}
        </div>
      )}

      {carregando && <Esqueleto cartoes={6} secoes={2} />}

      {!carregando && erro && !dados && (
        <EstadoVazio titulo="Não foi possível carregar os anúncios" texto={erro + ". Tente recarregar a página em instantes."} />
      )}
      {!carregando && erro && dados && (
        <p className="login-erro" role="alert">
          Não foi possível atualizar agora ({erro}). Mostrando a última leitura.
        </p>
      )}

      {!carregando && dados && !dados.tabelaOk && (
        <EstadoVazio
          icone="megafone"
          titulo="Falta criar as tabelas de anúncios no banco"
          texto="Rode o db/migration-15.sql no banco (phpMyAdmin, com o banco certo selecionado) e recarregue esta página."
        />
      )}

      {!carregando && dados && dados.tabelaOk && !dados.configurado && (
        <EstadoVazio
          icone="megafone"
          titulo="Conecte o Gerenciador de Anúncios da Meta"
          texto="Esta conexão é só de leitura: o painel vê gasto e resultados, mas não muda nada na conta (pausar e mudar orçamento usam outro token, opcional, descrito no README). Pra ligar:"
          acao={
            <ol className={estilos.passos}>
              <li>
                No <strong>Business Manager → Configurações do negócio → Usuários do sistema</strong>, crie um usuário do
                sistema (função Funcionário) e, em <strong>Atribuir ativos</strong>, dê a ele acesso à conta de anúncios.
              </li>
              <li>
                Ainda no usuário do sistema, clique em <strong>Gerar token</strong>, escolha o app do negócio e marque só a
                permissão <code>ads_read</code>. Escolha a validade <strong>Nunca</strong>.
              </li>
              <li>
                Na Vercel, crie <code>META_ACCESS_TOKEN</code> (o token) e <code>META_AD_ACCOUNT_IDS</code> (o ID da conta,
                o número depois de <code>act=</code> na URL do Gerenciador; várias separadas por vírgula). Se ainda não
                existir, crie também <code>CRON_SECRET</code> pra coleta diária automática.
              </li>
              <li>Faça um novo deploy e abra esta página de novo: a primeira coleta traz os últimos 30 dias.</li>
            </ol>
          }
        />
      )}

      {!carregando && dados && dados.tabelaOk && dados.configurado && !dados.ultimaColeta && (
        <EstadoVazio
          icone="megafone"
          titulo={coletando ? "Buscando os anúncios na Meta…" : "Nenhuma coleta ainda"}
          texto={
            coletando
              ? "A primeira coleta traz os últimos 30 dias e pode levar alguns segundos."
              : "Clique em “Atualizar agora” lá em cima pra buscar os números na Meta."
          }
        />
      )}

      {dados && dados.falhas && dados.falhas.length > 0 && (
        <div className={estilos.aviso} role="alert">
          {dados.falhas.map(function (f) {
            return (
              <div key={f.conta}>
                A última coleta da conta act_{f.conta} ({haQuanto(f.em)}) falhou: {f.erro || "sem resposta da Meta"}.
              </div>
            );
          })}
        </div>
      )}

      {!carregando && dados && dados.tabelaOk && dados.ultimaColeta && (
        <>
          {moedasDiferentes && (
            <div className={estilos.aviso}>
              As contas usam moedas diferentes: os totais abaixo somam valores de moedas diferentes. Escolha uma conta no
              filtro pra ver os valores certos.
            </div>
          )}

          <div className="cards">
            <CartaoKpi
              rotulo={
                <>
                  Investimento <Ajuda texto="Quanto a Meta cobrou no período, somando todos os anúncios (no fuso da conta de anúncios). O dia de hoje ainda está correndo." />
                </>
              }
              valor={brl(total.gasto)}
              acento="#5e6ad2"
              serie={serieGasto}
              secundario={
                orcDiarioNoAr > 0
                  ? "orçamento no ar: " + brl(orcDiarioNoAr) + "/dia"
                  : fmtN(total.noAr) + (total.noAr === 1 ? " anúncio no ar" : " anúncios no ar")
              }
            />
            <CartaoKpi
              rotulo="Impressões"
              valor={fmtN(total.impressoes)}
              acento="#94a3b8"
              serie={serieImpr}
              secundario={"CPM " + brl(total.cpm)}
            />
            <CartaoKpi
              rotulo={
                <>
                  Cliques no link <Ajuda texto="Cliques que levam pra fora da Meta (pro site), sem contar curtidas, expandir texto, abrir perfil etc. CTR = cliques no link ÷ impressões." />
                </>
              }
              valor={fmtN(total.cliquesLink)}
              acento="#3a9fd0"
              serie={serieCliques}
              secundario={"CTR " + fmtPct(total.ctr) + " · CPC " + brl(total.cpc)}
            />
            <CartaoKpi
              rotulo={
                <>
                  Visitantes no site{" "}
                  <Ajuda texto="Pessoas que o tracker viu chegar nas LPs vindas destes anúncios (reconhecidas pelas UTMs do link). A diferença pros cliques é quem clicou e desistiu antes da página carregar, ou anúncio sem as UTMs." />
                </>
              }
              valor={fmtN(total.visitantes)}
              acento="#9a86ec"
              secundario={
                total.cliquesLink > 0 && total.visitantes > total.cliquesLink ? (
                  <span title={TEXTO_CLIQUES_ATRASADOS}>
                    mais que os cliques: a Meta ainda está contando os cliques · {brl(div(total.gasto, total.visitantes))} por
                    visitante
                  </span>
                ) : total.cliquesLink > 0 ? (
                  fmtPct(total.chegada) + " dos cliques chegaram · " + brl(div(total.gasto, total.visitantes)) + " por visitante"
                ) : (
                  brl(div(total.gasto, total.visitantes)) + " por visitante"
                )
              }
            />
            <CartaoKpi
              rotulo={
                <>
                  Conversões (tracker){" "}
                  <Ajuda texto="Visitantes dos anúncios que dispararam o evento de conversão escolhido, em qualquer LP, depois de chegar pelo anúncio e dentro do período. É o número medido pelo tracker, não o que a Meta atribui." />
                </>
              }
              valor={fmtN(total.conversoes)}
              acento="#3fb67b"
              secundario={
                dados.eventoConversao
                  ? brl(total.cpa) + " por conversão · " + dados.eventoConversao
                  : "nenhum evento de conversão dos visitantes ainda"
              }
            />
            <CartaoKpi
              rotulo={
                <>
                  Resultados na Meta{" "}
                  <Ajuda texto="O que a própria Meta atribui aos anúncios (pixel, formulários e conversas), na janela de atribuição da conta. Costuma ser diferente do tracker: a Meta conta quem viu o anúncio e converteu dias depois, por outro caminho." />
                </>
              }
              valor={fmtN(total.leads + total.cadastros + total.compras + total.conversas)}
              acento="#e0a43a"
              secundario={textoMeta(total, brl)}
            />
          </div>

          {(coberturaBaixa || semUtm > 0) && (
            <div className={estilos.aviso}>
              <div>
                {coberturaBaixa && (
                  <p className={estilos.semMargemP}>
                    Só {fmtPct(total.chegada)} dos cliques no link viraram visitante identificado. Normalmente o motivo são
                    anúncios sem as UTMs (ou com outras UTMs), e não gente desistindo.{" "}
                  </p>
                )}
                {semUtm > 0 && (
                  <p className={estilos.semMargemP}>
                    {semUtm === 1 ? "1 anúncio no ar não tem" : semUtm + " anúncios no ar não têm"} a UTM do anúncio nos
                    parâmetros de URL (e nenhum visitante identificado). Sem ela o tracker não sabe de qual anúncio a pessoa veio.
                  </p>
                )}
                <p className={estilos.semMargemP}>
                  No Gerenciador, em cada anúncio, <strong>Rastreamento → Parâmetros de URL</strong>, cole:
                </p>
                <BlocoUtm />
              </div>
            </div>
          )}

          <section className="secao">
            <div className="secao-cabecalho">
              <h2>
                {NIVEIS.filter(function (n) { return n.chave === nivel; })[0].rotulo}{" "}
                <Ajuda texto="Números da Meta (investimento, impressões, cliques) lado a lado com o que o tracker viu no site (visitantes e conversões). Chegaram = visitantes ÷ cliques no link." />
              </h2>
              <div className={estilos.controles}>
                <div className="atalhos" role="group" aria-label="Nível">
                  {NIVEIS.map(function (n) {
                    return (
                      <button
                        key={n.chave}
                        type="button"
                        className="btn-atalho"
                        aria-pressed={nivel === n.chave}
                        onClick={function () {
                          setNivel(n.chave);
                        }}
                      >
                        {n.rotulo}
                      </button>
                    );
                  })}
                </div>
                {campanhas.length > 1 && (
                  <select
                    className="select-secao"
                    value={campanha}
                    aria-label="Filtrar por campanha"
                    onChange={function (e) {
                      setCampanha(e.target.value);
                    }}
                  >
                    <option value="">Todas as campanhas</option>
                    {campanhas.map(function (c) {
                      return (
                        <option key={c.id} value={c.id}>
                          {c.nome}
                        </option>
                      );
                    })}
                  </select>
                )}
                {dados.eventos && dados.eventos.length > 0 && (
                  <select
                    className="select-secao"
                    value={dados.eventoConversao || ""}
                    aria-label="Evento de conversão"
                    title="Evento que conta como conversão"
                    onChange={function (e) {
                      setConversao(e.target.value);
                    }}
                  >
                    {dados.eventos.map(function (ev) {
                      return (
                        <option key={ev.evento} value={ev.evento}>
                          Conversão: {ev.evento} ({fmtN(ev.visitantes)})
                        </option>
                      );
                    })}
                    {dados.eventoConversao &&
                      !dados.eventos.some(function (ev) {
                        return ev.evento === dados.eventoConversao;
                      }) && <option value={dados.eventoConversao}>Conversão: {dados.eventoConversao} (0)</option>}
                  </select>
                )}
                <select
                  className="select-secao"
                  value={ordem}
                  aria-label="Ordenar"
                  onChange={function (e) {
                    setOrdem(e.target.value);
                  }}
                >
                  {ORDENS.map(function (o) {
                    return (
                      <option key={o.chave} value={o.chave}>
                        {o.rotulo}
                      </option>
                    );
                  })}
                </select>
                <label className={estilos.check}>
                  <input
                    type="checkbox"
                    checked={soNoAr}
                    onChange={function (e) {
                      setSoNoAr(e.target.checked);
                    }}
                  />
                  Só no ar agora
                </label>
              </div>
            </div>

            {linhas.length === 0 ? (
              <p className="vazio">Nenhum anúncio com investimento nesse período{soNoAr ? " que esteja no ar agora" : ""}.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>{rotuloNivel}</th>
                    <th className="num">Investimento</th>
                    <th className="num">Cliques no link</th>
                    <th className="num">CPC</th>
                    <th className="num">Visitantes</th>
                    <th className="num">Chegaram</th>
                    <th className="num">Conversões</th>
                    <th className="num">Custo/conv.</th>
                    <th>Meta conta</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map(function (l) {
                    var orc = nivel !== "anuncio" ? textoOrcamento(l, brl) : null;
                    var idLink = nivel === "campanha" ? l.campanhaId : l.chave;
                    // Orçamento diário deste nível vira botão de editar (pra admin com escrita).
                    var orcEditavel = podeMudar && nivel !== "anuncio" && l.orcDiario ? brl(l.orcDiario) + "/dia" : null;
                    return (
                      <tr key={l.chave}>
                        <td className={estilos.celulaNome}>
                          <div className={estilos.nomeLinha}>
                            {nivel === "anuncio" && l.miniatura && (
                              <img
                                className={estilos.miniatura}
                                src={l.miniatura}
                                alt=""
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                onError={function (e) {
                                  e.currentTarget.style.display = "none";
                                }}
                              />
                            )}
                            <div className={estilos.nomeTexto}>
                              <span className={estilos.nome} title={l.nome}>
                                {l.nome}
                              </span>
                              <span className="sub-linha">
                                <SeloStatus status={l.status} />
                                {nivel === "anuncio" && (
                                  <span className={estilos.caminho} title={(l.campanhaNome || "") + " › " + (l.conjuntoNome || "")}>
                                    {" "}
                                    {l.campanhaNome} › {l.conjuntoNome}
                                  </span>
                                )}
                                {nivel === "conjunto" && l.campanhaNome && (
                                  <span className={estilos.caminho}> {l.campanhaNome}</span>
                                )}
                                {orc && !orcEditavel && <span className={estilos.caminho}> · {orc}</span>}
                                {nivel !== "anuncio" && (
                                  <span className={estilos.caminho}>
                                    {" "}
                                    · {l.noAr} de {l.anuncios} {l.anuncios === 1 ? "anúncio" : "anúncios"} no ar
                                  </span>
                                )}
                                {nivel === "anuncio" && l.lp && (
                                  <span className={estilos.caminho}>
                                    {" "}
                                    · {l.lp}
                                    {l.outrasLps > 0 ? " +" + l.outrasLps : ""}
                                  </span>
                                )}
                                {nivel === "anuncio" && l.ativo && !l.utmOk && (
                                  <span className={estilos.semUtm} title="Os parâmetros de URL deste anúncio não têm {{ad.id}} nem {{ad.name}}, e nenhum visitante foi reconhecido como vindo dele.">
                                    {" "}
                                    · sem UTM do anúncio
                                  </span>
                                )}
                                {idLink && idLink !== "?" && (
                                  <a
                                    className={estilos.linkMeta}
                                    href={linkGerenciador(l.conta, nivel, idLink)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Abrir no Gerenciador de Anúncios"
                                    aria-label={"Abrir " + l.nome + " no Gerenciador de Anúncios"}
                                  >
                                    <Icone nome="externo" tamanho={12} />
                                  </a>
                                )}
                              </span>
                              {podeMudar && (
                                <AcoesLinha
                                  nivel={nivel}
                                  id={idLink}
                                  nome={l.nome}
                                  status={l.status}
                                  orcTexto={orcEditavel}
                                  aoAbrir={setMudando}
                                />
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="num">{brl(l.gasto)}</td>
                        <td className="num">
                          {fmtN(l.cliquesLink)}
                          <span className="sub-linha" title={fmtN(l.impressoes) + " impressões"}>CTR {fmtPct(l.ctr)}</span>
                        </td>
                        <td className="num">{brl(l.cpc)}</td>
                        <td className="num" title={l.soPelaCampanha ? fmtN(l.soPelaCampanha) + " identificados só pela UTM de campanha/conjunto" : undefined}>
                          {fmtN(l.visitantes)}
                        </td>
                        <td className="num" title={l.chegada > 100 ? TEXTO_CLIQUES_ATRASADOS : undefined}>
                          {fmtChegada(l)}
                        </td>
                        <td className="num">
                          {fmtN(l.conversoes)}
                          {l.taxaConv != null && <span className="sub-linha">{fmtPct(l.taxaConv)} dos visitantes</span>}
                        </td>
                        <td className="num">{brl(l.cpa)}</td>
                        <td className={estilos.meta}>{textoMeta(l, brl)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className={estilos.total}>
                    <td>Total</td>
                    <td className="num">{brl(total.gasto)}</td>
                    <td className="num">
                      {fmtN(total.cliquesLink)}
                      <span className="sub-linha">CTR {fmtPct(total.ctr)}</span>
                    </td>
                    <td className="num">{brl(total.cpc)}</td>
                    <td className="num">{fmtN(total.visitantes)}</td>
                    <td className="num" title={total.chegada > 100 ? TEXTO_CLIQUES_ATRASADOS : undefined}>
                      {fmtChegada(total)}
                    </td>
                    <td className="num">{fmtN(total.conversoes)}</td>
                    <td className="num">{brl(total.cpa)}</td>
                    <td className={estilos.meta}>{textoMeta(total, brl)}</td>
                  </tr>
                </tfoot>
              </table>
            )}
            <p className={estilos.nota}>
              Investimento, impressões, cliques e "Meta conta" vêm da Meta (no fuso da conta de anúncios); visitantes e
              conversões vêm do tracker, reconhecidos pelas UTMs do link. Em campanhas e conjuntos, os visitantes incluem quem
              chegou com a UTM da campanha mas sem a do anúncio.
              {podeMudar &&
                " Os botões Pausar, Reativar e de orçamento mudam direto na Meta, depois de mostrar o antes e o depois pra você confirmar."}
              {dados.admin &&
                !dados.escritaConfigurada &&
                " Pra pausar e mudar orçamento por aqui, configure META_WRITE_TOKEN no servidor (ver README)."}
            </p>
          </section>

          {podeMudar && <CampanhasPausadas versao={recarregar} aoAlterar={setMudando} />}

          {mudancas.length > 0 && (
            <section className="secao">
              <div className="secao-cabecalho">
                <h2>
                  Mudanças feitas pelo painel{" "}
                  <Ajuda texto="Pausas, reativações e mudanças de orçamento feitas por esta aba, com quem fez. Mudanças feitas direto no Gerenciador de Anúncios não aparecem aqui." />
                </h2>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Quando</th>
                    <th>Quem</th>
                    <th>O quê</th>
                    <th>Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {mudancas.map(function (m) {
                    return (
                      <tr key={m.id}>
                        <td style={{ whiteSpace: "nowrap" }} title={dataHora(m.em)}>
                          {haQuanto(m.em)}
                        </td>
                        <td>{m.quem || "—"}</td>
                        <td>
                          {descreverMudancaMeta(m.acao, m.alvo, m)}
                          {m.motivo && <span className="sub-linha">Motivo: {m.motivo}</span>}
                        </td>
                        <td className={m.ok === true ? undefined : estilos.mudancaFalhou}>{resultadoMudancaMeta(m)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}

          {dados.naoIdentificados && dados.naoIdentificados.length > 0 && (
            <section className="secao">
              <div className="secao-cabecalho">
                <h2>
                  Visitas da Meta sem anúncio identificado{" "}
                  <Ajuda texto="Visitantes que chegaram com cara de anúncio da Meta (utm_source do Facebook/Instagram ou fbclid), mas cujas UTMs não batem com nenhum anúncio coletado. Corrigir as UTMs desses anúncios faz eles entrarem na conta acima." />
                </h2>
              </div>
              <table>
                <thead>
                  <tr>
                    <th>utm_source</th>
                    <th>utm_campaign</th>
                    <th>utm_content</th>
                    <th>Por que não bateu</th>
                    <th className="num">Visitantes</th>
                  </tr>
                </thead>
                <tbody>
                  {dados.naoIdentificados.map(function (n, i) {
                    return (
                      <tr key={i}>
                        <td>{n.fonte || "—"}</td>
                        <td className={estilos.utmValor}>{n.campanha || "—"}</td>
                        <td className={estilos.utmValor}>{n.conteudo || "—"}</td>
                        <td>{n.motivo}</td>
                        <td className="num">{fmtN(n.visitantes)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}

          <details className={"secao " + estilos.comoMarcar}>
            <summary>Como marcar os anúncios pra o tracker reconhecer</summary>
            <p>
              No Gerenciador de Anúncios, em cada anúncio, abra <strong>Rastreamento → Parâmetros de URL</strong> e cole o
              texto abaixo. A Meta troca cada <code>{"{{...}}"}</code> pelo valor certo na hora do clique, então dá pra usar o
              mesmo texto em todos os anúncios (e ao duplicar, ele vai junto).
            </p>
            <BlocoUtm />
            <ul>
              <li>
                <code>utm_content={"{{ad.id}}"}</code> identifica o anúncio exato, mesmo se ele for renomeado.
              </li>
              <li>
                <code>utm_campaign</code> e <code>utm_term</code> com os nomes deixam campanha e conjunto legíveis nas
                outras abas (Painel por LP, VSL).
              </li>
              <li>
                <code>utm_source={"{{site_source_name}}"}</code> diz se veio do Facebook (<code>fb</code>), do Instagram (
                <code>ig</code>), do Messenger ou da Audience Network.
              </li>
              <li>Anúncios antigos marcados com o nome do anúncio em utm_content também são reconhecidos.</li>
            </ul>
          </details>
        </>
      )}

      {mudando && (
        <MudancaAnuncio
          alvo={mudando}
          aoFechar={function () {
            setMudando(null);
          }}
          aoMudar={function () {
            setRecarregar(function (n) {
              return n + 1;
            });
          }}
        />
      )}
    </Shell>
  );
}
