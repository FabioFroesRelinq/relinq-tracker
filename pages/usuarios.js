import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import Shell from "../components/Shell";
import Icone from "../components/Icones";
import { buscarJson } from "../lib/buscarJson";
import { haQuanto, dataHora, descreverAcao } from "../lib/formatoConta";
import estilos from "../styles/usuarios.module.css";

function enviar(metodo, corpo) {
  return buscarJson("/api/usuarios", {
    method: metodo,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  });
}

function SenhaTemporaria({ info, aoFechar }) {
  const [copiado, setCopiado] = useState(false);
  function copiar() {
    navigator.clipboard.writeText(info.senha).then(function () {
      setCopiado(true);
    });
  }
  return (
    <div className={estilos.aviso + " " + estilos.avisoOk} role="status">
      <p>
        <strong>{info.titulo}</strong> Passe a senha temporária abaixo para <strong>{info.email}</strong> por um canal
        privado (mensagem direta, não em grupo). No primeiro login a pessoa cria a senha dela.
      </p>
      <div className={estilos.senhaTemp}>
        <code>{info.senha}</code>
        <button type="button" className="btn-atalho" onClick={copiar}>
          <Icone nome={copiado ? "check" : "copiar"} tamanho={14} /> {copiado ? "Copiada" : "Copiar"}
        </button>
      </div>
      <p>
        Esta senha não aparece de novo. Endereço de entrada: <code>{typeof window !== "undefined" ? window.location.origin : ""}/login</code>{" "}
        ·{" "}
        <button type="button" className="link-acao" onClick={aoFechar}>
          Já passei, fechar
        </button>
      </p>
    </div>
  );
}

