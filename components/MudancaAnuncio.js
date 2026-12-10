// Janela de mudança de uma campanha/conjunto/anúncio da Meta (aba /anuncios,
// só admin). Lê o estado na Meta na hora, deixa escolher pausar/reativar ou
// um orçamento diário novo, mostra o antes → depois pra confirmar e só então
// envia. As regras de verdade (limites, conferência, auditoria) ficam no
// servidor, em lib/metaEscrita.js.
import { useEffect, useRef, useState } from "react";
import Icone from "./Icones";
import { buscarJson } from "../lib/buscarJson";
import estilos from "../styles/anuncios.module.css";

var NOME_NIVEL = { campanha: "campanha", conjunto: "conjunto", anuncio: "anúncio" };
var TEXTO_CONFIRMAR = {
  pausar: {
    campanha: "Pausar esta campanha e tudo dentro dela. Para de gastar na hora.",
    conjunto: "Pausar este conjunto e os anúncios dele. Para de gastar na hora.",
    anuncio: "Pausar este anúncio. Para de gastar na hora.",
  },
  reativar: {
    campanha: "Reativar esta campanha. Volta a gastar assim que a Meta liberar a entrega.",
    conjunto: "Reativar este conjunto. Volta a gastar assim que a Meta liberar a entrega.",
    anuncio: "Reativar este anúncio. Volta a gastar assim que a Meta liberar a entrega.",
  },
};
var ROTULO_STATUS = { ACTIVE: "Ativo", PAUSED: "Pausado", ARCHIVED: "Arquivado", DELETED: "Excluído" };
var ROTULO_EFETIVO = {
  ACTIVE: "no ar",
  PAUSED: "pausado",
  CAMPAIGN_PAUSED: "campanha pausada",
  ADSET_PAUSED: "conjunto pausado",
  IN_PROCESS: "processando",
  WITH_ISSUES: "com problemas",
  DISAPPROVED: "reprovado",
  PENDING_REVIEW: "em análise",
  PENDING_BILLING_INFO: "pagamento pendente",
};

