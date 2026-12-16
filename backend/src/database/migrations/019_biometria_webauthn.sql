-- Migration 019: Biometria WebAuthn / Passkeys e versao_token para revogação de sessões

ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS biometria_habilitada BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS credencial_biometria_id VARCHAR(512),
  ADD COLUMN IF NOT EXISTS biometria_sign_count BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS versao_token INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_usuarios_credencial_biometria_id
  ON usuarios (credencial_biometria_id)
  WHERE credencial_biometria_id IS NOT NULL;
