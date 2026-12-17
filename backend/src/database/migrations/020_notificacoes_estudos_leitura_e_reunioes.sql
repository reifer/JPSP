-- 020_notificacoes_estudos_leitura_e_reunioes.sql
-- Fase 6: Web Push (Ensino 10h-13h + leitura, Reunião finalizada/pendente, Agenda e Cuidado Pastoral)

ALTER TYPE tipo_notificacao_enum ADD VALUE IF NOT EXISTS 'RELATORIO_PENDENTE';
ALTER TYPE tipo_notificacao_enum ADD VALUE IF NOT EXISTS 'LEMBRETE_EVENTO';
ALTER TYPE tipo_notificacao_enum ADD VALUE IF NOT EXISTS 'ALERTA_EVASAO';
ALTER TYPE tipo_notificacao_enum ADD VALUE IF NOT EXISTS 'GRUPO_SEM_REUNIAO';

CREATE TABLE IF NOT EXISTS ensino_estudo_leituras (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  estudo_id UUID NOT NULL REFERENCES ensino_estudos(id) ON DELETE CASCADE,
  usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  lido_em TIMESTAMPTZ,
  ultimo_lembrete_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (estudo_id, usuario_id)
);

CREATE INDEX IF NOT EXISTS idx_estudo_leituras_usuario
  ON ensino_estudo_leituras (usuario_id, lido_em);

ALTER TABLE celula_reunioes
  ADD COLUMN IF NOT EXISTS relatorio_notificado_em TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ultimo_lembrete_pendente_em TIMESTAMPTZ;
