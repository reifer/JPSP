-- Migration 023: Store compartilhado de rate-limit com TTL, tokens de uso único (reset/primeiro acesso) e desafios WebAuthn

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  escopo VARCHAR(64) NOT NULL,
  chave VARCHAR(255) NOT NULL,
  contagem INTEGER NOT NULL DEFAULT 1,
  expira_em TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (escopo, chave)
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_expira_em
  ON auth_rate_limits (expira_em);

CREATE TABLE IF NOT EXISTS usuario_tokens_acesso (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo VARCHAR(30) NOT NULL CHECK (tipo IN ('RESET_SENHA', 'PRIMEIRO_ACESSO')),
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  expira_em TIMESTAMPTZ NOT NULL,
  consumido_em TIMESTAMPTZ,
  ip_solicitacao VARCHAR(45),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usuario_tokens_acesso_usuario_ativo
  ON usuario_tokens_acesso (usuario_id, tipo, expira_em)
  WHERE consumido_em IS NULL;

CREATE TABLE IF NOT EXISTS webauthn_desafios (
  id UUID PRIMARY KEY,
  desafio VARCHAR(128) NOT NULL,
  usuario_id UUID REFERENCES usuarios(id) ON DELETE CASCADE,
  email VARCHAR(255),
  finalidade VARCHAR(20) NOT NULL CHECK (finalidade IN ('autenticacao', 'registro')),
  invalido BOOLEAN NOT NULL DEFAULT FALSE,
  expira_em TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webauthn_desafios_expira_em
  ON webauthn_desafios (expira_em);
