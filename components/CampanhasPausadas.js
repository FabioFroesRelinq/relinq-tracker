// Lista das campanhas pausadas (aba /anuncios, só admin com escrita ligada).
// A tabela principal só tem o que gastou no período ou está no ar; esta
// lista lê na Meta, na hora, as campanhas pausadas, pra dar pra reativar
// (ou ajustar o orçamento antes de reativar) as que estão paradas há tempo.
// Só busca quando a pessoa abre a seção.
import { useEffect, useState } from "react";
import Ajuda from "./Ajuda";
import { AcoesLinha } from "./MudancaAnuncio";
import { buscarJson } from "../lib/buscarJson";
import { dataHora, haQuanto } from "../lib/formatoConta";
import estilos from "../styles/anuncios.module.css";

function dinheiro(moeda, v) {
  if (v == null) return null;
  try {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: moeda || "BRL" }).format(v);
  } catch (e) {
    return String(v);
  }
}

export default function CampanhasPausadas({ versao, aoAlterar }) {
  const [aberta, setAberta] = useState(false);
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");

  useEffect(
    function () {
      if (!aberta) return;
      var cancelado = false;
      setErro("");
      buscarJson("/api/anuncios-mudar?lista=pausadas")
        .then(function (j) {
          if (!cancelado) setLista(j.campanhas || []);
        })
        .catch(function (e) {
          if (!cancelado) setErro(e.message);
        });
      return function () {
        cancelado = true;
      };
    },
    [aberta, versao]
  );

  var termo = busca.trim().toLowerCase();
  var filtradas = (lista || []).filter(function (c) {
    return !termo || c.nome.toLowerCase().indexOf(termo) >= 0;
  });

  return (
    <details
      className={"secao " + estilos.pausadas}
      onToggle={function (e) {
        setAberta(e.currentTarget.open);
      }}
    >
      <summary>
        Campanhas pausadas{" "}
        <Ajuda texto="Campanhas pausadas nas contas de anúncios, lidas na Meta na hora em que você abre esta seção. A tabela de cima só mostra o que gastou no período ou está no ar; aqui dá pra reativar (ou ajustar o orçamento de) uma campanha parada há tempo." />
      </summary>

      {erro && (
        <p className="login-erro" role="alert">
          Não foi possível ler as campanhas pausadas: {erro}
        </p>
      )}
      {!erro && lista === null && <p className="vazio">Buscando na Meta…</p>}
      {!erro && lista && lista.length === 0 && <p className="vazio">Nenhuma campanha pausada.</p>}

      {!erro && lista && lista.length > 0 && (
        <>
          {lista.length > 8 && (
            <input
              className={estilos.buscaPausadas}
              type="search"
              placeholder="Filtrar pelo nome"
              aria-label="Filtrar campanhas pausadas pelo nome"
              value={busca}
              onChange={function (e) {
                setBusca(e.target.value);
              }}
            />
          )}
          <table>
            <thead>
              <tr>
                <th>Campanha</th>
                <th>Última alteração</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtradas.map(function (c) {
                return (
                  <tr key={c.id}>
                    <td className={estilos.celulaNome}>
                      <span className={estilos.nome} title={c.nome}>
                        {c.nome}
                      </span>
                    </td>
                    <td title={dataHora(c.alteradaEm)} style={{ whiteSpace: "nowrap" }}>
                      {c.alteradaEm ? haQuanto(c.alteradaEm) : "—"}
                    </td>
                    <td>
                      <AcoesLinha
                        nivel="campanha"
                        id={c.id}
                        nome={c.nome}
                        status="PAUSED"
                        orcTexto={c.orcDiario != null ? dinheiro(c.moeda, c.orcDiario) + "/dia" : null}
                        aoAbrir={aoAlterar}
                      />
                      {c.orcDiario == null && (
                        <span className={estilos.caminho} style={{ marginLeft: 8 }}>
                          {c.orcTotal != null ? dinheiro(c.moeda, c.orcTotal) + " no total" : "orçamento nos conjuntos"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtradas.length === 0 && <p className="vazio">Nenhuma campanha pausada com esse nome.</p>}
        </>
      )}
    </details>
  );
}