export default function Usuarios() {
  const router = useRouter();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [novo, setNovo] = useState({ nome: "", email: "", papel: "membro" });
  const [msgNovo, setMsgNovo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [senhaInfo, setSenhaInfo] = useState(null);
  const [msgAcao, setMsgAcao] = useState("");

  function carregar() {
    buscarJson("/api/usuarios")
      .then(function (d) {
        setDados(d);
        setErro("");
      })
      .catch(function (e) {
        setErro(e.message);
      });
  }
  useEffect(carregar, []);

  function mudar(campo) {
    return function (e) {
      var n = Object.assign({}, novo);
      n[campo] = e.target.value;
      setNovo(n);
    };
  }

  function criar(e) {
    e.preventDefault();
    setMsgNovo("");
    setEnviando(true);
    enviar("POST", novo)
      .then(function (r) {
        setSenhaInfo({ titulo: "Usuário criado.", email: novo.email.trim().toLowerCase(), senha: r.senhaTemporaria });
        setNovo({ nome: "", email: "", papel: "membro" });
        carregar();
      })
      .catch(function (e) {
        setMsgNovo(e.message);
      })
      .finally(function () {
        setEnviando(false);
      });
  }

  function acao(u, nome, extra, pergunta) {
    if (pergunta && !window.confirm(pergunta)) return;
    setMsgAcao("");
    enviar("PATCH", Object.assign({ id: u.id, acao: nome }, extra || {}))
      .then(function (r) {
        if (r.senhaTemporaria) {
          setSenhaInfo({ titulo: "Senha resetada.", email: u.email, senha: r.senhaTemporaria });
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
        carregar();
      })
      .catch(function (e) {
        setMsgAcao(e.message);
      });
  }

  var usuarios = (dados && dados.usuarios) || [];

  return (
    <Shell titulo="Usuários" subtitulo="Quem acessa o tracker, com que papel, e o que cada um fez">
      {router.query.bemvindo && (
        <div className={estilos.aviso + " " + estilos.avisoOk}>
          <p>
            <strong>Pronto, você é o administrador.</strong> Cadastre aqui cada pessoa do time: cada uma recebe uma
            senha temporária e cria a dela no primeiro login.
          </p>
          <p>
            Quando todos tiverem conta, apague as variáveis <code>PAINEL_USER</code> e <code>PAINEL_PASSWORD</code> da
            Vercel: elas não servem mais pra entrar.
          </p>
        </div>
      )}

      {erro && (
        <p className="login-erro" role="alert">
          {erro}
        </p>
      )}

      {senhaInfo && (
        <SenhaTemporaria
          info={senhaInfo}
          aoFechar={function () {
            setSenhaInfo(null);
          }}
        />
      )}

      {dados && (
        <>
          <form className={"form-cadastro " + estilos.formulario} onSubmit={criar} style={{ marginBottom: 16 }}>
            <h2>Novo usuário</h2>
            <div className={estilos.linhaCampos}>
              <div>
                <label htmlFor="nome">Nome</label>
                <input id="nome" value={novo.nome} onChange={mudar("nome")} required autoComplete="off" />
              </div>
              <div>
                <label htmlFor="email">E-mail</label>
                <input id="email" type="email" value={novo.email} onChange={mudar("email")} required autoComplete="off" />
              </div>
            </div>
            <label htmlFor="papel">Papel</label>
            <select id="papel" value={novo.papel} onChange={mudar("papel")}>
              <option value="membro">Membro: usa o painel</option>
              <option value="admin">Admin: também gerencia usuários (e, depois, as campanhas)</option>
            </select>
            {msgNovo && (
              <p className="login-erro" role="alert" style={{ marginTop: 16, marginBottom: 0 }}>
                {msgNovo}
              </p>
            )}
            <button className="btn" type="submit" disabled={enviando} style={{ marginTop: 16 }}>
              {enviando ? "Criando..." : "Criar e gerar senha temporária"}
            </button>
          </form>

          <div className="secao">
            <h2 style={{ marginTop: 0 }}>Time ({usuarios.filter(function (u) { return u.ativo; }).length} ativos)</h2>
            {msgAcao && (
              <p className="login-erro" role="alert">
                {msgAcao}
              </p>
            )}
            <div className={estilos.tabelaRolagem}>
              <table>
                <thead>
                  <tr>
                    <th>Pessoa</th>
                    <th>Papel</th>
                    <th>Situação</th>
                    <th>Último login</th>
                    <th className="num">Sessões</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {usuarios.map(function (u) {
                    var eu = u.id === dados.eu;
                    return (
                      <tr key={u.id} className={u.ativo ? "" : estilos.inativo}>
                        <td>
                          <span className={estilos.nome}>
                            {u.nome}
                            {eu && <span className={"selo-status selo-neutro " + estilos.este}>você</span>}
                          </span>
                          <span className={estilos.email}>{u.email}</span>
                        </td>
                        <td>{u.papel === "admin" ? "Admin" : "Membro"}</td>
                        <td>
                          {!u.ativo ? (
                            <span className="selo-status selo-neutro">Desativado</span>
                          ) : u.trocarSenha ? (
                            <span className="selo-status selo-alerta" title="Ainda não criou a própria senha">
                              Senha temporária
                            </span>
                          ) : (
                            <span className="selo-status selo-ok">Ativo</span>
                          )}
                        </td>
                        <td title={dataHora(u.ultimoLogin)}>{haQuanto(u.ultimoLogin)}</td>
                        <td className="num">{u.sessoes}</td>
                        <td className={estilos.acoes}>
                          {!eu && u.ativo && (
                            <>
                              <button
                                type="button"
                                className="link-acao"
                                onClick={function () {
                                  var para = u.papel === "admin" ? "membro" : "admin";
                                  acao(u, "papel", { papel: para }, "Tornar " + u.nome + " " + para + "?");
                                }}
                              >
                                {u.papel === "admin" ? "Tornar membro" : "Tornar admin"}
                              </button>
                              <button
                                type="button"
                                className="link-acao"
                                onClick={function () {
                                  acao(
                                    u,
                                    "resetar_senha",
                                    null,
                                    "Gerar uma senha temporária pra " + u.nome + "? A senha atual dela deixa de funcionar e ela sai de todos os aparelhos."
                                  );
                                }}
                              >
                                Resetar senha
                              </button>
                              {u.sessoes > 0 && (
                                <button
                                  type="button"
                                  className="link-acao"
                                  onClick={function () {
                                    acao(u, "encerrar_sessoes", null, "Desconectar " + u.nome + " de todos os aparelhos?");
                                  }}
                                >
                                  Desconectar
                                </button>
                              )}
                              <button
                                type="button"
                                className="link-acao link-perigo"
                                onClick={function () {
                                  acao(u, "desativar", null, "Desativar " + u.nome + "? Ela sai na hora e não consegue mais entrar.");
                                }}
                              >
                                Desativar
                              </button>
                            </>
                          )}
                          {!eu && !u.ativo && (
                            <button
                              type="button"
                              className="link-acao"
                              onClick={function () {
                                acao(u, "reativar", null, null);
                              }}
                            >
                              Reativar
                            </button>
                          )}
                          {eu && <span className={estilos.mudo}>Sua senha: em Minha conta</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="secao">
            <h2 style={{ marginTop: 0 }}>Atividade recente</h2>
            {dados.auditoria.length === 0 ? (
              <p className="vazio">Nada registrado ainda.</p>
            ) : (
              <div className={estilos.tabelaRolagem}>
                <table>
                  <thead>
                    <tr>
                      <th>Quando</th>
                      <th>Quem</th>
                      <th>O quê</th>
                      <th>IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dados.auditoria.map(function (a) {
                      return (
                        <tr key={a.id}>
                          <td title={dataHora(a.em)} style={{ whiteSpace: "nowrap" }}>
                            {dataHora(a.em)}
                          </td>
                          <td>{a.quem || "—"}</td>
                          <td>{descreverAcao(a)}</td>
                          <td className={estilos.mudo}>{a.ip || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className={estilos.mudo} style={{ marginBottom: 0 }}>
              Mostra as últimas 100 ações. Na parte 2 da aba Anúncios, cada mudança em campanha também aparece aqui.
            </p>
          </div>
        </>
      )}
    </Shell>
  );
}
