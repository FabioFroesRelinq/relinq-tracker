-- Migration 14: resumo diário de cada LP, escrito pelo Claude (seção
-- "Resumo do dia" do Painel por LP).
-- Rode uma vez no banco (phpMyAdmin, com o banco certo selecionado).
--
-- Todo dia às 07:30 de Brasília uma tarefa agendada do Claude Code busca em
-- /api/resumo-diario-externo os números do dia anterior de cada LP (tracker +
-- coleta do Clarity da meia-noite), escreve o resumo com os pontos de
-- melhoria e manda de volta pra mesma rota, que guarda aqui. Uma linha por LP
-- por dia; refazer um dia sobrescreve a linha.
--
--   status:          'ok' (resumo pronto) ou 'erro' (ver coluna erro)
--   resumo_json:     o que o Claude devolveu (manchete, destaques,
--                    melhorias, gravações pra assistir...), já validado
--   dados_json:      os números que foram mandados pro Claude, pra conferir
--                    de onde saiu cada afirmação
--   modelo:          modelo que escreveu, como a tarefa agendada informou
--   tokens_entrada / tokens_saida: reservado (consumo, quando disponível)
--   origem:          'rotina' (tarefa agendada do Claude Code)

CREATE TABLE IF NOT EXISTS resumos_diarios (
    id INT AUTO_INCREMENT PRIMARY KEY,
    site_id INT NOT NULL,
    dia DATE NOT NULL,
    status VARCHAR(10) NOT NULL,
    resumo_json MEDIUMTEXT NULL,
    dados_json MEDIUMTEXT NULL,
    modelo VARCHAR(60) NULL,
    tokens_entrada INT NULL,
    tokens_saida INT NULL,
    origem VARCHAR(10) NOT NULL,
    erro VARCHAR(255) NULL,
    gerado_em DATETIME NOT NULL,
    UNIQUE KEY uq_resumo_site_dia (site_id, dia),
    FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
);
