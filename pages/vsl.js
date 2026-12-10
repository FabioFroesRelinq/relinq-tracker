import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import Shell from "../components/Shell";
import Secao from "../components/Secao";
import CartaoKpi from "../components/CartaoKpi";
import EstadoVazio from "../components/EstadoVazio";
import Esqueleto from "../components/Esqueleto";
import Ajuda from "../components/Ajuda";
import { lerPeriodoInicial, salvarPeriodo, lerSiteInicial } from "../lib/filtroUrl";
import { buscarJson } from "../lib/buscarJson";
import {
  ETAPAS_META,
  diagnosticar,
  calcularFinanceiro,
  segundosParaTempo,
  tempoParaSegundos,
  BASE_MINIMA_ETAPA,
} from "../lib/vsl";
import Icone from "../components/Icones";
import { useVinculo, EditorVinculo, textoVinculo, dinheiro } from "../components/CampanhasVinculadas";
import vinc from "../styles/vinculos.module.css";

const nf = new Intl.NumberFormat("pt-BR");
const nf1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function fmtN(n) {
  return n == null ? "—" : nf.format(n);
}
function fmtPct(n) {
  return n == null || !isFinite(n) ? "—" : nf1.format(n) + "%";
}
function fmtBRL(n) {
  return n == null || !isFinite(n) ? "—" : brl.format(n);
}
function fmtRoas(n) {
  return n == null || !isFinite(n) ? "—" : nf2.format(n);
}
function pct(parte, base) {
  return base > 0 ? (parte / base) * 100 : null;
}
function formatarData(date) {
  return date.toISOString().slice(0, 10);
}
function diaBR(iso) {
  var p = String(iso || "").split("-");
  return p.length === 3 ? p[2] + "/" + p[1] : iso;
}
// "1.234,50" ou "1234.5" -> 1234.5
function lerReais(texto) {
  if (texto == null) return null;
  var t = String(texto).trim().replace(/[R$\s]/g, "");
  if (!t) return null;
  if (t.indexOf(",") >= 0) t = t.replace(/\./g, "").replace(",", ".");
  var n = Number(t);
  return isFinite(n) && n >= 0 ? n : null;
}

// Investimento em anúncio: guardado no navegador, por VSL e por período
// (o mesmo período sempre volta com o mesmo valor). Não vai pro banco.
function chaveInvest(sel, inicio, fim) {
  return "relinq_vsl_invest:" + sel.site + "|" + sel.videoId + "|" + inicio + "|" + fim;
}
function lerInvest(chave) {
  try {
    var j = JSON.parse(localStorage.getItem(chave) || "null");
    return j && typeof j === "object" ? j : { total: "", linhas: {} };
  } catch (e) {
    return { total: "", linhas: {} };
  }
}
function salvarInvest(chave, valor) {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch (e) {}
}

var COR_STATUS = { bom: "sucesso", atencao: "alerta", ruim: "perigo", neutro: "neutro" };
var ROTULO_STATUS = { bom: "Manter", atencao: "Atenção", ruim: "Parar ou mudar", neutro: "Sem veredito" };

function nomeDaVsl(v) {
  return v.nome || v.videoId;
}

// --- Curva de retenção (linha única, % dos plays em cada ponto do vídeo) ---
function GraficoRetencao({ retencao, duracao, pitchPct, chegaramPitch }) {
  var wrapRef = useRef(null);
  var [hover, setHover] = useState(null);
  var plays = retencao[0] || 0;
  var L = 1000;
  var A = 300;
  var m = { topo: 14, baixo: 30, esq: 44, dir: 14 };
  var w = L - m.esq - m.dir;
  var h = A - m.topo - m.baixo;

  function x(i) {
    return m.esq + (i / 100) * w;
  }
  function y(v) {
    return m.topo + h - (v / 100) * h;
  }
  var pontos = retencao.map(function (n, i) {
    return [x(i), y(pct(n, plays) || 0)];
  });
  var linha = pontos
    .map(function (p, i) {
      return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1);
    })
    .join(" ");
  var area = linha + " L" + x(100) + " " + y(0) + " L" + x(0) + " " + y(0) + " Z";

  function rotuloX(i) {
    return duracao ? segundosParaTempo((i / 100) * duracao) : i + "%";
  }

  function mover(e) {
    var r = wrapRef.current.getBoundingClientRect();
    var px = ((e.clientX - r.left) / r.width) * L;
    var i = Math.round(((px - m.esq) / w) * 100);
    if (i < 0 || i > 100) return setHover(null);
    setHover({ i: i, left: (x(i) / L) * r.width, top: (y(pct(retencao[i], plays) || 0) / A) * r.height });
  }

  return (
    <div className="vsl-grafico" ref={wrapRef} onMouseMove={mover} onMouseLeave={function () { setHover(null); }}>
      <svg viewBox={"0 0 " + L + " " + A} role="img" aria-label="Curva de retenção: % dos plays que ainda assistiam em cada ponto do vídeo">
        {[0, 25, 50, 75, 100].map(function (v) {
          return (
            <g key={v}>
              <line x1={m.esq} x2={L - m.dir} y1={y(v)} y2={y(v)} className="vsl-grade" />
              <text x={m.esq - 8} y={y(v) + 4} textAnchor="end" className="vsl-eixo">
                {v}%
              </text>
            </g>
          );
        })}
        {[0, 25, 50, 75, 100].map(function (i) {
          return (
            <text key={i} x={x(i)} y={A - 8} textAnchor={i === 0 ? "start" : i === 100 ? "end" : "middle"} className="vsl-eixo">
              {rotuloX(i)}
            </text>
          );
        })}
        <path d={area} className="vsl-area" />
        <path d={linha} className="vsl-linha" />
        {pitchPct != null && (
          <g>
            <line x1={x(pitchPct)} x2={x(pitchPct)} y1={m.topo} y2={y(0)} className="vsl-pitch" />
            <text
              x={x(pitchPct) + (pitchPct > 80 ? -6 : 6)}
              y={m.topo + 12}
              textAnchor={pitchPct > 80 ? "end" : "start"}
              className="vsl-pitch-rotulo"
            >
              Pitch {duracao ? segundosParaTempo((pitchPct / 100) * duracao) : Math.round(pitchPct) + "%"} ·{" "}
              {fmtPct(pct(chegaramPitch, plays))}
            </text>
          </g>
        )}
        {hover && (
          <g>
            <line x1={x(hover.i)} x2={x(hover.i)} y1={m.topo} y2={y(0)} className="vsl-mira" />
            <circle cx={x(hover.i)} cy={y(pct(retencao[hover.i], plays) || 0)} r="5" className="vsl-ponto" />
          </g>
        )}
      </svg>
      {hover && (
        <div className="vsl-tooltip" style={{ left: hover.left, top: hover.top }}>
          <strong>{rotuloX(hover.i)}</strong>
          {duracao ? <span> ({hover.i}% do vídeo)</span> : null}
          <br />
          {fmtN(retencao[hover.i])} pessoas · {fmtPct(pct(retencao[hover.i], plays))} dos plays
        </div>
      )}
    </div>
  );
}

