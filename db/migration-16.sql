-- Migration 16: login individual (e-mail e senha) no painel.
-- Rode uma vez no banco (phpMyAdmin, com o banco certo selecionado), ANTES do
-- deploy que traz o login novo: sem estas tabelas ninguém consegue entrar.
--
-- Antes o painel tinha um login só (PAINEL_USER/PAINEL_PASSWORD) dividido pelo
-- time, e a sessão não dizia quem era a pessoa. Agora cada um tem e-mail e
-- senha próprios, com papel "admin" (gerencia usuários e, na parte 2 da aba
-- Anúncios, mexe nas campanhas) ou "membro" (usa o painel normalmente).
--
-- O primeiro admin é criado na própria tela de login ("Primeiro acesso"),
-- confirmando o usuário e a senha antigos do time. Depois disso o login antigo
-- deixa de funcionar e PAINEL_USER/PAINEL_PASSWORD podem sair da Vercel.
--
-- Todas as datas aqui são UTC (UTC_TIMESTAMP()).

CREATE TABLE IF NOT EXISTS usuarios (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(190) NOT NULL,             -- sempre minúsculo
    nome VARCHAR(120) NOT NULL,
    papel VARCHAR(20) NOT NULL DEFAULT 'membro',   -- 'admin' ou 'membro'
    senha_hash VARCHAR(255) NOT NULL,        -- scrypt com sal próprio, nunca a senha
    trocar_senha TINYINT(1) NOT NULL DEFAULT 1,    -- 1 = senha temporária, troca obrigatória no próximo login
    ativo TINYINT(1) NOT NULL DEFAULT 1,
    criado_em DATETIME NOT NULL,
    criado_por INT NULL,
    senha_alterada_em DATETIME NULL,
    ultimo_login_em DATETIME NULL,
    UNIQUE KEY uq_usuarios_email (email)
);

-- Uma linha por login. O cookie leva um token aleatório; aqui fica só o
-- SHA-256 dele, então quem lê o banco não consegue se passar por ninguém.
-- Sair, trocar a senha ou ser desativado preenche revogada_em.
CREATE TABLE IF NOT EXISTS sessoes (
    id CHAR(64) PRIMARY KEY,                 -- sha256 (hex) do token do cookie
    usuario_id INT NOT NULL,
    criada_em DATETIME NOT NULL,
    expira_em DATETIME NOT NULL,
    ultimo_uso_em DATETIME NOT NULL,
    ip VARCHAR(64) NULL,
    navegador VARCHAR(255) NULL,
    revogada_em DATETIME NULL,
    INDEX idx_sessoes_usuario (usuario_id, revogada_em)
);

-- Tentativas de login (certas e erradas), pra barrar quem fica chutando
-- senha: muitas erradas pro mesmo e-mail ou do mesmo IP bloqueiam por um
-- tempo. Linhas com mais de 30 dias são apagadas sozinhas.
CREATE TABLE IF NOT EXISTS login_tentativas (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(190) NOT NULL,
    ip VARCHAR(64) NULL,
    ok TINYINT(1) NOT NULL,
    em DATETIME NOT NULL,
    INDEX idx_tentativas_email (email, em),
    INDEX idx_tentativas_ip (ip, em)
);

-- Quem fez o quê: logins, senhas trocadas, usuários criados/desativados e,
-- na parte 2 da aba Anúncios, cada mudança em campanha.
CREATE TABLE IF NOT EXISTS auditoria (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    em DATETIME NOT NULL,
    usuario_id INT NULL,
    usuario_email VARCHAR(190) NULL,         -- cópia: continua legível mesmo se o usuário mudar
    acao VARCHAR(60) NOT NULL,
    alvo VARCHAR(190) NULL,
    detalhe TEXT NULL,                       -- JSON
    ip VARCHAR(64) NULL,
    INDEX idx_auditoria_em (em),
    INDEX idx_auditoria_usuario (usuario_id, em)
);
