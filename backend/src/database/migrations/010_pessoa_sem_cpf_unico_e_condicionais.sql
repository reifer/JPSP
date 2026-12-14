-- 010_pessoa_sem_cpf_unico_e_condicionais.sql
-- Fase 1 - Parte 1: identificador numérico auto-incremental (codigo), remoção da unicidade obrigatória de CPF e campos condicionais de estado civil e batismo

ALTER TABLE pessoas
  DROP CONSTRAINT IF EXISTS pessoas_cpf_key;

CREATE INDEX IF NOT EXISTS idx_pessoas_cpf
  ON pessoas(cpf)
  WHERE cpf IS NOT NULL AND deleted_at IS NULL;

ALTER TABLE pessoas
  ADD COLUMN IF NOT EXISTS codigo BIGSERIAL NOT NULL UNIQUE,
  ADD COLUMN IF NOT EXISTS nome_conjuge VARCHAR(180),
  ADD COLUMN IF NOT EXISTS conjuge_convertido BOOLEAN,
  ADD COLUMN IF NOT EXISTS conjuge_pessoa_id UUID REFERENCES pessoas(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS local_batismo VARCHAR(180);
