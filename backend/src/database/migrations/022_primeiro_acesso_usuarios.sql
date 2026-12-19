-- Migration 022: Controle de ciclo de vida do Primeiro Acesso em usuarios

ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS primeiro_acesso_concluido BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS primeiro_acesso_concluido_em TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS primeiro_acesso_solicitado_em TIMESTAMPTZ;

-- Backfill idempotente para contas existentes que já concluíram acesso:
-- preserva primeiro_acesso_concluido = FALSE apenas para contas recém-provisionadas
-- que ainda exigem troca obrigatória e nunca acessaram (precisa_trocar_senha = TRUE AND ultimo_acesso IS NULL).
UPDATE usuarios
SET primeiro_acesso_concluido = TRUE,
    primeiro_acesso_concluido_em = COALESCE(primeiro_acesso_concluido_em, ultimo_acesso, updated_at, created_at, NOW())
WHERE primeiro_acesso_concluido = FALSE
  AND (precisa_trocar_senha = FALSE OR ultimo_acesso IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_usuarios_primeiro_acesso_pendente
  ON usuarios (id)
  WHERE ativo = TRUE AND primeiro_acesso_concluido = FALSE;
