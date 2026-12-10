-- Migration 15: anúncios da Meta (aba /anuncios).
-- Rode uma vez no banco (phpMyAdmin, com o banco certo selecionado).
--
-- O painel não consulta a Meta a cada abertura da página: uma coleta (cron
-- diário da Vercel, botão "Atualizar agora" ou a própria página quando os
-- dados têm mais de 1h) busca na Marketing API o gasto e os números de cada
-- anúncio, dia a dia, e o estado atual (status, orçamento) dos anúncios no ar,
-- e grava aqui. A aba lê daqui e cruza com as visitas do tracker pelas UTMs.
--
-- Só leitura: o token usado tem a permissão ads_read e nada aqui altera a
-- conta de anúncios.
--
-- IDs da Meta são números grandes (maiores que um BIGINT com sinal em alguns
-- casos antigos), então ficam como texto. Valores em dinheiro já convertidos
-- pra moeda da conta (a API manda orçamento em centavos).

-- Cada conta de anúncios configurada em META_AD_ACCOUNT_IDS.
CREATE TABLE IF NOT EXISTS meta_contas (
    conta_id VARCHAR(30) PRIMARY KEY,        -- sem o prefixo "act_"
    nome VARCHAR(255) NULL,
    moeda VARCHAR(10) NULL,                  -- BRL, USD...
    fuso VARCHAR(60) NULL,                   -- fuso da conta (America/Sao_Paulo): é nele que a Meta fecha os dias
    atualizado_em DATETIME NOT NULL          -- UTC
);

-- Estado atual de cada anúncio (o último que a coleta viu).
CREATE TABLE IF NOT EXISTS meta_anuncios (
    anuncio_id VARCHAR(30) PRIMARY KEY,
    conta_id VARCHAR(30) NOT NULL,
    nome VARCHAR(255) NULL,
    status_efetivo VARCHAR(40) NULL,         -- ACTIVE, PAUSED, CAMPAIGN_PAUSED, DISAPPROVED...
    campanha_id VARCHAR(30) NULL,
    campanha_nome VARCHAR(255) NULL,
    campanha_status VARCHAR(40) NULL,
    campanha_objetivo VARCHAR(40) NULL,      -- OUTCOME_LEADS, OUTCOME_SALES...
    campanha_orcamento_diario DECIMAL(12,2) NULL,
    campanha_orcamento_total DECIMAL(12,2) NULL,
    conjunto_id VARCHAR(30) NULL,
    conjunto_nome VARCHAR(255) NULL,
    conjunto_status VARCHAR(40) NULL,
    conjunto_orcamento_diario DECIMAL(12,2) NULL,
    conjunto_orcamento_total DECIMAL(12,2) NULL,
    url_tags VARCHAR(1000) NULL,             -- "Parâmetros de URL" do anúncio (as UTMs)
    miniatura VARCHAR(1000) NULL,            -- link temporário da Meta (expira; renovado a cada coleta)
    criado_em_meta DATETIME NULL,            -- UTC
    atualizado_em DATETIME NOT NULL,         -- UTC
    INDEX idx_meta_anuncios_conta (conta_id, status_efetivo)
);

-- Números de cada anúncio por dia (dia no fuso da conta de anúncios).
-- Cada coleta apaga e regrava os últimos 7 dias, porque a Meta ainda ajusta
-- gasto e conversões atribuídas por alguns dias.
CREATE TABLE IF NOT EXISTS meta_anuncios_diario (
    anuncio_id VARCHAR(30) NOT NULL,
    dia DATE NOT NULL,
    conta_id VARCHAR(30) NOT NULL,
    anuncio_nome VARCHAR(255) NULL,
    campanha_id VARCHAR(30) NULL,
    campanha_nome VARCHAR(255) NULL,
    conjunto_id VARCHAR(30) NULL,
    conjunto_nome VARCHAR(255) NULL,
    gasto DECIMAL(12,2) NOT NULL DEFAULT 0,
    impressoes INT NOT NULL DEFAULT 0,
    cliques INT NOT NULL DEFAULT 0,          -- todos os cliques (curtir, expandir, perfil...)
    cliques_link INT NOT NULL DEFAULT 0,     -- cliques no link (os que deveriam virar visita)
    lp_views INT NOT NULL DEFAULT 0,         -- visualizações da página de destino (pixel/Meta)
    leads INT NOT NULL DEFAULT 0,            -- resultados como a Meta conta (janela de atribuição da conta)
    cadastros INT NOT NULL DEFAULT 0,
    compras INT NOT NULL DEFAULT 0,
    valor_compras DECIMAL(12,2) NOT NULL DEFAULT 0,
    conversas INT NOT NULL DEFAULT 0,        -- conversas iniciadas no WhatsApp/Messenger/Direct
    acoes_json TEXT NULL,                    -- lista "actions" como a Meta mandou, pra conferir
    PRIMARY KEY (anuncio_id, dia),
    INDEX idx_meta_diario_conta_dia (conta_id, dia)
);

-- Registro de cada coleta (deu certo ou não), por conta.
CREATE TABLE IF NOT EXISTS meta_coletas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    coletado_em DATETIME NOT NULL,           -- UTC
    conta_id VARCHAR(30) NOT NULL,
    origem VARCHAR(10) NOT NULL,             -- 'cron', 'manual' ou 'auto' (a página pediu)
    desde DATE NULL,
    ate DATE NULL,
    ok TINYINT NOT NULL,
    anuncios INT NULL,                       -- quantos anúncios tiveram números na janela
    erro VARCHAR(255) NULL,
    INDEX idx_meta_coletas_conta (conta_id, coletado_em)
);
