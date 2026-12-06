-- ============================================================================
-- 00-DB-SCHEMA-GLOBAL.sql
-- Sistema Integrado de Gestão da Juventude do Presbitério (Sistema Jovens PSP)
-- PostgreSQL 15+ | Multi-Tenant Hierárquico + RBAC + 5 Módulos Unificados
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. EXTENSÕES
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ENUMS DE DOMÍNIO
-- ----------------------------------------------------------------------------
CREATE TYPE escopo_nivel_enum AS ENUM ('PRESBITERIO', 'IGREJA', 'CELULA', 'PROPRIO');
CREATE TYPE escopo_recurso_enum AS ENUM ('PRESBITERIO', 'LOCAL');

-- Pessoas
CREATE TYPE status_pessoa_enum AS ENUM ('ATIVO', 'INATIVO', 'VISITANTE', 'TRANSFERIDO');
CREATE TYPE genero_pessoa_enum AS ENUM ('MASCULINO', 'FEMININO', 'NAO_INFORMADO');
CREATE TYPE escolaridade_enum AS ENUM (
    'NENHUM', 'MATERNAL', 'EDUCACAO_INFANTIL', 'ENSINO_FUNDAMENTAL',
    'ENSINO_MEDIO', 'TECNOLOGO', 'BACHAREL', 'LICENCIATURA',
    'MESTRADO', 'DOUTORADO', 'OUTRO'
);
CREATE TYPE estado_civil_enum AS ENUM ('SOLTEIRO', 'CASADO', 'VIUVO', 'DIVORCIADO', 'OUTRO');
CREATE TYPE tipo_campo_adicional_enum AS ENUM (
    'FILE', 'DATE', 'MULTI_SELECT', 'SINGLE_CHOICE', 'SHORT_TEXT', 'LONG_TEXT'
);
CREATE TYPE tipo_vinculo_familiar_enum AS ENUM ('SPOUSE', 'PARENT', 'CHILD', 'SIBLING');

-- Grupos / Células
CREATE TYPE funcao_celula_enum AS ENUM ('LIDER', 'CO_LIDER', 'ANFITRIAO', 'MEMBRO', 'VISITANTE');
CREATE TYPE dia_semana_enum AS ENUM (
    'DOMINGO', 'SEGUNDA', 'TERCA', 'QUARTA', 'QUINTA', 'SEXTA', 'SABADO'
);
CREATE TYPE turno_enum AS ENUM ('NAO_DEFINIDO', 'MANHA', 'TARDE', 'NOITE');
CREATE TYPE perfil_genero_celula_enum AS ENUM ('MASCULINO', 'FEMININO', 'AMBOS');
CREATE TYPE status_celula_enum AS ENUM ('ATIVO', 'INATIVO', 'ARQUIVADO');

-- Ensino
CREATE TYPE status_turma_enum AS ENUM ('PREPARANDO', 'EM_ANDAMENTO', 'PAUSADA', 'FINALIZADA');
CREATE TYPE papel_turma_enum AS ENUM ('ALUNO', 'PROFESSOR');
CREATE TYPE status_matricula_enum AS ENUM ('ATIVO', 'CONCLUIDO', 'EVADIDO');
CREATE TYPE status_acompanhamento_enum AS ENUM ('EM_ANDAMENTO', 'CONCLUIDO', 'ATRASADO');
CREATE TYPE papel_acompanhamento_enum AS ENUM ('LIDER', 'MEMBRO');

-- Financeiro
CREATE TYPE tipo_categoria_financeira_enum AS ENUM ('RECEITA', 'DESPESA');
CREATE TYPE tipo_pessoa_contato_enum AS ENUM ('PF', 'PJ');
CREATE TYPE tipo_transacao_enum AS ENUM ('RECEITA', 'DESPESA', 'TRANSF_ENVIADA', 'TRANSF_RECEBIDA');
CREATE TYPE status_transacao_enum AS ENUM ('PAGO', 'PENDENTE');
CREATE TYPE metodo_contabil_enum AS ENUM ('CAIXA', 'COMPETENCIA');
CREATE TYPE status_orcamento_enum AS ENUM ('RASCUNHO', 'APROVADO', 'ENCERRADO', 'CANCELADO');