function dinheiro(moeda) {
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

function lerValor(texto) {
  var t = String(texto || "").trim().replace(/\s/g, "");
  // "1.234,56" ou "1234,56" ou "1234.56"
  if (t.indexOf(",") >= 0) t = t.replace(/\./g, "").replace(",", ".");
  var n = Number(t);
  return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

// Botões de ação de uma linha (tabela da aba e lista de pausadas).
// status: o status que a linha mostra (efetivo); orcTexto: "R$ 150,00/dia"
// quando o orçamento diário é deste nível. aoAbrir({ ...alvo, intencao }).
export function AcoesLinha({ nivel, id, nome, status, orcTexto, aoAbrir }) {
  if (!id || !/^\d+$/.test(String(id))) return null;
  function abrir(intencao) {
    return function () {
      aoAbrir({ nivel: nivel, id: String(id), nome: nome, intencao: intencao });
    };
  }
  var nomeNivel = NOME_NIVEL[nivel];
  return (
    <span className={estilos.acoesLinha}>
      {status === "ACTIVE" && (
        <button type="button" className={estilos.acao} onClick={abrir("pausar")} title={"Pausar " + nomeNivel + " na Meta"}>
          <Icone nome="pausa" tamanho={12} /> Pausar
        </button>
      )}
      {status === "PAUSED" && (
        <button
          type="button"
          className={estilos.acao + " " + estilos.acaoReativar}
          onClick={abrir("reativar")}
          title={"Reativar " + nomeNivel + " na Meta"}
        >
          <Icone nome="play" tamanho={12} /> Reativar
        </button>
      )}
      {orcTexto && (
        <button type="button" className={estilos.acao} onClick={abrir("orcamento")} title="Mudar o orçamento diário na Meta">
          <Icone nome="lapis" tamanho={12} /> {orcTexto}
        </button>
      )}
      {status !== "ACTIVE" && status !== "PAUSED" && !orcTexto && (
        <button type="button" className={estilos.acao} onClick={abrir(null)} title={"Ver o estado na Meta e mudar"}>
          <Icone nome="lapis" tamanho={12} /> Alterar
        </button>
      )}
    </span>
  );
}

export default function MudancaAnuncio({ alvo, aoFechar, aoMudar }) {
  const [objeto, setObjeto] = useState(null);
  const [erro, setErro] = useState("");
  const [etapa, setEtapa] = useState("escolher"); // escolher | confirmar | feito
  const [acao, setAcao] = useState(null);
  const [valorTexto, setValorTexto] = useState("");
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const campoOrc = useRef(null);
  const intencaoUsada = useRef(false);

  // Abriu por "Pausar"/"Reativar": se a Meta confirma o estado esperado, vai
  // direto pra confirmação (o antes → depois continua vindo da leitura de agora).
  // Abriu pelo orçamento: foca o campo.
  useEffect(
    function () {
      if (!objeto || intencaoUsada.current) return;
      intencaoUsada.current = true;
      if (alvo.intencao === "pausar" && objeto.status === "ACTIVE") revisar("pausar");
      else if (alvo.intencao === "reativar" && objeto.status === "PAUSED") revisar("reativar");
      else if (alvo.intencao === "orcamento" && campoOrc.current) campoOrc.current.focus();
    },
    [objeto]
  );

  useEffect(
    function () {
      var cancelado = false;
      buscarJson("/api/anuncios-mudar?nivel=" + alvo.nivel + "&id=" + encodeURIComponent(alvo.id))
        .then(function (j) {
          if (!cancelado) setObjeto(j.objeto);
        })
        .catch(function (e) {
          if (!cancelado) setErro(e.message);
        });
      return function () {
        cancelado = true;
      };
    },
    [alvo.nivel, alvo.id]
  );

  useEffect(
    function () {
      function tecla(e) {
        if (e.key === "Escape" && !enviando) fechar();
      }
      window.addEventListener("keydown", tecla);
      return function () {
        window.removeEventListener("keydown", tecla);
      };
    },
    [enviando, etapa]
  );

  function fechar() {
    if (etapa === "feito") aoMudar();
    aoFechar();
  }

  var brl = dinheiro(objeto && objeto.moeda);
  var valor = lerValor(valorTexto);
  var nomeNivel = NOME_NIVEL[alvo.nivel];

  var erroValor = null;
  if (objeto && objeto.podeOrcamento && valorTexto) {
    if (valor == null) erroValor = "Valor inválido";
    else if (valor === objeto.orcDiario) erroValor = "Igual ao atual";
    else if (objeto.limites.ateValor != null && valor > objeto.limites.ateValor + 0.001)
      erroValor =
        "Máximo " +
        brl(objeto.limites.ateValor) +
        (objeto.limites.maximo != null && objeto.limites.ateValor === objeto.limites.maximo
          ? " (teto do painel)"
          : " (+" + objeto.limites.aumentoMaxPct + "% de uma vez)");
  }

  function revisar(a) {
    setAcao(a);
    setErro("");
    setEtapa("confirmar");
  }

  function enviar() {
    setEnviando(true);
    setErro("");
    buscarJson("/api/anuncios-mudar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nivel: alvo.nivel,
        id: alvo.id,
        acao: acao,
        valor: acao === "orcamento" ? valor : undefined,
        esperado: { status: objeto.status, orcDiario: objeto.orcDiario },
        motivo: motivo.trim() || undefined,
      }),
    })
      .then(function (r) {
        setResultado(r);
        if (r.depois) setObjeto(r.depois);
        setEtapa("feito");
      })
      .catch(function (e) {
        setErro(e.message);
        // Mudou na Meta no meio tempo: recarrega o estado e volta pra escolha.
        if (e.status === 409) {
          setEtapa("escolher");
          buscarJson("/api/anuncios-mudar?nivel=" + alvo.nivel + "&id=" + encodeURIComponent(alvo.id))
            .then(function (j) {
              setObjeto(j.objeto);
            })
            .catch(function () {});
        }
      })
      .finally(function () {
        setEnviando(false);
      });
  }

  var deTexto = null;
  var paraTexto = null;
  var variacao = null;
  if (objeto && acao) {
    if (acao === "orcamento") {
      deTexto = brl(objeto.orcDiario) + "/dia";
      paraTexto = brl(valor) + "/dia";
      variacao = Math.round(((valor - objeto.orcDiario) / objeto.orcDiario) * 100);
    } else {
      deTexto = ROTULO_STATUS[objeto.status] || objeto.status;
      paraTexto = acao === "pausar" ? "Pausado" : "Ativo";
    }
  }

  return (
    <div
      className="modal-fundo"
      onClick={function () {
        if (!enviando) fechar();
      }}
    >
      <div
        className={"form-cadastro " + estilos.modalMudanca}
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-mudanca"
        onClick={function (e) {
          e.stopPropagation();
        }}
      >
        <h2 id="titulo-mudanca" style={{ marginTop: 0 }}>
          {etapa === "confirmar" ? "Confirmar mudança" : etapa === "feito" ? "Mudança feita" : "Alterar " + nomeNivel}
        </h2>
        <p className={estilos.mudancaNome} title={alvo.nome}>
          {(objeto && objeto.nome) || alvo.nome}
        </p>

        {!objeto && !erro && <p className="vazio">Lendo o estado atual na Meta…</p>}

        {erro && (
          <p className="login-erro" role="alert">
            {erro}
          </p>
        )}

        {objeto && etapa === "escolher" && (
          <>
            <dl className={estilos.mudancaDados}>
              <dt>Status</dt>
              <dd>
                {ROTULO_STATUS[objeto.status] || objeto.status}
                {objeto.statusEfetivo && objeto.statusEfetivo !== objeto.status && (
                  <span className={estilos.caminho}> · valendo agora: {ROTULO_EFETIVO[objeto.statusEfetivo] || objeto.statusEfetivo}</span>
                )}
              </dd>
              {alvo.nivel !== "anuncio" && (
                <>
                  <dt>Orçamento</dt>
                  <dd>
                    {objeto.orcDiario
                      ? brl(objeto.orcDiario) + "/dia"
                      : objeto.orcTotal
                      ? brl(objeto.orcTotal) + " no total"
                      : objeto.orcNaCampanha
                      ? "definido na campanha"
                      : "—"}
                  </dd>
                </>
              )}
            </dl>

            {objeto.avisos && objeto.avisos.length > 0 && (
              <ul className={estilos.mudancaAvisos}>
                {objeto.avisos.map(function (a) {
                  return <li key={a}>{a}</li>;
                })}
              </ul>
            )}

            {objeto.podeStatus && (
              <div className={estilos.mudancaBloco}>
                {objeto.status === "ACTIVE" ? (
                  <button type="button" className="btn btn-secundario" onClick={function () { revisar("pausar"); }}>
                    Pausar {nomeNivel}…
                  </button>
                ) : (
                  <button type="button" className="btn btn-secundario" onClick={function () { revisar("reativar"); }}>
                    Reativar {nomeNivel}…
                  </button>
                )}
              </div>
            )}

            {objeto.podeOrcamento && (
              <form
                className={estilos.mudancaBloco}
                onSubmit={function (e) {
                  e.preventDefault();
                  if (valor != null && !erroValor) revisar("orcamento");
                }}
              >
                <label htmlFor="orc-novo">Orçamento diário novo</label>
                <div className={estilos.mudancaLinha}>
                  <input
                    id="orc-novo"
                    ref={campoOrc}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder={String(objeto.orcDiario).replace(".", ",")}
                    value={valorTexto}
                    onChange={function (e) {
                      setValorTexto(e.target.value);
                    }}
                  />
                  <button type="submit" className="btn btn-secundario" disabled={valor == null || !!erroValor}>
                    Revisar…
                  </button>
                </div>
                <p className={estilos.mudancaDica}>
                  {erroValor || "Até " + brl(objeto.limites.ateValor) + " de uma vez. Pra baixar não há limite."}
                </p>
              </form>
            )}

            {!objeto.podeStatus && !objeto.podeOrcamento && (
              <p className="vazio">Nada que dê pra mudar por aqui. Use o Gerenciador de Anúncios.</p>
            )}

            <div className={estilos.mudancaBotoes}>
              <button type="button" className="btn-atalho" onClick={fechar}>
                Fechar
              </button>
            </div>
          </>
        )}

        {objeto && etapa === "confirmar" && (
          <>
            <p className={estilos.mudancaResumo}>
              {acao === "orcamento"
                ? "Mudar o orçamento diário. A Meta aplica na hora e pode reiniciar o aprendizado se a mudança for grande."
                : TEXTO_CONFIRMAR[acao][alvo.nivel]}
            </p>
            <div className={estilos.mudancaAntesDepois}>
              <span>{deTexto}</span>
              <span aria-hidden="true">→</span>
              <strong>{paraTexto}</strong>
              {variacao != null && (
                <span className={estilos.caminho}>
                  ({variacao > 0 ? "+" : ""}
                  {variacao}%)
                </span>
              )}
            </div>
            <label htmlFor="motivo-mudanca">Motivo (opcional, vai pro histórico)</label>
            <input
              id="motivo-mudanca"
              maxLength={200}
              value={motivo}
              placeholder="ex.: CPA acima da meta há 3 dias"
              onChange={function (e) {
                setMotivo(e.target.value);
              }}
            />
            <div className={estilos.mudancaBotoes}>
              <button type="button" className={"btn " + (acao === "pausar" ? estilos.btnPerigo : "")} onClick={enviar} disabled={enviando}>
                {enviando ? "Enviando pra Meta…" : "Confirmar e enviar pra Meta"}
              </button>
              <button
                type="button"
                className="btn-atalho"
                disabled={enviando}
                onClick={function () {
                  setEtapa("escolher");
                  setErro("");
                }}
              >
                Voltar
              </button>
            </div>
          </>
        )}

        {etapa === "feito" && resultado && (
          <>
            <div className={estilos.aviso + " " + (resultado.confirmado ? estilos.avisoOk : "")} role="status">
              {resultado.confirmado
                ? "A Meta confirma: " +
                  (acao === "orcamento" ? brl(resultado.depois.orcDiario) + "/dia" : ROTULO_STATUS[resultado.depois.status] || resultado.depois.status) +
                  "."
                : "A Meta aceitou o pedido, mas ainda não mostra o valor novo. Confira no Gerenciador em alguns minutos."}
            </div>
            {resultado.depois && resultado.depois.avisos && acao === "reativar" && resultado.depois.avisos.length > 0 && (
              <ul className={estilos.mudancaAvisos}>
                {resultado.depois.avisos.map(function (a) {
                  return <li key={a}>{a}</li>;
                })}
              </ul>
            )}
            <p className={estilos.mudancaDica}>Registrado no histórico com seu nome.</p>
            <div className={estilos.mudancaBotoes}>
              <button type="button" className="btn" onClick={fechar}>
                Fechar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
