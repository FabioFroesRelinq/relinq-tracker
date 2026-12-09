-- Migration 11: coletas da API de exportação do Microsoft Clarity (aba /clarity).
-- Rode uma vez no banco (phpMyAdmin, com o banco certo selecionado).
--
-- A API do Clarity só devolve as últimas 24h-72h e aceita no máximo 10
-- chamadas por dia por projeto. Por isso o painel não consulta o Clarity a
-- cada abertura da página: guarda aqui cada resposta (JSON bruto) e lê daqui.
-- Uma coleta por dia (cron da Vercel, meia-noite de Brasília) vira o
-- histórico; dá pra coletar mais duas vezes no dia pelo botão do painel.
--
--   coletado_em: sempre em UTC (gravado com UTC_TIMESTAMP())
--   dias:        janela pedida ao Clarity (1 = últimas 24h)
--   dimensao:    "geral" (sem dimensão), "URL" ou "Channel"
--   origem:      "cron" ou "manual"
--   status_http: resposta do Clarity (200 = ok, 429 = limite diário, 401 = token)
--   resposta:    JSON exatamente como o Clarity devolveu
--
-- Sem esta migration o Clarity continua gravando as sessões nas LPs
-- normalmente; só a aba /clarity do painel fica sem dados.

CREATE TABLE IF NOT EXISTS clarity_coletas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    coletado_em DATETIME NOT NULL,
    dias TINYINT NOT NULL,
    dimensao VARCHAR(30) NOT NULL,
    origem VARCHAR(10) NOT NULL,
    status_http SMALLINT NULL,
    erro VARCHAR(255) NULL,
    resposta MEDIUMTEXT NULL
);

CREATE INDEX idx_clarity_dim_data ON clarity_coletas (dimensao, coletado_em);