// Trechos de 5% do vídeo onde mais gente saiu (em pontos percentuais dos plays).
function maioresQuedas(retencao, n) {
  var plays = retencao[0] || 0;
  if (!plays) return [];
  var trechos = [];
  for (var i = 0; i < 100; i += 5) {
    trechos.push({ de: i, ate: i + 5, perda: ((retencao[i] - retencao[i + 5]) / plays) * 100 });
  }
  return trechos
    .filter(function (t) {
      return t.perda > 0;
    })
    .sort(function (a, b) {
      return b.perda - a.perda;
    })
    .slice(0, n);
}

function SituacaoLinha({ fin, metas }) {
  if (fin.investimento == null) return <span className="valor-secundario">—</span>;
  if (fin.roas == null) {
    return <span className="selo-status selo-neutro">{fin.cpa == null ? "Sem conversão" : "Falta o valor"}</span>;
  }
  if (fin.roas >= metas.roas) return <span className="selo-status selo-ok">Se paga</span>;
  if (fin.roas >= metas.roas * 0.8) return <span className="selo-status selo-alerta">No limite</span>;
  return <span className="selo-status selo-perigo">Prejuízo</span>;
}

var DIMENSOES = [
  { chave: "fonte", rotulo: "Fonte" },
  { chave: "campanha", rotulo: "Campanha" },
  { chave: "criativo", rotulo: "Criativo" },
  { chave: "dispositivo", rotulo: "Dispositivo" },
];

