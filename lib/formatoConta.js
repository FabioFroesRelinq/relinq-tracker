// Textos das telas /conta e /usuarios: datas relativas, navegador e o que
// cada linha da auditoria quer dizer.

export function haQuanto(iso) {
  if (!iso) return "nunca";
  var seg = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seg < 60) return "agora há pouco";
  var min = Math.floor(seg / 60);
  if (min < 60) return "há " + min + " min";
  var h = Math.floor(min / 60);
  if (h < 24) return "há " + h + "h";
  var d = Math.floor(h / 24);
  if (d < 30) return d === 1 ? "ontem" : "há " + d + " dias";
  return new Date(iso).toLocaleDateString("pt-BR");
}

export function dataHora(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export function descreverNavegador(ua) {
  var s = String(ua || "");
  if (!s) return "Navegador desconhecido";
  var nav = /Edg\//.test(s)
    ? "Edge"
    : /OPR\//.test(s)
    ? "Opera"
    : /Chrome\//.test(s)
    ? "Chrome"
    : /Firefox\//.test(s)
    ? "Firefox"
    : /Safari\//.test(s)
    ? "Safari"
    : /curl|node|python/i.test(s)
    ? "Script"
    : "Navegador";
  var so = /iPhone|iPad/.test(s)
    ? "iPhone/iPad"
    : /Android/.test(s)
    ? "Android"
    : /Windows/.test(s)
    ? "Windows"
    : /Mac OS X|Macintosh/.test(s)
    ? "Mac"
    : /Linux/.test(s)
    ? "Linux"
    : "";
  return so ? nav + " no " + so : nav;
}

var PAPEL = { admin: "admin", membro: "membro" };

export function descreverAcao(a) {
  var alvo = a.alvo || "";
  var d = a.detalhe || {};
  switch (a.acao) {
    case "login":
      return "Entrou no tracker";
    case "logout":
      return "Saiu do tracker";
    case "login_recusado":
      return "Tentou entrar com a conta desativada";
    case "senha_trocada":
      return d.temporaria ? "Criou a própria senha (trocou a temporária)" : "Trocou a própria senha";
    case "primeiro_admin":
      return "Criou o primeiro administrador (" + alvo + ")";
    case "usuario_criado":
      return "Criou o usuário " + alvo + (d.papel ? " como " + (PAPEL[d.papel] || d.papel) : "");
    case "senha_resetada":
      return "Gerou senha temporária pra " + alvo;
    case "papel_alterado":
      return "Mudou " + alvo + " de " + (PAPEL[d.de] || d.de) + " pra " + (PAPEL[d.para] || d.para);
    case "usuario_desativado":
      return "Desativou " + alvo;
    case "usuario_reativado":
      return "Reativou " + alvo;
    case "sessoes_encerradas":
      return d.propria
        ? "Saiu dos outros aparelhos (" + (d.quantas || 0) + ")"
        : "Encerrou as sessões de " + alvo + " (" + (d.quantas || 0) + ")";
    default:
      return a.acao + (alvo ? " · " + alvo : "");
  }
}
