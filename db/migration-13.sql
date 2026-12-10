-- Migration 13: configuração de cada VSL (aba /vsl do painel).
-- Rode uma vez no banco (phpMyAdmin, com o banco certo selecionado).
--
-- Uma VSL é um vídeo (video_id) dentro de uma LP (site_id). A aba /vsl mede
-- tudo sozinha a partir dos eventos de vídeo; esta tabela guarda só o que o
-- tracker não tem como saber:
--   nome:              nome amigável (ex: "VSL v3 — headline nova")
--   pitch_segundos:    em que segundo do vídeo a oferta aparece (base da
--                      "retenção no pitch", a métrica mais importante da VSL)
--   duracao_segundos:  duração do vídeo, se a detectada automaticamente
--                      estiver errada (vazio = usa a detectada)
--   evento_cta:        qual clique conta como "clicou no CTA" (ex:
--                      clique_checkout); vazio = qualquer evento clique_*
--   evento_conversao:  o evento que é a venda/lead dessa VSL (ex: conversao,
--                      lead_capturado); vazio = escolhido automaticamente
--   valor_conversao:   quanto vale cada conversão em R$ (ticket ou valor
--                      médio do lead) — é o que permite calcular ROAS e o
--                      custo máximo por conversão
--   metas_json:        metas de cada etapa do funil, em % (ver lib/vsl.js);
--                      vazio = referências padrão
--
-- Sem esta migration a aba /vsl funciona igual, só não dá pra salvar essas
-- configurações (sem pitch, sem valor da conversão, metas padrão).

CREATE TABLE IF NOT EXISTS vsl_config (
    site_id INT NOT NULL,
    video_id VARCHAR(100) NOT NULL,
    nome VARCHAR(150) NULL,
    pitch_segundos INT NULL,
    duracao_segundos INT NULL,
    evento_cta VARCHAR(50) NULL,
    evento_conversao VARCHAR(50) NULL,
    valor_conversao DECIMAL(12, 2) NULL,
    metas_json VARCHAR(500) NULL,
    atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (site_id, video_id),
    FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
);