function FormConfig({ dados, aoSalvar }) {
  var c = dados.config;
  var [form, setForm] = useState(null);
  var [salvando, setSalvando] = useState(false);
  var [msg, setMsg] = useState("");

  useEffect(
    function () {
      var metas = {};
      ETAPAS_META.forEach(function (e) {
        metas[e.chave] = String(c.metas[e.chave]).replace(".", ",");
      });
      metas.roas = String(c.metas.roas).replace(".", ",");
      setForm({
        nome: c.nome || "",
        pitch: c.pitchSegundos ? segundosParaTempo(c.pitchSegundos) : "",
        duracao: c.duracaoSegundos ? segundosParaTempo(c.duracaoSegundos) : "",
        eventoCta: c.eventoCta || "",
        eventoConversao: c.eventoConversao || "",
        valor: c.valorConversao != null ? nf2.format(c.valorConversao) : "",
        metas: metas,
      });
      setMsg("");
    },
    [dados.selecionada.site, dados.selecionada.videoId, c]
  );

  if (!form) return null;

  function campo(nome) {
    return function (e) {
      var v = e.target.value;
      setForm(function (f) {
        return Object.assign({}, f, { [nome]: v });
      });
    };
  }
  function campoMeta(nome) {
    return function (e) {
      var v = e.target.value;
      setForm(function (f) {
        return Object.assign({}, f, { metas: Object.assign({}, f.metas, { [nome]: v }) });
      });
    };
  }

  function salvar(e) {
    e.preventDefault();
    var pitch = tempoParaSegundos(form.pitch);
    var duracao = tempoParaSegundos(form.duracao);
    if (form.pitch && pitch == null) return setMsg("Momento do pitch inválido: use minutos:segundos, ex: 14:32.");
    if (form.duracao && duracao == null) return setMsg("Duração inválida: use minutos:segundos, ex: 21:05.");
    var durEfetiva = duracao || dados.duracaoDetectada;
    if (pitch && durEfetiva && pitch > durEfetiva) return setMsg("O pitch está depois do fim do vídeo (" + segundosParaTempo(durEfetiva) + ").");
    var metas = {};
    Object.keys(form.metas).forEach(function (k) {
      metas[k] = lerReais(form.metas[k]);
    });
    setSalvando(true);
    setMsg("");
    buscarJson("/api/vsl", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        site: dados.selecionada.site,
        video: dados.selecionada.videoId,
        nome: form.nome,
        pitch_segundos: pitch,
        duracao_segundos: duracao,
        evento_cta: form.eventoCta,
        evento_conversao: form.eventoConversao,
        valor_conversao: lerReais(form.valor),
        metas: metas,
      }),
    })
      .then(function () {
        setSalvando(false);
        setMsg("Salvo.");
        aoSalvar();
      })
      .catch(function (err) {
        setSalvando(false);
        setMsg(err.message);
      });
  }

  return (
    <form className="vsl-config" onSubmit={salvar}>
      {!dados.configDisponivel && (
        <p className="funil-insight">
          <span>
            Pra salvar a configuração, rode a <strong>db/migration-13.sql</strong> no banco. Enquanto isso a aba usa o modo automático.
          </span>
        </p>
      )}
      <div className="vsl-config-grade">
        <label>
          <span>Nome da VSL</span>
          <input type="text" value={form.nome} onChange={campo("nome")} placeholder={dados.selecionada.videoId} maxLength={150} />
        </label>
        <label>
          <span>Momento do pitch (min:seg)</span>
          <input type="text" value={form.pitch} onChange={campo("pitch")} placeholder="ex: 14:32" inputMode="numeric" />
        </label>
        <label>
          <span>Duração do vídeo (min:seg)</span>
          <input
            type="text"
            value={form.duracao}
            onChange={campo("duracao")}
            placeholder={dados.duracaoDetectada ? "detectada: " + segundosParaTempo(dados.duracaoDetectada) : "ex: 21:05"}
            inputMode="numeric"
          />
        </label>
        <label>
          <span>Valor de cada conversão (R$)</span>
          <input type="text" value={form.valor} onChange={campo("valor")} placeholder="ex: 497,00" inputMode="decimal" />
        </label>
        <label>
          <span>Clique que conta como CTA</span>
          <select value={form.eventoCta} onChange={campo("eventoCta")}>
            <option value="">Qualquer clique</option>
            {dados.opcoesCta.map(function (o) {
              return (
                <option key={o.evento} value={o.evento}>
                  {o.evento} ({fmtN(o.visitantes)})
                </option>
              );
            })}
            {form.eventoCta && !dados.opcoesCta.some(function (o) { return o.evento === form.eventoCta; }) && (
              <option value={form.eventoCta}>{form.eventoCta} (sem dados no período)</option>
            )}
          </select>
        </label>
        <label>
          <span>Evento de conversão</span>
          <select value={form.eventoConversao} onChange={campo("eventoConversao")}>
            <option value="">Automático{dados.conversaoAutomatica && dados.eventoConversaoUsado ? " (" + dados.eventoConversaoUsado + ")" : ""}</option>
            {dados.opcoesConversao.map(function (o) {
              return (
                <option key={o.evento} value={o.evento}>
                  {o.evento} ({fmtN(o.visitantes)})
                </option>
              );
            })}
            {form.eventoConversao && !dados.opcoesConversao.some(function (o) { return o.evento === form.eventoConversao; }) && (
              <option value={form.eventoConversao}>{form.eventoConversao} (sem dados no período)</option>
            )}
          </select>
        </label>
      </div>

      <h3 className="grafico-subtitulo" style={{ marginTop: 18 }}>
        Metas do funil
      </h3>
      <div className="vsl-config-grade">
        {ETAPAS_META.map(function (e) {
          return (
            <label key={e.chave} title={e.explicacao}>
              <span>{e.rotulo} (%)</span>
              <input type="text" value={form.metas[e.chave]} onChange={campoMeta(e.chave)} inputMode="decimal" />
            </label>
          );
        })}
        <label title="Receita das conversões ÷ investimento. 1 = empata; suba se precisar cobrir custo do produto e impostos.">
          <span>ROAS mínimo</span>
          <input type="text" value={form.metas.roas} onChange={campoMeta("roas")} inputMode="decimal" />
        </label>
      </div>

      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <button type="submit" className="btn" disabled={salvando || !dados.configDisponivel}>
          {salvando ? "Salvando..." : "Salvar configuração"}
        </button>
        {msg && <span className="valor-secundario" style={{ marginTop: 20 }}>{msg}</span>}
      </div>
    </form>
  );
}

