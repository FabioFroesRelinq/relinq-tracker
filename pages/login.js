import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import Icone from "../components/Icones";
import { destinoSeguro, esquecerEu } from "../lib/useEu";

const LOGO =
  "https://lightblue-monkey-580531.hostingersite.com/wp-content/uploads/2026/09/logo-removebg-preview.png";

const RECURSOS = [
  { rotulo: "Funil de conversão", icone: "funil" },
  { rotulo: "Origem das visitas", icone: "comparar" },
  { rotulo: "Jornada do cliente", icone: "jornada" },
  { rotulo: "Saúde do tracking", icone: "pulso" },
];

function postar(url, corpo) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  }).then(function (r) {
    return r
      .json()
      .catch(function () {
        return {};
      })
      .then(function (json) {
        if (!r.ok) throw new Error(json.erro || "Não foi possível entrar agora");
        return json;
      });
  });
}

function Campo({ rotulo, tipo, valor, aoMudar, autoComplete, autoFocus, dica }) {
  return (
    <label>
      {rotulo}
      <input
        type={tipo || "text"}
        value={valor}
        onChange={function (e) {
          aoMudar(e.target.value);
        }}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        required
      />
      {dica && <span className="login-dica">{dica}</span>}
    </label>
  );
}

export default function Login() {
  const router = useRouter();
  const [modo, setModo] = useState("carregando"); // carregando | login | primeiro
  const [aviso, setAviso] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [antigo, setAntigo] = useState({ usuario: "", senha: "" });
  const [novo, setNovo] = useState({ nome: "", email: "", senha: "", confirma: "" });
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(function () {
    fetch("/api/primeiro-acesso")
      .then(function (r) {
        return r.json();
      })
      .then(function (j) {
        if (j.tabelaOk === false) setAviso(j.erro);
        setModo(j.necessario ? "primeiro" : "login");
      })
      .catch(function () {
        setModo("login");
      });
  }, []);

  function seguir(usuario) {
    esquecerEu();
    var destino = destinoSeguro(router.query.redirect, "/resumo");
    if (usuario && usuario.trocarSenha) {
      router.push("/conta?trocar=1&redirect=" + encodeURIComponent(destino));
    } else {
      router.push(destino);
    }
  }

  function entrar(e) {
    e.preventDefault();
    setErro("");
    setEnviando(true);
    postar("/api/login", { email: email, senha: senha })
      .then(function (j) {
        seguir(j.usuario);
      })
      .catch(function (err) {
        setErro(err.message);
        setSenha("");
      })
      .finally(function () {
        setEnviando(false);
      });
  }

  function criarAdmin(e) {
    e.preventDefault();
    setErro("");
    if (novo.senha !== novo.confirma) {
      setErro("As duas senhas novas não são iguais");
      return;
    }
    setEnviando(true);
    postar("/api/primeiro-acesso", {
      usuarioAntigo: antigo.usuario,
      senhaAntiga: antigo.senha,
      nome: novo.nome,
      email: novo.email,
      senha: novo.senha,
    })
      .then(function () {
        esquecerEu();
        router.push("/usuarios?bemvindo=1");
      })
      .catch(function (err) {
        setErro(err.message);
      })
      .finally(function () {
        setEnviando(false);
      });
  }

  function mudar(obj, set, campo) {
    return function (v) {
      var n = Object.assign({}, obj);
      n[campo] = v;
      set(n);
    };
  }

  return (
    <div className="login-container">
      <div className="login-lado-form">
        {modo === "primeiro" ? (
          <form className="login-box" onSubmit={criarAdmin}>
            <h1>Primeiro acesso</h1>
            <p>
              O tracker agora tem login individual. Crie a conta de administrador: depois é por ela que você cadastra
              o resto do time, e o login compartilhado antigo deixa de funcionar.
            </p>

            <span className="login-etapa">1. Confirme o login antigo do time</span>
            <Campo
              rotulo="Usuário antigo"
              valor={antigo.usuario}
              aoMudar={mudar(antigo, setAntigo, "usuario")}
              autoComplete="off"
              autoFocus
            />
            <Campo
              rotulo="Senha antiga"
              tipo="password"
              valor={antigo.senha}
              aoMudar={mudar(antigo, setAntigo, "senha")}
              autoComplete="off"
            />

            <span className="login-etapa">2. Sua conta de administrador</span>
            <Campo rotulo="Seu nome" valor={novo.nome} aoMudar={mudar(novo, setNovo, "nome")} autoComplete="name" />
            <Campo
              rotulo="Seu e-mail"
              tipo="email"
              valor={novo.email}
              aoMudar={mudar(novo, setNovo, "email")}
              autoComplete="username"
            />
            <Campo
              rotulo="Senha nova"
              tipo="password"
              valor={novo.senha}
              aoMudar={mudar(novo, setNovo, "senha")}
              autoComplete="new-password"
              dica="Pelo menos 10 caracteres. Uma frase curta funciona bem."
            />
            <Campo
              rotulo="Repita a senha nova"
              tipo="password"
              valor={novo.confirma}
              aoMudar={mudar(novo, setNovo, "confirma")}
              autoComplete="new-password"
            />

            {erro && (
              <p className="login-erro" role="alert">
                {erro}
              </p>
            )}

            <button type="submit" disabled={enviando}>
              {enviando ? "Criando..." : "Criar administrador e entrar"}
            </button>
          </form>
        ) : (
          <form className="login-box" onSubmit={entrar}>
            <h1>Entrar no Tracker</h1>
            <p>Use o seu e-mail e a sua senha.</p>

            {aviso && (
              <p className="login-erro" role="alert">
                {aviso}
              </p>
            )}

            <Campo
              rotulo="E-mail"
              tipo="email"
              valor={email}
              aoMudar={setEmail}
              autoComplete="username"
              autoFocus
            />
            <Campo rotulo="Senha" tipo="password" valor={senha} aoMudar={setSenha} autoComplete="current-password" />

            {erro && (
              <p className="login-erro" role="alert">
                {erro}
              </p>
            )}

            <button type="submit" disabled={enviando || modo === "carregando"}>
              {enviando ? "Entrando..." : "Entrar"}
            </button>

            <span className="login-rodape">
              Esqueceu a senha ou ainda não tem acesso? Fale com um administrador do tracker.
            </span>
          </form>
        )}
      </div>

      <aside className="login-lado-marca">
        <img src={LOGO} alt="Relinq" className="logo-relinq" />
        <div>
          <h2>Cada visita das suas LPs, do primeiro clique à conversão.</h2>
          <p>
            Funil, origem do tráfego, jornada dos clientes e a saúde do tracking de todas as landing pages num
            painel só.
          </p>
          <ul className="login-recursos">
            {RECURSOS.map(function (r) {
              return (
                <li key={r.rotulo}>
                  <Icone nome={r.icone} tamanho={14} />
                  {r.rotulo}
                </li>
              );
            })}
          </ul>
        </div>
      </aside>
    </div>
  );
}
