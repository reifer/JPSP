-- ============================================================================
-- 005_agenda_excecoes_e_colunas.sql
-- Módulo 05 (Agenda): Exceções de recorrência RRULE e colunas complementares
-- ============================================================================

CREATE TABLE IF NOT EXISTS agenda_atividade_excecoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    atividade_id UUID NOT NULL REFERENCES agenda_atividades(id) ON DELETE CASCADE,
    data_ocorrencia_original TIMESTAMPTZ NOT NULL,
    cancelada BOOLEAN NOT NULL DEFAULT FALSE,
    novo_inicio_em TIMESTAMPTZ,
    novo_fim_em TIMESTAMPTZ,
    novo_local VARCHAR(255),
    motivo VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_atividade_excecao UNIQUE (atividade_id, data_ocorrencia_original),
    CONSTRAINT chk_excecao_datas CHECK (
        (cancelada = TRUE) OR (novo_inicio_em IS NOT NULL AND novo_fim_em IS NOT NULL AND novo_fim_em >= novo_inicio_em)
    )
);

ALTER TABLE agenda_eventos
    ADD COLUMN IF NOT EXISTS descricao TEXT,
    ADD COLUMN IF NOT EXISTS valor_inscricao NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (valor_inscricao >= 0);

ALTER TABLE agenda_evento_inscricoes
    ADD COLUMN IF NOT EXISTS visitante_nome VARCHAR(180),
    ADD COLUMN IF NOT EXISTS visitante_email VARCHAR(255),
    ADD COLUMN IF NOT EXISTS visitante_telefone VARCHAR(30),
    ADD COLUMN IF NOT EXISTS checkin_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_inscricao_evento_pessoa_ativa
    ON agenda_evento_inscricoes(evento_id, pessoa_id)
    WHERE pessoa_id IS NOT NULL AND status_inscricao <> 'CANCELADA';