-- Agenda & Eventos
CREATE TYPE status_evento_enum AS ENUM ('RASCUNHO', 'PUBLICADO', 'ARQUIVADO');
CREATE TYPE status_inscricao_enum AS ENUM ('PENDENTE', 'CONFIRMADA', 'CANCELADA', 'LISTA_ESPERA');
CREATE TYPE tipo_mural_enum AS ENUM ('IMAGEM', 'TEXTO');

-- ----------------------------------------------------------------------------
-- 2. CORE, TENANTS & RBAC
-- ----------------------------------------------------------------------------
CREATE TABLE presbiterios (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nome VARCHAR(150) NOT NULL,
    sigla VARCHAR(20) NOT NULL,
    cidade_sede VARCHAR(100),
    uf CHAR(2),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE igrejas_locais (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    presbiterio_id UUID NOT NULL REFERENCES presbiterios(id) ON DELETE RESTRICT,
    nome_igreja VARCHAR(150) NOT NULL,
    nome_juventude VARCHAR(150) NOT NULL,
    slug VARCHAR(100) NOT NULL UNIQUE,
    logo_url TEXT,
    cor_primaria VARCHAR(7) DEFAULT '#1E3A8A',
    cidade VARCHAR(100),
    bairro VARCHAR(100),
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE celulas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    celula_origem_id UUID REFERENCES celulas(id) ON DELETE SET NULL,
    nome VARCHAR(150) NOT NULL,
    capa_url TEXT,
    data_abertura DATE,
    dia_semana dia_semana_enum NOT NULL DEFAULT 'TERCA',
    horario TIME,
    turno turno_enum DEFAULT 'NOITE',
    perfil_genero perfil_genero_celula_enum NOT NULL DEFAULT 'AMBOS',
    endereco VARCHAR(255),
    numero VARCHAR(30),
    bairro VARCHAR(120),
    cidade VARCHAR(120) DEFAULT 'São Paulo',
    estado VARCHAR(80) DEFAULT 'São Paulo',
    pais VARCHAR(80) DEFAULT 'Brazil',
    latitude DECIMAL(9,6),
    longitude DECIMAL(9,6),
    anotacoes TEXT,
    ultima_reuniao_em TIMESTAMPTZ,
    status status_celula_enum NOT NULL DEFAULT 'ATIVO',
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE pessoas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    foto_url TEXT,
    nome_completo VARCHAR(180) NOT NULL,
    nome_social VARCHAR(100),
    cpf VARCHAR(14) UNIQUE,
    documento_2 VARCHAR(50),
    email VARCHAR(255),
    telefone VARCHAR(30),
    telefone_2 VARCHAR(30),
    data_nascimento DATE,
    genero genero_pessoa_enum NOT NULL DEFAULT 'NAO_INFORMADO',
    escolaridade escolaridade_enum NOT NULL DEFAULT 'NENHUM',
    estado_civil estado_civil_enum NOT NULL DEFAULT 'SOLTEIRO',
    data_conversao DATE,
    batizado BOOLEAN,
    data_batismo DATE,
    endereco_logradouro VARCHAR(255),
    endereco_numero VARCHAR(20),
    endereco_bairro VARCHAR(100),
    endereco_cep VARCHAR(20),
    endereco_cidade VARCHAR(100) DEFAULT 'São Paulo',
    endereco_estado VARCHAR(80) DEFAULT 'São Paulo',
    endereco_pais VARCHAR(80) DEFAULT 'Brazil',
    anotacoes_publicas TEXT,
    anotacoes_privadas TEXT,
    lgpd_consent BOOLEAN NOT NULL DEFAULT FALSE,
    status status_pessoa_enum NOT NULL DEFAULT 'ATIVO',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE usuarios (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pessoa_id UUID NOT NULL UNIQUE REFERENCES pessoas(id) ON DELETE RESTRICT,
    email_login VARCHAR(180) NOT NULL UNIQUE,
    senha_hash TEXT NOT NULL,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    precisa_trocar_senha BOOLEAN NOT NULL DEFAULT FALSE,
    ultimo_acesso TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE pessoa_transferencias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE RESTRICT,
    igreja_origem_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    igreja_destino_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    autorizado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    motivo TEXT,
    data_transferencia TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_transferencia_igrejas_distintas CHECK (igreja_origem_id <> igreja_destino_id)
);

CREATE TABLE papeis (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo VARCHAR(50) NOT NULL UNIQUE,
    nome VARCHAR(100) NOT NULL,
    nivel_escopo escopo_nivel_enum NOT NULL,
    permissoes JSONB NOT NULL DEFAULT '{}'::jsonb,
    descricao TEXT
);

CREATE TABLE usuario_papeis (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    papel_id UUID NOT NULL REFERENCES papeis(id) ON DELETE RESTRICT,
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID REFERENCES celulas(id) ON DELETE CASCADE,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    atribuido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    atribuido_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    CONSTRAINT chk_escopo_valido CHECK (
        (presbiterio_id IS NOT NULL AND igreja_id IS NULL AND celula_id IS NULL) OR
        (presbiterio_id IS NULL AND igreja_id IS NOT NULL AND celula_id IS NULL) OR
        (presbiterio_id IS NULL AND igreja_id IS NOT NULL AND celula_id IS NOT NULL)
    )
);

CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE SET NULL,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE SET NULL,
    entidade VARCHAR(80) NOT NULL,
    entidade_id UUID NOT NULL,
    acao VARCHAR(30) NOT NULL,
    dados_anteriores JSONB,
    dados_novos JSONB,
    ip_address VARCHAR(45),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. MÓDULO PESSOAS (TAXONOMIAS, CAMPOS ADICIONAIS E GRAFO FAMILIAR)
-- ----------------------------------------------------------------------------
CREATE TABLE pessoa_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    descricao TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_pessoa_cat_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE pessoa_categoria_vinculos (
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    categoria_id UUID NOT NULL REFERENCES pessoa_categorias(id) ON DELETE CASCADE,
    atribuido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (pessoa_id, categoria_id)
);

CREATE TABLE pessoa_cargos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_pessoa_cargo_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE pessoa_cargo_vinculos (
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    cargo_id UUID NOT NULL REFERENCES pessoa_cargos(id) ON DELETE CASCADE,
    atribuido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (pessoa_id, cargo_id)
);

CREATE TABLE pessoa_campos_adicionais (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    rotulo VARCHAR(120) NOT NULL,
    tipo_campo tipo_campo_adicional_enum NOT NULL,
    opcoes_json JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_campo_adicional_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE pessoa_valores_campos_adicionais (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    campo_id UUID NOT NULL REFERENCES pessoa_campos_adicionais(id) ON DELETE CASCADE,
    valor_texto TEXT,
    valor_data DATE,
    valor_json JSONB,
    arquivo_url TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_pessoa_campo_adicional UNIQUE (pessoa_id, campo_id)
);

CREATE TABLE pessoa_vinculos_familiares (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    pessoa_relacionada_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    tipo_vinculo tipo_vinculo_familiar_enum NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_vinculo_familiar_distinto CHECK (pessoa_id <> pessoa_relacionada_id),
    CONSTRAINT uq_vinculo_familiar UNIQUE (pessoa_id, pessoa_relacionada_id, tipo_vinculo)
);

-- ----------------------------------------------------------------------------
-- 4. MÓDULO GRUPOS / CÉLULAS
-- ----------------------------------------------------------------------------
CREATE TABLE celula_membros (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID NOT NULL REFERENCES celulas(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    funcao funcao_celula_enum NOT NULL DEFAULT 'MEMBRO',
    data_entrada DATE NOT NULL DEFAULT CURRENT_DATE,
    data_saida DATE,
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT uq_celula_pessoa_ativa UNIQUE (celula_id, pessoa_id, ativo)
);

CREATE TABLE celula_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    descricao VARCHAR(255),
    is_sistema BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_celula_cat_sistema CHECK (
        (is_sistema = TRUE AND igreja_id IS NULL) OR
        (is_sistema = FALSE AND (presbiterio_id IS NOT NULL OR igreja_id IS NOT NULL))
    )
);

CREATE TABLE celula_categoria_vinculos (
    celula_id UUID NOT NULL REFERENCES celulas(id) ON DELETE CASCADE,
    categoria_id UUID NOT NULL REFERENCES celula_categorias(id) ON DELETE CASCADE,
    PRIMARY KEY (celula_id, categoria_id)
);

CREATE TABLE celula_reunioes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID NOT NULL REFERENCES celulas(id) ON DELETE CASCADE,
    data_reuniao DATE NOT NULL,
    tema VARCHAR(200),
    qtd_visitantes INTEGER NOT NULL DEFAULT 0 CHECK (qtd_visitantes >= 0),
    registrado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE celula_reuniao_presencas (
    reuniao_id UUID NOT NULL REFERENCES celula_reunioes(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    presente BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (reuniao_id, pessoa_id)
);

-- ----------------------------------------------------------------------------
-- 5. MÓDULO ENSINO (HÍBRIDO: PRESBITERIO | LOCAL)
-- ----------------------------------------------------------------------------
CREATE TABLE ensino_estudo_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_estudo_cat_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE ensino_estudos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    categoria_id UUID REFERENCES ensino_estudo_categorias(id) ON DELETE SET NULL,
    titulo VARCHAR(255) NOT NULL,
    conteudo_html TEXT,
    anexo_url TEXT,
    criado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_estudo_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE ensino_escolas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(150) NOT NULL,
    descricao TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_escola_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE ensino_turmas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    escola_id UUID NOT NULL REFERENCES ensino_escolas(id) ON DELETE RESTRICT,
    nome VARCHAR(150) NOT NULL,
    turno turno_enum NOT NULL DEFAULT 'NAO_DEFINIDO',
    status status_turma_enum NOT NULL DEFAULT 'PREPARANDO',
    descricao TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_turma_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE ensino_turma_matriculas (
    turma_id UUID NOT NULL REFERENCES ensino_turmas(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    papel papel_turma_enum NOT NULL DEFAULT 'ALUNO',
    status_matricula status_matricula_enum NOT NULL DEFAULT 'ATIVO',
    matriculado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (turma_id, pessoa_id)
);

CREATE TABLE ensino_acompanhamentos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID REFERENCES celulas(id) ON DELETE SET NULL,
    titulo VARCHAR(200) NOT NULL,
    progresso_percentual NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (progresso_percentual BETWEEN 0 AND 100),
    data_limite DATE,
    status status_acompanhamento_enum NOT NULL DEFAULT 'EM_ANDAMENTO',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE ensino_acompanhamento_participantes (
    acompanhamento_id UUID NOT NULL REFERENCES ensino_acompanhamentos(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    papel papel_acompanhamento_enum NOT NULL,
    PRIMARY KEY (acompanhamento_id, pessoa_id, papel)
);

-- ----------------------------------------------------------------------------
-- 6. MÓDULO FINANCEIRO (HÍBRIDO: PRESBITERIO | LOCAL)
-- ----------------------------------------------------------------------------
CREATE TABLE financeiro_contas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(120) NOT NULL,
    descricao VARCHAR(255),
    saldo_inicial NUMERIC(15,2) NOT NULL DEFAULT 0.00,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_conta_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE financeiro_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(120) NOT NULL,
    descricao TEXT,
    tipo tipo_categoria_financeira_enum NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_cat_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE financeiro_centros_custos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(120) NOT NULL,
    descricao TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_cc_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE financeiro_contato_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_contato_cat_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE financeiro_contatos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    categoria_id UUID REFERENCES financeiro_contato_categorias(id) ON DELETE SET NULL,
    tipo_pessoa tipo_pessoa_contato_enum NOT NULL DEFAULT 'PF',
    nome VARCHAR(180) NOT NULL,
    email VARCHAR(255),
    telefone_1 VARCHAR(30),
    telefone_2 VARCHAR(30),
    anotacoes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_contato_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE financeiro_transacoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID REFERENCES celulas(id) ON DELETE SET NULL,
    conta_id UUID REFERENCES financeiro_contas(id) ON DELETE SET NULL,
    categoria_id UUID REFERENCES financeiro_categorias(id) ON DELETE SET NULL,
    centro_custo_id UUID REFERENCES financeiro_centros_custos(id) ON DELETE SET NULL,
    contato_id UUID REFERENCES financeiro_contatos(id) ON DELETE SET NULL,
    pessoa_id UUID REFERENCES pessoas(id) ON DELETE SET NULL,
    transacao_par_id UUID REFERENCES financeiro_transacoes(id) ON DELETE SET NULL,
    tipo tipo_transacao_enum NOT NULL,
    status status_transacao_enum NOT NULL DEFAULT 'PAGO',
    descricao VARCHAR(255) NOT NULL,
    valor NUMERIC(15,2) NOT NULL CHECK (valor >= 0),
    data_competencia DATE NOT NULL,
    data_vencimento DATE NOT NULL,
    data_pagamento DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_transacao_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE financeiro_orcamentos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    ano_fiscal SMALLINT NOT NULL,
    nome VARCHAR(150) NOT NULL,
    metodo_contabil metodo_contabil_enum NOT NULL DEFAULT 'CAIXA',
    versao_rotulo VARCHAR(50) NOT NULL DEFAULT 'Versão inicial',
    status status_orcamento_enum NOT NULL DEFAULT 'RASCUNHO',
    observacoes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_orc_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE financeiro_orcamento_linhas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    orcamento_id UUID NOT NULL REFERENCES financeiro_orcamentos(id) ON DELETE CASCADE,
    categoria_id UUID REFERENCES financeiro_categorias(id) ON DELETE SET NULL,
    centro_custo_id UUID REFERENCES financeiro_centros_custos(id) ON DELETE SET NULL,
    mes SMALLINT NOT NULL CHECK (mes BETWEEN 1 AND 12),
    valor_planejado NUMERIC(15,2) NOT NULL DEFAULT 0.00
);

-- ----------------------------------------------------------------------------
-- 7. MÓDULO AGENDA & EVENTOS (HÍBRIDO: PRESBITERIO | LOCAL)
-- ----------------------------------------------------------------------------
CREATE TABLE agenda_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    cor_hex VARCHAR(7),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_agenda_cat_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE agenda_atividades (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID REFERENCES celulas(id) ON DELETE SET NULL,
    categoria_id UUID REFERENCES agenda_categorias(id) ON DELETE SET NULL,
    titulo VARCHAR(200) NOT NULL,
    inicio_em TIMESTAMPTZ NOT NULL,
    fim_em TIMESTAMPTZ NOT NULL,
    dia_inteiro BOOLEAN NOT NULL DEFAULT FALSE,
    rrule TEXT,
    local VARCHAR(255),
    descricao TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_agenda_datas CHECK (fim_em >= inicio_em),
    CONSTRAINT chk_agenda_ativ_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE agenda_eventos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    evento_origem_id UUID REFERENCES agenda_eventos(id) ON DELETE SET NULL,
    centro_custo_id UUID REFERENCES financeiro_centros_custos(id) ON DELETE SET NULL,
    titulo VARCHAR(200) NOT NULL,
    inicio_em TIMESTAMPTZ NOT NULL,
    fim_em TIMESTAMPTZ,
    local_nome VARCHAR(255),
    pago BOOLEAN NOT NULL DEFAULT FALSE,
    status status_evento_enum NOT NULL DEFAULT 'RASCUNHO',
    limite_vagas INTEGER CHECK (limite_vagas > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_agenda_evento_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE agenda_evento_inscricoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    evento_id UUID NOT NULL REFERENCES agenda_eventos(id) ON DELETE CASCADE,
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    pessoa_id UUID REFERENCES pessoas(id) ON DELETE SET NULL,
    transacao_financeira_id UUID REFERENCES financeiro_transacoes(id) ON DELETE SET NULL,
    status_inscricao status_inscricao_enum NOT NULL DEFAULT 'PENDENTE',
    codigo_checkin VARCHAR(64) NOT NULL UNIQUE,
    checkin_em TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE agenda_murais (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    tipo_item tipo_mural_enum NOT NULL,
    titulo VARCHAR(150),
    conteudo_texto TEXT,
    imagem_url TEXT,
    ordem_exibicao INTEGER NOT NULL DEFAULT 0,
    expira_em TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_agenda_mural_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

-- ----------------------------------------------------------------------------
-- 8. ÍNDICES DE PERFORMANCE, MULTI-TENANCY E UNICIDADE POR ESCOPO
-- ----------------------------------------------------------------------------
-- Core & RBAC
CREATE INDEX idx_igrejas_presbiterio ON igrejas_locais(presbiterio_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_celulas_igreja ON celulas(igreja_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_celulas_ultima_reuniao ON celulas(igreja_id, ultima_reuniao_em) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoas_igreja ON pessoas(igreja_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoas_status ON pessoas(igreja_id, status) WHERE deleted_at IS NULL;
CREATE INDEX idx_usuario_papeis_usuario ON usuario_papeis(usuario_id) WHERE ativo = TRUE;
CREATE INDEX idx_usuario_papeis_igreja ON usuario_papeis(igreja_id) WHERE ativo = TRUE;
CREATE INDEX idx_audit_igreja_data ON audit_logs(igreja_id, created_at DESC);
CREATE INDEX idx_audit_presbiterio_data ON audit_logs(presbiterio_id, created_at DESC);

-- Grupos / Células
CREATE INDEX idx_celula_membros_celula ON celula_membros(celula_id) WHERE ativo = TRUE;
CREATE INDEX idx_celula_membros_pessoa ON celula_membros(pessoa_id) WHERE ativo = TRUE;
CREATE INDEX idx_celula_reunioes_data ON celula_reunioes(igreja_id, celula_id, data_reuniao DESC);

-- Ensino
CREATE UNIQUE INDEX uq_ensino_estudo_cat_local ON ensino_estudo_categorias(igreja_id, nome) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_ensino_estudo_cat_presb ON ensino_estudo_categorias(presbiterio_id, nome) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE INDEX idx_ensino_estudos_escopo ON ensino_estudos(escopo, igreja_id, presbiterio_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_ensino_escolas_escopo ON ensino_escolas(escopo, igreja_id, presbiterio_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_ensino_turmas_escola ON ensino_turmas(escola_id, status) WHERE deleted_at IS NULL;
CREATE INDEX idx_ensino_matriculas_igreja ON ensino_turma_matriculas(igreja_id, turma_id);
CREATE INDEX idx_ensino_acomp_igreja ON ensino_acompanhamentos(igreja_id, status) WHERE deleted_at IS NULL;

-- Financeiro
CREATE UNIQUE INDEX uq_fin_cat_local ON financeiro_categorias(igreja_id, tipo, nome) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_cat_presb ON financeiro_categorias(presbiterio_id, tipo, nome) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_cc_local ON financeiro_centros_custos(igreja_id, nome) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_cc_presb ON financeiro_centros_custos(presbiterio_id, nome) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE INDEX idx_fin_contas_escopo ON financeiro_contas(escopo, igreja_id, presbiterio_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_fin_transacoes_tenant_datas ON financeiro_transacoes(escopo, igreja_id, status, data_vencimento) WHERE deleted_at IS NULL;
CREATE INDEX idx_fin_transacoes_competencia ON financeiro_transacoes(igreja_id, data_competencia) WHERE deleted_at IS NULL;
CREATE INDEX idx_fin_transacoes_pessoa ON financeiro_transacoes(pessoa_id) WHERE deleted_at IS NULL;

-- Agenda & Eventos
CREATE UNIQUE INDEX uq_agenda_cat_local ON agenda_categorias(igreja_id, nome) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_agenda_cat_presb ON agenda_categorias(presbiterio_id, nome) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE INDEX idx_agenda_ativ_periodo ON agenda_atividades(escopo, igreja_id, inicio_em, fim_em) WHERE deleted_at IS NULL;
CREATE INDEX idx_agenda_eventos_escopo ON agenda_eventos(escopo, igreja_id, status, inicio_em) WHERE deleted_at IS NULL;
CREATE INDEX idx_agenda_inscricoes_evento ON agenda_evento_inscricoes(evento_id, igreja_id, status_inscricao);
