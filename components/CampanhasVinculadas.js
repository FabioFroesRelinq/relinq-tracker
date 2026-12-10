// Campanhas da Meta vinculadas a uma LP ou VSL (lib/vinculos.js):
//   useVinculo   -> busca o vínculo e os números das campanhas no período
//   EditorVinculo -> janela pra escolher as campanhas
//   FaixaMeta    -> faixa do Painel por LP (investimento, cliques, CPC, custo por resultado)
import { useEffect, useState } from "react";
import Ajuda from "./Ajuda";
import Icone from "./Icones";
import { buscarJson } from "../lib/buscarJson";
import estilos from "../styles/vinculos.module.css";

const nf = new Intl.NumberFormat("pt-BR");
const nf1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function dinheiro(moeda) {
  var f;
  try {
    f = new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda || "BRL" });
  } catch (e) {
    f = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  }
  return function (v) {
    return v == null || !isFinite(v) ? "—" : f.format(v);
  };
}

var STATUS = { ACTIVE: "no ar", PAUSED: "pausada", ARCHIVED: "arquivada", DELETED: "excluída" };

function url(site, video, inicio, fim, opcoes) {
  return (
    "/api/campanhas-vinculadas?site=" + encodeURIComponent(site) +
    (video ? "&video=" + encodeURIComponent(video) : "") +
    (inicio ? "&inicio=" + inicio + "&fim=" + fim : "") +
    (opcoes ? "&opcoes=1" : "")
  );
}

// { dados, erro, recarregar }. dados.vinculo.efetivas = campanhas que valem.
export function useVinculo(site, video, inicio, fim) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [versao, setVersao] = useState(0);
  useEffect(
    function () {
      if (!site || !inicio || !fim || inicio > fim) return;
      var cancelado = false;
      buscarJson(url(site, video, inicio, fim))
        .then(function (j) {
          if (!cancelado) {
            setDados(j);
            setErro("");
          }
        })
        .catch(function (e) {
          if (!cancelado) setErro(e.message);
        });
      return function () {
        cancelado = true;
      };
    },
    [site, video, inicio, fim, versao]
  );
  return {
    dados: dados,
    erro: erro,
    recarregar: function () {
      setVersao(function (v) {
        return v + 1;
      });
    },
  };
}

// "2 campanhas (da LP)" / "“[LEADS] Captação”" ... ehVsl: o vínculo pedido
// é de uma VSL (aí vale avisar quando as campanhas vêm da LP).
export function textoVinculo(vinculo, ehVsl) {
  if (!vinculo || !vinculo.efetivas.length) return "";
  var c = vinculo.efetivas;
  var base = c.length === 1 ? "“" + c[0].nome + "”" : c.length + " campanhas";
  return base + (ehVsl && vinculo.origem === "lp" ? " (da LP)" : "");
}

