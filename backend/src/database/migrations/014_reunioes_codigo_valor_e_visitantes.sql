-- 014_reunioes_codigo_valor_e_visitantes.sql
-- Fase 3 - Parte 2: codigo e valor_total em celula_reunioes + tabela celula_reuniao_visitantes

ALTER TABLE celula_reunioes
  ADD COLUMN IF NOT EXISTS codigo BIGSERIAL NOT NULL UNIQUE,
  ADD COLUMN IF NOT EXISTS valor_total NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (valor_total >= 0);

CREATE TABLE IF NOT EXISTS celula_reuniao_visitantes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo BIGSERIAL NOT NULL UNIQUE,
  reuniao_id UUID NOT NULL REFERENCES celula_reunioes(id) ON DELETE CASCADE,
  nome VARCHAR(180) NOT NULL,
  contato VARCHAR(100),
  pessoa_id UUID REFERENCES pessoas(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_celula_reuniao_visitantes_reuniao
  ON celula_reuniao_visitantes (reuniao_id);
