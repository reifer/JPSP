-- ============================================================================
-- 003_init_notificacoes_schema.sql
-- Módulo 09: Notificações In-App + Web Push VAPID
-- ============================================================================

CREATE TYPE tipo_notificacao_enum AS ENUM (
    'NOVO_ESTUDO',
    'ANIVERSARIANTE_DIA',
    'RELATORIO_CELULA',
    'NOVO_EVENTO_GLOBAL',
    'SISTEMA'
);

-- 1. Assinaturas Web Push (VAPID) por Dispositivo do Usuário
CREATE TABLE push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent VARCHAR(255),
    dispositivo_nome VARCHAR(100),
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    falhas_consecutivas SMALLINT NOT NULL DEFAULT 0,
    ultimo_erro TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_push_sub_usuario_ativo
    ON push_subscriptions(usuario_id)
    WHERE ativo = TRUE;

-- 2. Caixa de Entrada de Notificações In-App
CREATE TABLE notificacoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    destinatario_usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    ator_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    tipo tipo_notificacao_enum NOT NULL,
    titulo VARCHAR(160) NOT NULL,
    mensagem TEXT NOT NULL,
    url_destino VARCHAR(255),
    entidade_origem VARCHAR(80),
    entidade_origem_id UUID,
    metadados JSONB NOT NULL DEFAULT '{}'::jsonb,
    lida BOOLEAN NOT NULL DEFAULT FALSE,
    lida_em TIMESTAMPTZ,
    push_enviado BOOLEAN NOT NULL DEFAULT FALSE,
    push_enviado_em TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notificacoes_destinatario
    ON notificacoes(destinatario_usuario_id, lida, created_at DESC);

CREATE INDEX idx_notificacoes_igreja_data
    ON notificacoes(igreja_id, created_at DESC);