export default function PaginaVsl() {
  const router = useRouter();
  const [dataInicio, setDataInicio] = useState(formatarData(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)));
  const [dataFim, setDataFim] = useState(formatarData(new Date()));
  const [escolha, setEscolha] = useState({ site: "", video: "" });
  const [hidratado, setHidratado] = useState(false);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [recarregar, setRecarregar] = useState(0);
  const [dimensao, setDimensao] = useState("campanha");
  const [verTabelaRetencao, setVerTabelaRetencao] = useState(false);
  const [todosDias, setTodosDias] = useState(false);
  const [invest, setInvest] = useState({ total: "", linhas: {} });
  const [fechadas, setFechadas] = useState({ config: true });
  const [editandoVinculo, setEditandoVinculo] = useState(false);

  useEffect(
    function () {
      if (!router.isReady || hidratado) return;
      var p = lerPeriodoInicial(router.query, dataInicio, dataFim);
      setDataInicio(p.inicio);
      setDataFim(p.fim);
      var site = router.query.site || lerSiteInicial(router.query) || "";
      setEscolha({ site: site === "todas" ? "" : site, video: router.query.video || "" });
      setHidratado(true);
    },
    [router.isReady]
  );

  useEffect(
    function () {
      if (!hidratado || dataInicio > dataFim) return;
      salvarPeriodo(dataInicio, dataFim);
      var cancelado = false;
      setCarregando(true);
      setErro("");
      var url =
        "/api/vsl?inicio=" + dataInicio + "&fim=" + dataFim +
        (escolha.site ? "&site=" + encodeURIComponent(escolha.site) : "") +
        (escolha.video ? "&video=" + encodeURIComponent(escolha.video) : "");
      buscarJson(url)
        .then(function (json) {
          if (cancelado) return;
          setDados(json);
          setCarregando(false);
          if (json.selecionada) {
            var q = Object.assign({}, router.query, {
              site: json.selecionada.site,
              video: json.selecionada.videoId,
              inicio: dataInicio,
              fim: dataFim,
            });
            router.replace({ pathname: router.pathname, query: q }, undefined, { shallow: true });
            // Sem pitch configurado, a configuração já abre (é o primeiro passo).
            setFechadas(function (f) {
              return Object.assign({}, f, { config: !!json.config.pitchSegundos });
            });
          }
        })
        .catch(function (e) {
          if (cancelado) return;
          setDados(null);
          setErro(e.message);
          setCarregando(false);
        });
      return function () {
        cancelado = true;
      };
    },
    [hidratado, dataInicio, dataFim, escolha.site, escolha.video, recarregar]
  );

  var sel = dados && dados.selecionada;
  var chave = sel ? chaveInvest(sel, dataInicio, dataFim) : null;

  // Campanhas da Meta vinculadas à VSL (ou à LP dela): com elas, o
  // investimento vem sozinho da aba Anúncios em vez de ser digitado.
  var vinculo = useVinculo(sel ? sel.site : "", sel ? sel.videoId : "", dataInicio, dataFim);
  var vd = vinculo.dados;
  var vinculoAtivo = !!(vd && vd.disponivel && vd.vinculo && vd.vinculo.efetivas.length && vd.metricas);
  var podeVincular = !!(vd && vd.metaConfigurado && vd.disponivel);
  var mVinc = vinculoAtivo ? vd.metricas : null;

  useEffect(
    function () {
      if (chave) setInvest(lerInvest(chave));
    },
    [chave]
  );

  function mudarInvest(novo) {
    setInvest(novo);
    if (chave) salvarInvest(chave, novo);
  }

  function aplicarAtalho(dias) {
    setDataInicio(formatarData(new Date(Date.now() - dias * 24 * 60 * 60 * 1000)));
    setDataFim(formatarData(new Date()));
  }

  function alternar(id) {
    setFechadas(function (f) {
      return Object.assign({}, f, { [id]: !f[id] });
    });
  }

  // Lista do seletor agrupada por LP.
  var porLP = {};
  ((dados && dados.vsls) || []).forEach(function (v) {
    (porLP[v.siteNome] = porLP[v.siteNome] || []).push(v);
  });

  var k = dados && dados.kpis;
  var temPitch = !!(dados && dados.pitchPct != null);
  var metas = dados && dados.config ? dados.config.metas : null;
  var investTotal = mVinc ? mVinc.investimento : lerReais(invest.total);
  var diag = k ? diagnosticar(k, metas, temPitch, investTotal, dados.config.valorConversao) : null;
  var serie = function (campo) {
    return dados ? dados.diario.map(function (d) { return d[campo]; }) : [];
  };
  var seriePlay = dados ? dados.diario.map(function (d) { return pct(d.plays, d.visitantes) || 0; }) : [];
  var seriePitch = dados ? dados.diario.map(function (d) { return pct(d.pitch, d.plays) || 0; }) : [];

  var linhasDim = dados ? dados.porOrigem[dimensao] || [] : [];
  var investLinhas = (invest.linhas && invest.linhas[dimensao]) || {};
  var somaLinhas = Object.keys(investLinhas).reduce(function (s, c) {
    return s + (lerReais(investLinhas[c]) || 0);
  }, 0);

  return (
    <Shell
      titulo="VSL"
      subtitulo="Tudo da VSL num lugar: quem dá play, até onde assiste, quem clica, quem compra e se o tráfego se paga"
      filtro={{ site: sel ? sel.site : "", inicio: dataInicio, fim: dataFim }}
    >
      <div className="barra-filtros">
        <div className="filtros">
          <span className="select-lp">
            <select
              value={sel ? sel.site + "\u0000" + sel.videoId : ""}
              onChange={function (e) {
                var p = e.target.value.split("\u0000");
                setEscolha({ site: p[0], video: p[1] || "" });
              }}
              aria-label="VSL"
            >
              {!sel && <option value="">Nenhuma VSL no período</option>}
              {Object.keys(porLP).map(function (lp) {
                return (
                  <optgroup key={lp} label={lp}>
                    {porLP[lp].map(function (v) {
                      return (
                        <option key={v.site + v.videoId} value={v.site + "\u0000" + v.videoId}>
                          {nomeDaVsl(v)} · {fmtN(v.plays)} plays
                        </option>
                      );
                    })}
                  </optgroup>
                );
              })}
            </select>
          </span>
          <input type="date" value={dataInicio} onChange={function (e) { setDataInicio(e.target.value); }} aria-label="Início" />
          <input type="date" value={dataFim} onChange={function (e) { setDataFim(e.target.value); }} aria-label="Fim" />
          <div className="atalhos">
            <button className="btn-atalho" onClick={function () { aplicarAtalho(1); }}>Ontem e hoje</button>
            <button className="btn-atalho" onClick={function () { aplicarAtalho(7); }}>7 dias</button>
            <button className="btn-atalho" onClick={function () { aplicarAtalho(30); }}>30 dias</button>
          </div>
        </div>
      </div>

      {carregando && <Esqueleto cartoes={6} secoes={3} />}

      {!carregando && erro && (
        <EstadoVazio titulo="Não foi possível carregar a VSL" texto={erro + ". Tente recarregar a página em instantes."} />
      )}

      {!carregando && dados && !sel && (
        <EstadoVazio
          icone="play"
          titulo="Nenhuma VSL com play nesse período"
          texto="Vídeos do YouTube são medidos sozinhos. Pra VSL hospedada na própria LP, chame relinqTrackVideo(elementoDoVideo, 'nome-da-vsl') depois do tracker.js (com { somenteComSom: true } se ela começa com prévia muda). Veja o README."
        />
      )}

      {!carregando && dados && sel && (
        <>
          <section className={"vsl-veredito vsl-" + COR_STATUS[diag.status]}>
            <div className="vsl-veredito-topo">
              <span className={"selo-status selo-" + (diag.status === "bom" ? "ok" : COR_STATUS[diag.status])}>
                {ROTULO_STATUS[diag.status]}
              </span>
              <h2>{diag.titulo}</h2>
            </div>
            <ul>
              {diag.motivos.map(function (m, i) {
                return <li key={i}>{m}</li>;
              })}
            </ul>
            <div className="vsl-financeiro">
              {mVinc ? (
                <div className="vsl-invest">
                  <span>Investimento na Meta no período</span>
                  <div className={vinc.investMeta}>
                    <strong>{dinheiro(mVinc.moeda)(mVinc.investimento)}</strong>
                    <small title={vd.vinculo.efetivas.map(function (c) { return c.nome; }).join("\n")}>
                      {textoVinculo(vd.vinculo, true)}
                    </small>
                  </div>
                  <button
                    type="button"
                    className={"link-acao " + vinc.linkVincular}
                    onClick={function () {
                      setEditandoVinculo(true);
                    }}
                  >
                    <Icone nome="lapis" tamanho={12} /> Trocar campanhas
                  </button>
                </div>
              ) : (
              <label className="vsl-invest">
                <span>Investimento em anúncio no período (R$)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="ex: 3.500,00"
                  value={invest.total}
                  onChange={function (e) {
                    mudarInvest(Object.assign({}, invest, { total: e.target.value }));
                  }}
                />
                {somaLinhas > 0 && Math.abs(somaLinhas - (investTotal || 0)) > 0.009 && (
                  <button
                    type="button"
                    className="link-acao"
                    onClick={function () {
                      mudarInvest(Object.assign({}, invest, { total: nf2.format(somaLinhas) }));
                    }}
                  >
                    usar a soma da tabela por {DIMENSOES.filter(function (d) { return d.chave === dimensao; })[0].rotulo.toLowerCase()} ({fmtBRL(somaLinhas)})
                  </button>
                )}
                {podeVincular && (
                  <button
                    type="button"
                    className={"link-acao " + vinc.linkVincular}
                    onClick={function (e) {
                      e.preventDefault();
                      setEditandoVinculo(true);
                    }}
                  >
                    <Icone nome="megafone" tamanho={12} /> Puxar da Meta: vincular campanhas
                  </button>
                )}
              </label>
              )}
              {mVinc && (
                <div className="vsl-fin-item">
                  <span>Cliques no link</span>
                  <strong>{fmtN(mVinc.cliquesLink)}</strong>
                  <em>CPC {dinheiro(mVinc.moeda)(mVinc.cpc)}</em>
                </div>
              )}
              <div className="vsl-fin-item">
                <span>Conversões</span>
                <strong>{fmtN(k.conversoes)}</strong>
              </div>
              <div className="vsl-fin-item">
                <span>Custo por conversão</span>
                <strong>{fmtBRL(diag.financeiro.cpa)}</strong>
                {diag.financeiro.valorConversao != null && (
                  <em>máximo: {fmtBRL(diag.financeiro.valorConversao / metas.roas)}</em>
                )}
              </div>
              <div className="vsl-fin-item">
                <span>Receita</span>
                <strong>{fmtBRL(diag.financeiro.receita)}</strong>
                {diag.financeiro.valorConversao == null && <em>informe o valor da conversão</em>}
              </div>
              <div className="vsl-fin-item">
                <span>ROAS</span>
                <strong>{fmtRoas(diag.financeiro.roas)}</strong>
                <em>meta: {fmtRoas(metas.roas)}</em>
              </div>
              <div className="vsl-fin-item">
                <span>Resultado</span>
                <strong className={diag.financeiro.lucro == null ? "" : diag.financeiro.lucro >= 0 ? "vsl-positivo" : "vsl-negativo"}>
                  {fmtBRL(diag.financeiro.lucro)}
                </strong>
              </div>
            </div>
          </section>

          <div className="cards">
            <CartaoKpi
              rotulo="Visitantes"
              valor={fmtN(k.visitantes)}
              acento="#94a3b8"
              serie={serie("visitantes")}
              secundario={dados.config.nome || sel.videoId}
            />
            <CartaoKpi
              rotulo="Taxa de play"
              valor={fmtPct(pct(k.plays, k.visitantes))}
              acento="#5e6ad2"
              serie={seriePlay}
              secundario={fmtN(k.plays) + " deram play · meta " + fmtPct(metas.play)}
            />
            {temPitch ? (
              <CartaoKpi
                rotulo="Retenção no pitch"
                valor={fmtPct(pct(k.chegaramPitch, k.plays))}
                acento="#e0a43a"
                serie={seriePitch}
                secundario={fmtN(k.chegaramPitch) + " chegaram na oferta (" + segundosParaTempo(dados.config.pitchSegundos) + ")"}
              />
            ) : (
              <CartaoKpi
                rotulo="Assistiram até o fim"
                valor={fmtPct(pct(k.completaram, k.plays))}
                acento="#e0a43a"
                secundario="configure o pitch pra ver a retenção na oferta"
              />
            )}
            <CartaoKpi
              rotulo="Tempo médio assistido"
              valor={k.tempoMedioAssistido != null ? segundosParaTempo(k.tempoMedioAssistido) : fmtPct(k.pctMedioAssistido)}
              acento="#3a9fd0"
              secundario={
                (k.tempoMedioAssistido != null ? fmtPct(k.pctMedioAssistido) + " do vídeo" : "do vídeo") +
                (dados.duracao ? " de " + segundosParaTempo(dados.duracao) : "")
              }
            />
            <CartaoKpi
              rotulo="Clicaram no CTA"
              valor={fmtN(k.ctaTotal)}
              acento="#9a86ec"
              serie={serie("cta")}
              secundario={fmtPct(pct(k.ctaTotal, k.visitantes)) + " dos visitantes"}
            />
            <CartaoKpi
              rotulo="Conversões"
              valor={fmtN(k.conversoes)}
              acento="#3fb67b"
              serie={serie("conversoes")}
              secundario={
                dados.eventoConversaoUsado
                  ? fmtPct(pct(k.conversoes, k.visitantes)) + " dos visitantes · " + dados.eventoConversaoUsado
                  : "nenhum evento de conversão encontrado"
              }
            />
          </div>

          <Secao
            id="funil"
            titulo="Funil da VSL"
            aberta={!fechadas.funil}
            aoAlternar={alternar}
            extra={<Ajuda texto="Cada etapa conta pessoas (não sessões). A taxa é sobre a etapa anterior e é comparada com a meta da VSL. Cliques e conversões aqui são só de quem passou pelas etapas anteriores." />}
          >
            {diag.gargalo && (
              <p className="funil-insight">
                <span>
                  ⚠ Maior gargalo: <strong>{diag.gargalo.rotulo}</strong>, {fmtPct(diag.gargalo.taxa)} contra meta de{" "}
                  {fmtPct(diag.gargalo.meta)}.
                </span>
              </p>
            )}
            <div className="funil">
              {diag.etapas.map(function (e) {
                var ehGargalo = diag.gargalo && diag.gargalo.chave === e.chave;
                var cor = e.taxa == null ? "#94a3b8" : !e.amostraOk ? "#94a3b8" : e.abaixoDaMeta ? "#eb6062" : "#3fb67b";
                return (
                  <div className="funil-etapa" key={e.chave}>
                    <div className="funil-nome-wrap">
                      <span className="funil-nome">
                        {e.rotulo}
                        {ehGargalo && <span className="selo-gargalo">maior gargalo</span>}
                      </span>
                      {e.meta != null && <span className="funil-nome-original">meta: {fmtPct(e.meta)} da etapa anterior</span>}
                    </div>
                    <div className="funil-trilha">
                      <div className="funil-barra" style={{ width: Math.max(e.doTopo || 0, 1.5) + "%", background: cor }} />
                    </div>
                    <div className="funil-numeros">
                      <span className="funil-valor">{fmtN(e.valor)}</span>
                      <span className="funil-info">
                        {e.taxa == null ? "base do funil" : fmtPct(e.taxa) + " da etapa anterior"}
                        {e.taxa != null && !e.amostraOk ? " · amostra pequena" : ""}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </Secao>

          <Secao
            id="retencao"
            titulo="Curva de retenção"
            aberta={!fechadas.retencao}
            aoAlternar={alternar}
            extra={
              <div className="seletor-viz">
                <button type="button" className={"seletor-viz-btn" + (!verTabelaRetencao ? " ativo" : "")} onClick={function () { setVerTabelaRetencao(false); }}>
                  Gráfico
                </button>
                <button type="button" className={"seletor-viz-btn" + (verTabelaRetencao ? " ativo" : "")} onClick={function () { setVerTabelaRetencao(true); }}>
                  Tabela
                </button>
              </div>
            }
          >
            {k.plays === 0 ? (
              <p className="vazio">Ninguém deu play nesse período.</p>
            ) : verTabelaRetencao ? (
              <table>
                <thead>
                  <tr>
                    <th>Ponto do vídeo</th>
                    <th style={{ textAlign: "right" }}>Pessoas</th>
                    <th style={{ textAlign: "right" }}>% dos plays</th>
                  </tr>
                </thead>
                <tbody>
                  {[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(function (i) {
                    return (
                      <tr key={i}>
                        <td>
                          {dados.duracao ? segundosParaTempo((i / 100) * dados.duracao) + " · " : ""}
                          {i}%
                        </td>
                        <td style={{ textAlign: "right" }}>{fmtN(dados.retencao[i])}</td>
                        <td style={{ textAlign: "right" }}>{fmtPct(pct(dados.retencao[i], k.plays))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <GraficoRetencao
                retencao={dados.retencao}
                duracao={dados.duracao}
                pitchPct={dados.pitchPct}
                chegaramPitch={k.chegaramPitch}
              />
            )}

            {k.plays > 0 && (
              <div className="vsl-quedas">
                <h3 className="grafico-subtitulo">Onde mais gente sai</h3>
                <ol>
                  {maioresQuedas(dados.retencao, 3).map(function (t) {
                    var trecho = dados.duracao
                      ? segundosParaTempo((t.de / 100) * dados.duracao) + " a " + segundosParaTempo((t.ate / 100) * dados.duracao)
                      : t.de + "% a " + t.ate + "%";
                    return (
                      <li key={t.de}>
                        <strong>{trecho}</strong>: saem {fmtPct(t.perda)} de quem deu play
                        {temPitch && t.ate <= dados.pitchPct ? " (antes do pitch)" : ""}
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}

            <p className="valor-secundario" style={{ marginTop: 12 }}>
              {dados.precisao.comSegundos > 0
                ? fmtN(dados.precisao.comSegundos) + " de " + fmtN(dados.precisao.espectadores) + " plays têm o segundo exato em que a pessoa parou; "
                : "Nenhum play ainda tem o segundo exato (o tracker.js novo manda isso); "}
              os outros contam pelos marcos de 10% e podem aparecer um pouco antes do ponto real.
              {!dados.duracao && " Sem a duração do vídeo, o eixo mostra % em vez de minutos: informe em Configurar VSL."}
            </p>
          </Secao>

          <div className="grade-2">
            <Secao
              id="assistido"
              titulo="Conversão por quanto assistiu"
              aberta={!fechadas.assistido}
              aoAlternar={alternar}
              extra={<Ajuda texto="Mostra se o vídeo vende: se quem assiste mais compra mais, vale levar mais gente até o pitch." />}
            >
              <table>
                <thead>
                  <tr>
                    <th>Assistiu</th>
                    <th style={{ textAlign: "right" }}>Pessoas</th>
                    <th style={{ textAlign: "right" }}>CTA</th>
                    <th style={{ textAlign: "right" }}>Conversão</th>
                  </tr>
                </thead>
                <tbody>
                  {dados.porAssistido.map(function (f) {
                    return (
                      <tr key={f.chave}>
                        <td>{f.rotulo}</td>
                        <td style={{ textAlign: "right" }}>{fmtN(f.pessoas)}</td>
                        <td style={{ textAlign: "right" }}>{fmtPct(pct(f.cta, f.pessoas))}</td>
                        <td style={{ textAlign: "right" }}>
                          {fmtPct(pct(f.conversoes, f.pessoas))} <span className="valor-secundario">({fmtN(f.conversoes)})</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Secao>

            <Secao id="diario" titulo="Dia a dia" aberta={!fechadas.diario} aoAlternar={alternar}>
              {dados.diario.length === 0 ? (
                <p className="vazio">Sem dias com visita no período.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Dia</th>
                      <th style={{ textAlign: "right" }}>Visitantes</th>
                      <th style={{ textAlign: "right" }}>Play</th>
                      {temPitch && <th style={{ textAlign: "right" }}>Pitch</th>}
                      <th style={{ textAlign: "right" }}>CTA</th>
                      <th style={{ textAlign: "right" }}>Conv.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dados.diario
                      .slice()
                      .reverse()
                      .slice(0, todosDias ? undefined : 14)
                      .map(function (d) {
                        return (
                          <tr key={d.chave}>
                            <td>{diaBR(d.chave)}</td>
                            <td style={{ textAlign: "right" }}>{fmtN(d.visitantes)}</td>
                            <td style={{ textAlign: "right" }}>{fmtPct(pct(d.plays, d.visitantes))}</td>
                            {temPitch && <td style={{ textAlign: "right" }}>{fmtPct(pct(d.pitch, d.plays))}</td>}
                            <td style={{ textAlign: "right" }}>{fmtN(d.cta)}</td>
                            <td style={{ textAlign: "right" }}>{fmtN(d.conversoes)}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              )}
              {dados.diario.length > 14 && (
                <button
                  type="button"
                  className="btn-atalho"
                  style={{ marginTop: 10 }}
                  onClick={function () {
                    setTodosDias(!todosDias);
                  }}
                >
                  {todosDias ? "Ver só os últimos 14 dias" : "Ver os " + dados.diario.length + " dias"}
                </button>
              )}
              <p className="valor-secundario" style={{ marginTop: 10 }}>
                Cada pessoa entra no dia da primeira visita; play, pitch, clique e conversão contam pra esse dia.
              </p>
            </Secao>
          </div>

          <Secao
            id="origem"
            titulo="Por origem do tráfego"
            aberta={!fechadas.origem}
            aoAlternar={alternar}
            extra={
              <div className="seletor-viz">
                {DIMENSOES.map(function (d) {
                  return (
                    <button
                      key={d.chave}
                      type="button"
                      className={"seletor-viz-btn" + (dimensao === d.chave ? " ativo" : "")}
                      onClick={function () {
                        setDimensao(d.chave);
                      }}
                    >
                      {d.rotulo}
                    </button>
                  );
                })}
              </div>
            }
          >
            <p className="valor-secundario" style={{ marginBottom: 12 }}>
              Preencha o investimento de cada linha pra ver custo por conversão e ROAS por {dimensao === "fonte" ? "fonte" : dimensao}.
              Campanha e criativo vêm de utm_campaign e utm_content do link do anúncio.
            </p>
            <table>
              <thead>
                <tr>
                  <th>{DIMENSOES.filter(function (d) { return d.chave === dimensao; })[0].rotulo}</th>
                  <th style={{ textAlign: "right" }}>Visitantes</th>
                  <th style={{ textAlign: "right" }}>Play</th>
                  <th style={{ textAlign: "right" }}>{temPitch ? "Pitch" : "Assistido"}</th>
                  <th style={{ textAlign: "right" }}>CTA</th>
                  <th style={{ textAlign: "right" }}>Conversões</th>
                  <th style={{ textAlign: "right" }}>Investimento</th>
                  <th style={{ textAlign: "right" }}>CPA</th>
                  <th style={{ textAlign: "right" }}>ROAS</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {linhasDim.slice(0, 40).map(function (l) {
                  var fin = calcularFinanceiro(l.conversoes, lerReais(investLinhas[l.chave]), dados.config.valorConversao);
                  var pouca = l.plays < BASE_MINIMA_ETAPA;
                  return (
                    <tr key={l.chave}>
                      <td title={l.chave} className="vsl-celula-nome">
                        {l.chave}
                      </td>
                      <td style={{ textAlign: "right" }}>{fmtN(l.visitantes)}</td>
                      <td style={{ textAlign: "right" }}>{fmtPct(pct(l.plays, l.visitantes))}</td>
                      <td style={{ textAlign: "right" }} title={pouca ? "Menos de " + BASE_MINIMA_ETAPA + " plays: número instável" : ""}>
                        {temPitch
                          ? fmtPct(pct(l.pitch, l.plays))
                          : l.tempoMedioAssistido != null
                          ? segundosParaTempo(l.tempoMedioAssistido)
                          : "—"}
                        {pouca && l.plays > 0 ? " *" : ""}
                      </td>
                      <td style={{ textAlign: "right" }}>{fmtN(l.cta)}</td>
                      <td style={{ textAlign: "right" }}>
                        {fmtN(l.conversoes)} <span className="valor-secundario">({fmtPct(pct(l.conversoes, l.visitantes))})</span>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="vsl-invest-linha"
                          placeholder="R$"
                          aria-label={"Investimento em " + l.chave}
                          value={investLinhas[l.chave] || ""}
                          onChange={function (e) {
                            var linhas = Object.assign({}, invest.linhas || {});
                            linhas[dimensao] = Object.assign({}, linhas[dimensao] || {}, { [l.chave]: e.target.value });
                            mudarInvest(Object.assign({}, invest, { linhas: linhas }));
                          }}
                        />
                      </td>
                      <td style={{ textAlign: "right" }}>{fmtBRL(fin.cpa)}</td>
                      <td style={{ textAlign: "right" }}>{fmtRoas(fin.roas)}</td>
                      <td>
                        <SituacaoLinha fin={fin} metas={metas} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {linhasDim.length > 40 && (
              <p className="valor-secundario" style={{ marginTop: 8 }}>
                Mostrando as 40 com mais visitantes de {fmtN(linhasDim.length)}.
              </p>
            )}
            <p className="valor-secundario" style={{ marginTop: 8 }}>
              * menos de {BASE_MINIMA_ETAPA} plays: número ainda instável. O investimento fica salvo só neste navegador, por VSL e período.
            </p>
          </Secao>

          <Secao id="config" titulo="Configurar VSL" aberta={!fechadas.config} aoAlternar={alternar}>
            <FormConfig
              dados={dados}
              aoSalvar={function () {
                setRecarregar(function (n) {
                  return n + 1;
                });
              }}
            />
          </Secao>
        </>
      )}
      {editandoVinculo && sel && (
        <EditorVinculo
          site={sel.site}
          video={sel.videoId}
          titulo={((dados.config && dados.config.nome) || nomeDaVsl(sel)) + " · " + (sel.siteNome || sel.site)}
          aoFechar={function () {
            setEditandoVinculo(false);
          }}
          aoSalvar={vinculo.recarregar}
        />
      )}
    </Shell>
  );
}