export function EditorVinculo({ site, video, titulo, aoFechar, aoSalvar }) {
  const [opcoes, setOpcoes] = useState(null);
  const [vinculo, setVinculo] = useState(null);
  const [marcadas, setMarcadas] = useState({});
  const [busca, setBusca] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(
    function () {
      buscarJson(url(site, video, null, null, true))
        .then(function (j) {
          if (!j.disponivel) {
            setErro("Falta rodar o db/migration-17.sql no banco (phpMyAdmin) pra vincular campanhas.");
            return;
          }
          setOpcoes(j.opcoes || []);
          setVinculo(j.vinculo);
          var m = {};
          j.vinculo.proprias.forEach(function (c) {
            m[c.id] = true;
          });
          setMarcadas(m);
        })
        .catch(function (e) {
          setErro(e.message);
        });
    },
    [site, video]
  );

  useEffect(
    function () {
      function tecla(e) {
        if (e.key === "Escape" && !salvando) aoFechar();
      }
      window.addEventListener("keydown", tecla);
      return function () {
        window.removeEventListener("keydown", tecla);
      };
    },
    [salvando]
  );

  function salvar() {
    setSalvando(true);
    setErro("");
    buscarJson("/api/campanhas-vinculadas", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        site: site,
        video: video || "",
        campanhas: Object.keys(marcadas).filter(function (id) {
          return marcadas[id];
        }),
      }),
    })
      .then(function () {
        aoSalvar();
        aoFechar();
      })
      .catch(function (e) {
        setErro(e.message);
        setSalvando(false);
      });
  }

  var termo = busca.trim().toLowerCase();
  // Vinculadas que não estão mais entre as conhecidas também aparecem (pra poder desmarcar).
  var lista = (opcoes || []).slice();
  if (vinculo) {
    vinculo.proprias.forEach(function (c) {
      if (!lista.some(function (o) { return o.id === c.id; })) lista.unshift({ id: c.id, nome: c.nome, status: c.status, gasto30: 0 });
    });
  }
  var visiveis = lista.filter(function (c) {
    return !termo || c.nome.toLowerCase().indexOf(termo) >= 0 || c.id.indexOf(termo) >= 0;
  });
  var qtd = Object.keys(marcadas).filter(function (id) {
    return marcadas[id];
  }).length;
  var brl = dinheiro("BRL");

  return (
    <div
      className="modal-fundo"
      onClick={function () {
        if (!salvando) aoFechar();
      }}
    >
      <div
        className={"form-cadastro " + estilos.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-vinculo"
        onClick={function (e) {
          e.stopPropagation();
        }}
      >
        <h2 id="titulo-vinculo" style={{ marginTop: 0 }}>
          Campanhas da Meta
        </h2>
        <p className={estilos.sub}>{titulo}</p>

        {!opcoes && !erro && <p className="vazio">Carregando as campanhas…</p>}
        {erro && (
          <p className="login-erro" role="alert">
            {erro}
          </p>
        )}

        {opcoes && (
          <>
            <p className={estilos.dica}>
              O investimento, os cliques e o CPC destas campanhas entram sozinhos nos números
              {video ? " desta VSL" : " desta LP"}.
              {video && vinculo && vinculo.daLp.length > 0 && (
                <>
                  {" "}
                  Sem nenhuma marcada, a VSL usa {vinculo.daLp.length === 1 ? "a campanha" : "as " + vinculo.daLp.length + " campanhas"} da LP.
                </>
              )}
              {video && vinculo && vinculo.daLp.length === 0 && <> Sem nenhuma marcada, a VSL fica sem investimento automático.</>}
            </p>
            {lista.length > 6 && (
              <input
                type="search"
                className={estilos.busca}
                placeholder="Buscar pelo nome"
                aria-label="Buscar campanha pelo nome"
                value={busca}
                onChange={function (e) {
                  setBusca(e.target.value);
                }}
              />
            )}
            {lista.length === 0 ? (
              <p className="vazio">
                Nenhuma campanha coletada ainda. Abra a aba Anúncios pra trazer as campanhas da Meta.
              </p>
            ) : (
              <ul className={estilos.lista}>
                {visiveis.map(function (c) {
                  return (
                    <li key={c.id}>
                      <label className={estilos.item}>
                        <input
                          type="checkbox"
                          checked={!!marcadas[c.id]}
                          onChange={function (e) {
                            var m = Object.assign({}, marcadas);
                            m[c.id] = e.target.checked;
                            setMarcadas(m);
                          }}
                        />
                        <span className={estilos.itemTexto}>
                          <span className={estilos.itemNome}>{c.nome}</span>
                          <span className={estilos.itemSub}>
                            {c.status ? STATUS[c.status] || c.status.toLowerCase() : "sem estado"}
                            {c.gasto30 > 0 ? " · " + brl(c.gasto30) + " nos últimos 30 dias" : ""}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className={estilos.botoes}>
              <button type="button" className="btn" onClick={salvar} disabled={salvando}>
                {salvando ? "Salvando…" : qtd ? "Vincular " + qtd + (qtd === 1 ? " campanha" : " campanhas") : "Salvar sem campanhas"}
              </button>
              <button type="button" className="btn-atalho" onClick={aoFechar} disabled={salvando}>
                Cancelar
              </button>
            </div>
          </>
        )}
        {erro && !opcoes && (
          <div className={estilos.botoes}>
            <button type="button" className="btn-atalho" onClick={aoFechar}>
              Fechar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// Faixa do Painel por LP. resultados: quantos resultados (meta da LP) no
// período; rotuloResultado: "conversão", "card"... (singular).
export function FaixaMeta({ site, nomeLP, inicio, fim, resultados, rotuloResultado }) {
  const v = useVinculo(site, "", inicio, fim);
  const [editando, setEditando] = useState(false);
  var d = v.dados;
  if (!d || !d.metaConfigurado) return null;

  var editor = editando && (
    <EditorVinculo
      site={site}
      video=""
      titulo={nomeLP}
      aoFechar={function () {
        setEditando(false);
      }}
      aoSalvar={v.recarregar}
    />
  );

  if (!d.disponivel || !d.vinculo.efetivas.length) {
    return (
      <div className={estilos.convite}>
        <Icone nome="megafone" tamanho={16} />
        <span>
          {d.disponivel
            ? "Vincule as campanhas da Meta desta LP pra ver aqui o investimento, o CPC e o custo por resultado."
            : "Pra vincular campanhas da Meta a esta LP, rode o db/migration-17.sql no banco."}
        </span>
        {d.disponivel && (
          <button type="button" className="btn-atalho" onClick={function () { setEditando(true); }}>
            Vincular campanhas
          </button>
        )}
        {editor}
      </div>
    );
  }

  var m = d.metricas;
  var brl = dinheiro(m && m.moeda);
  var custo = m && resultados > 0 ? m.investimento / resultados : null;
  return (
    <section className={"secao " + estilos.faixa}>
      <div className={estilos.faixaTopo}>
        <h2>
          Anúncios da Meta{" "}
          <Ajuda texto="Números das campanhas vinculadas a esta LP, no período (da aba Anúncios, no fuso da conta de anúncios). O custo por resultado divide o investimento pelos resultados da meta desta LP medidos pelo tracker (todos os visitantes, não só os que vieram dos anúncios)." />
        </h2>
        <span className={estilos.campanhas} title={d.vinculo.efetivas.map(function (c) { return c.nome; }).join("\n")}>
          {textoVinculo(d.vinculo)}
        </span>
        <button type="button" className={"link-acao " + estilos.editar} onClick={function () { setEditando(true); }}>
          <Icone nome="lapis" tamanho={12} /> Trocar campanhas
        </button>
      </div>
      {m && (
        <div className={estilos.numeros}>
          <div>
            <span>Investimento</span>
            <strong>{brl(m.investimento)}</strong>
          </div>
          <div>
            <span>Cliques no link</span>
            <strong>{nf.format(m.cliquesLink)}</strong>
            <em>CTR {m.ctr == null ? "—" : nf1.format(m.ctr) + "%"}</em>
          </div>
          <div>
            <span>CPC</span>
            <strong>{brl(m.cpc)}</strong>
          </div>
          <div>
            <span>Custo por {rotuloResultado}</span>
            <strong>{brl(custo)}</strong>
            <em>
              {nf.format(resultados || 0)} no período
            </em>
          </div>
        </div>
      )}
      {m && m.moedasDiferentes && <p className={estilos.dica}>Atenção: as campanhas são de contas com moedas diferentes.</p>}
      {editor}
    </section>
  );
}
