// Quem está logado, pras telas (menu lateral, avatar, telas de admin).
// Busca /api/eu uma vez por carregamento do painel e guarda: navegar entre
// as páginas não refaz a consulta. Sessão vencida -> login; senha
// temporária -> Minha conta (ver irParaLoginSePreciso).
import { useEffect, useState } from "react";
import { irParaLoginSePreciso } from "./buscarJson";

var cache = null;
var pedido = null;
var ouvintes = [];

function buscar() {
  if (!pedido) {
    pedido = fetch("/api/eu")
      .then(function (r) {
        return r.json().then(function (json) {
          if (!r.ok) {
            irParaLoginSePreciso(r.status, json);
            throw new Error((json && json.erro) || "HTTP " + r.status);
          }
          return json.usuario;
        });
      })
      .then(function (u) {
        cache = u;
        ouvintes.forEach(function (f) {
          f(u);
        });
        return u;
      })
      .catch(function () {
        pedido = null;
        return null;
      });
  }
  return pedido;
}

// Depois de sair, trocar a senha etc.: a próxima tela busca de novo.
export function esquecerEu() {
  cache = null;
  pedido = null;
}

export default function useEu() {
  var [eu, setEu] = useState(cache);
  useEffect(function () {
    ouvintes.push(setEu);
    if (cache) setEu(cache);
    else buscar();
    return function () {
      ouvintes = ouvintes.filter(function (f) {
        return f !== setEu;
      });
    };
  }, []);
  return eu;
}

// Endereço de volta depois do login: só caminhos do próprio painel
// (nada de "//outro-site.com" ou "https://...").
export function destinoSeguro(valor, padrao) {
  var v = String(valor || "");
  if (!v || v[0] !== "/" || v[1] === "/" || v[1] === "\\" || v.indexOf("\n") >= 0) return padrao;
  if (v === "/" || v.indexOf("/login") === 0) return padrao;
  return v;
}
