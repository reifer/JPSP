# 00-DB-SCHEMA-GLOBAL: Modelo Relacional Unificado (PostgreSQL) — Sistema Jovens PSP

Este documento consolida a arquitetura de dados do **Sistema Integrado de Gestão da Juventude do Presbitério**, unificando as especificações de infraestrutura multi-tenant e controle de acesso (`sdd-core-arquitetura.md` e `SDD.md`) com os modelos de domínio dos cinco módulos operacionais (**Pessoas**, **Grupos**, **Ensino**, **Financeiro** e **Agenda**). O objetivo é fornecer uma fonte única de verdade em PostgreSQL, eliminando redundâncias estruturais e garantindo isolamento estrito entre as **13 igrejas locais** com capacidade de consolidação e publicação compartilhada para o **Presbitério (`ADMIN_GLOBAL`)**.

---

## 1. Arquitetura Multi-Tenant e Premissas de Unificação

A modelagem global substitui o conceito genérico de `organizations` presente nos levantamentos individuais dos módulos por uma hierarquia de três níveis extraída da arquitetura core: o **Presbitério** (`presbiterios`) como entidade raiz, as **13 Igrejas Locais / Grupos de Jovens** (`igrejas_locais`) como *tenants* operacionais identificados por `igreja_id`, e as **Células** (`celulas`) como sub-escopos organizacionais identificados por `celula_id`.

Para suportar recursos que pertencem ora a uma igreja específica, ora ao Presbitério como um todo, as entidades híbridas dos módulos **Ensino**, **Financeiro** e **Agenda** (bem como taxonomias compartilháveis de **Pessoas** e **Grupos**) adotam o padrão de **Escopo Híbrido** por meio da coluna `escopo` (`PRESBITERIO | LOCAL`) associada a uma restrição de integridade (`CHECK`). Quando `escopo = 'PRESBITERIO'`, o registro vincula-se obrigatoriamente a `presbiterio_id` com `igreja_id IS NULL`; quando `escopo = 'LOCAL'`, vincula-se obrigatoriamente a `igreja_id`. Além disso, todas as entidades críticas preservam histórico por meio de *soft delete* (`deleted_at`) e auditoria centralizada em `audit_logs`, evitando exclusões físicas que comprometeriam a rastreabilidade pastoral, acadêmica ou contábil.

---

## 2. Consolidação de Entidades e Eliminação de Duplicidades

Durante o cruzamento entre a arquitetura core e os cinco levantamentos modulares, diversas tabelas surgiram com nomes diferentes para o mesmo conceito de negócio ou com estruturas de auditoria replicadas por módulo. A tabela abaixo detalha como essas sobreposições foram resolvidas para manter um esquema relacional único e coeso.

| **Entidades Originais nos Módulos** | **Entidade Unificada no Schema Global** | **Decisão Arquitetural e Justificativa** |
| --- | --- | --- |
| `organizations` (Pessoas, Grupos, Ensino, Financeiro, Agenda) | `presbiterios` + `igrejas_locais` | Substitui o *tenant* plano por hierarquia de Presbitério (global) e 13 Igrejas Locais (`igreja_id`). |
| `people` (`Pessoas.md`) + `pessoas` (`SDD.md`) | `pessoas` | Unifica o cadastro com `id UUID PRIMARY KEY` + `codigo BIGSERIAL NOT NULL UNIQUE`, `cpf` opcional e não único, documentos opcionais, atributos cadastrais completos (escolaridade, estado civil + campos condicionais de cônjuge, batismo + `local_batismo`, conversão, endereço, LGPD). |
| `users` (`Grupos.md`, `Pessoas.md`) + `usuarios` (`SDD.md`) | `usuarios` | Centraliza credenciais de autenticação em relação `1:1` estrita com `pessoas` (`pessoa_id UNIQUE`), removendo `password_hash` da tabela `pessoas`. |
| `groups` (`Grupos.md`) + `celulas` (`SDD.md`) | `celulas` | Consolida células e grupos em uma única tabela com `igreja_id`, autorrelacionamento `celula_origem_id`, geolocalização e regra de atividade de 30 dias (`ultima_reuniao_em`). |
| `group_members` (`Grupos.md`) + `celula_membros` (`SDD.md`) | `celula_membros` | Unifica vínculos e papéis (`LIDER`, `CO_LIDER`, `ANFITRIAO`, `MEMBRO`, `VISITANTE`), substituindo colunas rígidas `leader_1..4` por modelagem relacional com histórico (`data_entrada`, `data_saida`). |
| `person_audit_logs` (`Pessoas.md`) + `financial_audit_logs` (`Financeiro.md`) + `audit_logs` (`SDD.md`) | `audit_logs` | Elimina logs fragmentados por módulo, concentrando todas as trilhas imutáveis (`CREATE`, `UPDATE`, `DELETE`, `TRANSFER`, `LOGIN`) com `igreja_id` e `presbiterio_id`. |
| `person_roles` (`Pessoas.md`) vs. `papeis` (`SDD.md`) | `pessoa_cargos` (MDM) e `papeis` / `usuario_papeis` (RBAC) | Separa cargos ministeriais/organizacionais (`pessoa_cargos`) das permissões técnicas de acesso por escopo (`papeis` e `usuario_papeis`). |
| `spouse_name` (texto livre em `Pessoas.md`) | `pessoa_vinculos_familiares` | Substitui o campo textual frágil por grafo relacional tipado (`SPOUSE`, `PARENT`, `CHILD`, `SIBLING`) entre registros de `pessoas`. |

---

## 3. Diagrama Entidade-Relacionamento Global (Mermaid)

O diagrama a seguir conecta todas as 41 tabelas do sistema, evidenciando como `PRESBITERIOS`, `IGREJAS_LOCAIS` e `CELULAS` governam o isolamento e o compartilhamento de dados entre **Core/RBAC**, **Pessoas**, **Grupos**, **Ensino**, **Financeiro** e **Agenda**.

```mermaid
erDiagram
    %% ==========================================
    %% CORE, TENANTS & RBAC
    %% ==========================================
    PRESBITERIOS ||--o{ IGREJAS_LOCAIS : "congrega (13 unidades)"
    PRESBITERIOS ||--o{ USUARIO_PAPEIS : "escopo PRESBITERIO"
    IGREJAS_LOCAIS ||--o{ CELULAS : "possui"
    IGREJAS_LOCAIS ||--o{ PESSOAS : "vincula cadastro atual"
    IGREJAS_LOCAIS ||--o{ USUARIO_PAPEIS : "escopo IGREJA"
    CELULAS ||--o{ USUARIO_PAPEIS : "escopo CELULA"

    PESSOAS ||--o| USUARIOS : "autentica (1:1)"
    USUARIOS ||--o{ USUARIO_PAPEIS : "possui permissoes"
    PAPEIS ||--o{ USUARIO_PAPEIS : "define"
    USUARIOS ||--o{ AUDIT_LOGS : "executa"
    PRESBITERIOS |o--o{ AUDIT_LOGS : "contextualiza global"
    IGREJAS_LOCAIS |o--o{ AUDIT_LOGS : "contextualiza local"

    PESSOAS ||--o{ PESSOA_TRANSFERENCIAS : "registra historico"
    IGREJAS_LOCAIS ||--o{ PESSOA_TRANSFERENCIAS : "origem/destino"

    %% ==========================================
    %% MODULO PESSOAS (MDM)
    %% ==========================================
    PRESBITERIOS |o--o{ PESSOA_CATEGORIAS : "define global"
    IGREJAS_LOCAIS |o--o{ PESSOA_CATEGORIAS : "define local"
    PRESBITERIOS |o--o{ PESSOA_CARGOS : "define global"
    IGREJAS_LOCAIS |o--o{ PESSOA_CARGOS : "define local"
    PRESBITERIOS |o--o{ PESSOA_CAMPOS_ADICIONAIS : "configura global"
    IGREJAS_LOCAIS |o--o{ PESSOA_CAMPOS_ADICIONAIS : "configura local"

    PESSOAS ||--o{ PESSOA_CATEGORIA_VINCULOS : "classificada em"
    PESSOA_CATEGORIAS ||--o{ PESSOA_CATEGORIA_VINCULOS : "agrupa"

    PESSOAS ||--o{ PESSOA_CARGO_VINCULOS : "exerce"
    PESSOA_CARGOS ||--o{ PESSOA_CARGO_VINCULOS : "atribui"

    PESSOAS ||--o{ PESSOA_VALORES_CAMPOS_ADICIONAIS : "preenche"
    PESSOA_CAMPOS_ADICIONAIS ||--o{ PESSOA_VALORES_CAMPOS_ADICIONAIS : "define"

    IGREJAS_LOCAIS ||--o{ PESSOA_VINCULOS_FAMILIARES : "escopo"
    PESSOAS ||--o{ PESSOA_VINCULOS_FAMILIARES : "origem"
    PESSOAS ||--o{ PESSOA_VINCULOS_FAMILIARES : "relacionada"

    %% ==========================================
    %% MODULO GRUPOS / CELULAS
    %% ==========================================
    CELULAS |o--o{ CELULAS : "celula_origem_id"
    CELULAS ||--o{ CELULA_MEMBROS : "agrupa"
    PESSOAS ||--o{ CELULA_MEMBROS : "participa"

    PRESBITERIOS |o--o{ CELULA_CATEGORIAS : "padrao global"
    IGREJAS_LOCAIS |o--o{ CELULA_CATEGORIAS : "personaliza"
    CELULAS ||--o{ CELULA_CATEGORIA_VINCULOS : "classificada"
    CELULA_CATEGORIAS ||--o{ CELULA_CATEGORIA_VINCULOS : "etiqueta"

    CELULAS ||--o{ CELULA_REUNIOES : "realiza"
    USUARIOS |o--o{ CELULA_REUNIOES : "registra"
    CELULA_REUNIOES ||--o{ CELULA_REUNIAO_PRESENCAS : "computa"
    PESSOAS ||--o{ CELULA_REUNIAO_PRESENCAS : "comparece"

    %% ==========================================
    %% MODULO ENSINO
    %% ==========================================
    PRESBITERIOS |o--o{ ENSINO_ESTUDO_CATEGORIAS : "escopo global"
    IGREJAS_LOCAIS |o--o{ ENSINO_ESTUDO_CATEGORIAS : "escopo local"
    ENSINO_ESTUDO_CATEGORIAS |o--o{ ENSINO_ESTUDOS : "classifica"
    PRESBITERIOS |o--o{ ENSINO_ESTUDOS : "publica global"
    IGREJAS_LOCAIS |o--o{ ENSINO_ESTUDOS : "publica local"

    PRESBITERIOS |o--o{ ENSINO_ESCOLAS : "mantem global"
    IGREJAS_LOCAIS |o--o{ ENSINO_ESCOLAS : "mantem local"
    ENSINO_ESCOLAS ||--o{ ENSINO_TURMAS : "oferece"
    PRESBITERIOS |o--o{ ENSINO_TURMAS : "turma global"
    IGREJAS_LOCAIS |o--o{ ENSINO_TURMAS : "turma local"
    ENSINO_TURMAS ||--o{ ENSINO_TURMA_MATRICULAS : "matricula"
    PESSOAS ||--o{ ENSINO_TURMA_MATRICULAS : "cursa/leciona"
    IGREJAS_LOCAIS ||--o{ ENSINO_TURMA_MATRICULAS : "igreja do aluno"

    IGREJAS_LOCAIS ||--o{ ENSINO_ACOMPANHAMENTOS : "gerencia"
    CELULAS |o--o{ ENSINO_ACOMPANHAMENTOS : "sub-escopo"
    ENSINO_ACOMPANHAMENTOS ||--o{ ENSINO_ACOMPANHAMENTO_PARTICIPANTES : "acompanha"
    PESSOAS ||--o{ ENSINO_ACOMPANHAMENTO_PARTICIPANTES : "orienta/participa"

    %% ==========================================
    %% MODULO FINANCEIRO
    %% ==========================================
    PRESBITERIOS |o--o{ FINANCEIRO_CONTAS : "caixa global"
    IGREJAS_LOCAIS |o--o{ FINANCEIRO_CONTAS : "caixa local"
    PRESBITERIOS |o--o{ FINANCEIRO_CATEGORIAS : "plano global"
    IGREJAS_LOCAIS |o--o{ FINANCEIRO_CATEGORIAS : "plano local"
    PRESBITERIOS |o--o{ FINANCEIRO_CENTROS_CUSTOS : "cc global"
    IGREJAS_LOCAIS |o--o{ FINANCEIRO_CENTROS_CUSTOS : "cc local"
    PRESBITERIOS |o--o{ FINANCEIRO_CONTATO_CATEGORIAS : "escopo global"
    IGREJAS_LOCAIS |o--o{ FINANCEIRO_CONTATO_CATEGORIAS : "escopo local"
    PRESBITERIOS |o--o{ FINANCEIRO_CONTATOS : "fornecedor global"
    IGREJAS_LOCAIS |o--o{ FINANCEIRO_CONTATOS : "fornecedor local"
    FINANCEIRO_CONTATO_CATEGORIAS |o--o{ FINANCEIRO_CONTATOS : "agrupa"

    PRESBITERIOS |o--o{ FINANCEIRO_TRANSACOES : "lancamento global"
    IGREJAS_LOCAIS |o--o{ FINANCEIRO_TRANSACOES : "lancamento local"
    FINANCEIRO_CONTAS |o--o{ FINANCEIRO_TRANSACOES : "movimenta"
    FINANCEIRO_CATEGORIAS |o--o{ FINANCEIRO_TRANSACOES : "classifica"
    FINANCEIRO_CENTROS_CUSTOS |o--o{ FINANCEIRO_TRANSACOES : "aloca"
    FINANCEIRO_CONTATOS |o--o{ FINANCEIRO_TRANSACOES : "fornecedor/parceiro"
    PESSOAS |o--o{ FINANCEIRO_TRANSACOES : "contribuinte"
    CELULAS |o--o{ FINANCEIRO_TRANSACOES : "sub-escopo"
    FINANCEIRO_TRANSACOES |o--o| FINANCEIRO_TRANSACOES : "transacao_par_id"

    PRESBITERIOS |o--o{ FINANCEIRO_ORCAMENTOS : "orcamento global"
    IGREJAS_LOCAIS |o--o{ FINANCEIRO_ORCAMENTOS : "orcamento local"
    FINANCEIRO_ORCAMENTOS ||--o{ FINANCEIRO_ORCAMENTO_LINHAS : "detalha"
    FINANCEIRO_CATEGORIAS |o--o{ FINANCEIRO_ORCAMENTO_LINHAS : "planeja"
    FINANCEIRO_CENTROS_CUSTOS |o--o{ FINANCEIRO_ORCAMENTO_LINHAS : "segmenta"

    %% ==========================================
    %% MODULO AGENDA & EVENTOS
    %% ==========================================
    PRESBITERIOS |o--o{ AGENDA_CATEGORIAS : "escopo global"
    IGREJAS_LOCAIS |o--o{ AGENDA_CATEGORIAS : "escopo local"
    PRESBITERIOS |o--o{ AGENDA_ATIVIDADES : "atividade global"
    IGREJAS_LOCAIS |o--o{ AGENDA_ATIVIDADES : "atividade local"
    AGENDA_CATEGORIAS |o--o{ AGENDA_ATIVIDADES : "categoriza"
    CELULAS |o--o{ AGENDA_ATIVIDADES : "sincroniza"

    PRESBITERIOS |o--o{ AGENDA_EVENTOS : "evento global"
    IGREJAS_LOCAIS |o--o{ AGENDA_EVENTOS : "evento local"
    AGENDA_EVENTOS |o--o{ AGENDA_EVENTOS : "evento_origem_id"
    FINANCEIRO_CENTROS_CUSTOS |o--o{ AGENDA_EVENTOS : "vincula orcamento"
    AGENDA_EVENTOS ||--o{ AGENDA_EVENTO_INSCRICOES : "recebe"
    PESSOAS ||--o{ AGENDA_EVENTO_INSCRICOES : "inscreve-se"
    FINANCEIRO_TRANSACOES |o--o| AGENDA_EVENTO_INSCRICOES : "liquida"
    IGREJAS_LOCAIS ||--o{ AGENDA_EVENTO_INSCRICOES : "igreja do inscrito"

    PRESBITERIOS |o--o{ AGENDA_MURAIS : "aviso global"
    IGREJAS_LOCAIS |o--o{ AGENDA_MURAIS : "aviso local"
```

---

## 4. Script SQL DDL Completo (PostgreSQL)

O script abaixo está ordenado estritamente por dependência referencial (**Extensões → Enums → Tabelas Core/RBAC → Pessoas → Grupos → Ensino → Financeiro → Agenda → Índices e Constraints de Unicidade**), pronto para execução em ambiente PostgreSQL.

```sql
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
CREATE TYPE status_pessoa_enum AS ENUM ('ATIVO', 'INATIVO', 'VISITANTE', 'TRANSFERIDO', 'PENDENTE_REVISAO');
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
    logo_url TEXT,
    nome_ministerio VARCHAR(150) NOT NULL DEFAULT 'Sistema Jovens PSP',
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
    codigo BIGSERIAL NOT NULL UNIQUE,
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    celula_origem_id UUID REFERENCES celulas(id) ON DELETE SET NULL,
    nome VARCHAR(150) NOT NULL,
    descricao TEXT,
    capa_url TEXT,
    avatar_url TEXT,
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
    codigo BIGSERIAL NOT NULL UNIQUE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE RESTRICT,
    foto_url TEXT,
    nome_completo VARCHAR(180) NOT NULL,
    nome_social VARCHAR(100),
    cpf VARCHAR(14),
    documento_2 VARCHAR(50),
    email VARCHAR(255),
    telefone VARCHAR(30),
    telefone_2 VARCHAR(30),
    data_nascimento DATE,
    genero genero_pessoa_enum NOT NULL DEFAULT 'NAO_INFORMADO',
    escolaridade escolaridade_enum NOT NULL DEFAULT 'NENHUM',
    estado_civil estado_civil_enum NOT NULL DEFAULT 'SOLTEIRO',
    nome_conjuge VARCHAR(180),
    conjuge_convertido BOOLEAN,
    conjuge_pessoa_id UUID REFERENCES pessoas(id) ON DELETE SET NULL,
    data_conversao DATE,
    batizado BOOLEAN,
    data_batismo DATE,
    local_batismo VARCHAR(180),
    endereco_logradouro VARCHAR(255),
    endereco_numero VARCHAR(20),
    endereco_bairro VARCHAR(100),
    endereco_cep VARCHAR(20),
    endereco_cidade VARCHAR(100) DEFAULT 'São Paulo',
    endereco_estado VARCHAR(80) DEFAULT 'São Paulo',
    endereco_pais VARCHAR(80) DEFAULT 'Brazil',
    anotacoes_publicas TEXT,
    anotacoes_privadas TEXT,
    sem_celula BOOLEAN NOT NULL DEFAULT FALSE,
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
    senha_redefinida_em TIMESTAMPTZ,
    biometria_habilitada BOOLEAN NOT NULL DEFAULT FALSE,
    credencial_biometria_id VARCHAR(512),
    biometria_sign_count BIGINT NOT NULL DEFAULT 0,
    versao_token INTEGER NOT NULL DEFAULT 1,
    primeiro_acesso_concluido BOOLEAN NOT NULL DEFAULT FALSE,
    primeiro_acesso_concluido_em TIMESTAMPTZ,
    primeiro_acesso_solicitado_em TIMESTAMPTZ,
    ultimo_acesso TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX uq_usuarios_credencial_biometria_id
    ON usuarios (credencial_biometria_id)
    WHERE credencial_biometria_id IS NOT NULL;

CREATE INDEX idx_usuarios_primeiro_acesso_pendente
    ON usuarios (id)
    WHERE ativo = TRUE AND primeiro_acesso_concluido = FALSE;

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

-- Nota RBAC (docs/Estruturacao_RBAC.md / Migration 018 planejada):
-- Papéis mantidos: ADMIN_GLOBAL, ADMIN_LOCAL, LIDER_CELULA, MEMBRO (extintos: DIRETORIA_PRESBITERIO, PROFESSOR_ENSINO, TESOUREIRO_LOCAL).
-- Designações locais (FINANCEIRO, ESTUDOS) passam a ser gerenciadas via tabela igreja_designacoes.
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
    codigo BIGSERIAL NOT NULL UNIQUE,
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
    codigo BIGSERIAL NOT NULL UNIQUE,
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID NOT NULL REFERENCES celulas(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    funcao funcao_celula_enum NOT NULL DEFAULT 'MEMBRO',
    data_entrada DATE NOT NULL DEFAULT CURRENT_DATE,
    data_saida DATE,
    ativo BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE celula_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo BIGSERIAL NOT NULL UNIQUE,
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
    codigo BIGSERIAL NOT NULL UNIQUE,
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    celula_id UUID NOT NULL REFERENCES celulas(id) ON DELETE CASCADE,
    data_reuniao DATE NOT NULL,
    tema VARCHAR(200),
    estudo_id UUID REFERENCES ensino_estudos(id) ON DELETE SET NULL,
    valor_total NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (valor_total >= 0),
    qtd_visitantes INTEGER NOT NULL DEFAULT 0 CHECK (qtd_visitantes >= 0),
    offline_local_id UUID UNIQUE,
    registrado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    recepcao_descricao TEXT,
    recepcao_nota SMALLINT CHECK (recepcao_nota BETWEEN 0 AND 10),
    quebra_gelo_descricao TEXT,
    quebra_gelo_nota SMALLINT CHECK (quebra_gelo_nota BETWEEN 0 AND 10),
    musica_descricao TEXT,
    musica_nota SMALLINT CHECK (musica_nota BETWEEN 0 AND 10),
    mensagem_descricao TEXT,
    mensagem_nota SMALLINT CHECK (mensagem_nota BETWEEN 0 AND 10),
    comunhao_descricao TEXT,
    comunhao_nota SMALLINT CHECK (comunhao_nota BETWEEN 0 AND 10),
    avaliacao_grupo_nota SMALLINT CHECK (avaliacao_grupo_nota BETWEEN 0 AND 10),
    avaliacao_lider_nota SMALLINT CHECK (avaliacao_lider_nota BETWEEN 0 AND 10),
    nota_geral SMALLINT CHECK (nota_geral BETWEEN 0 AND 10),
    observacoes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE celula_reuniao_presencas (
    reuniao_id UUID NOT NULL REFERENCES celula_reunioes(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    presente BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (reuniao_id, pessoa_id)
);

CREATE TABLE celula_reuniao_visitantes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo BIGSERIAL NOT NULL UNIQUE,
    reuniao_id UUID NOT NULL REFERENCES celula_reunioes(id) ON DELETE CASCADE,
    nome VARCHAR(180) NOT NULL,
    contato VARCHAR(100),
    pessoa_id UUID REFERENCES pessoas(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 5. MÓDULO ENSINO (HÍBRIDO: PRESBITERIO | LOCAL)
-- ----------------------------------------------------------------------------
CREATE TABLE ensino_estudo_categorias (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo BIGSERIAL NOT NULL UNIQUE,
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    nome VARCHAR(100) NOT NULL,
    descricao TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_estudo_cat_escopo CHECK (
        (escopo = 'PRESBITERIO' AND presbiterio_id IS NOT NULL AND igreja_id IS NULL) OR
        (escopo = 'LOCAL' AND igreja_id IS NOT NULL)
    )
);

CREATE TABLE ensino_estudos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo BIGSERIAL NOT NULL UNIQUE,
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    categoria_id UUID REFERENCES ensino_estudo_categorias(id) ON DELETE SET NULL,
    titulo VARCHAR(255) NOT NULL,
    texto_biblico VARCHAR(255),
    temporada_serie VARCHAR(150),
    data_referencia DATE,
    datas_planejadas DATE[] NOT NULL DEFAULT '{}',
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

CREATE TABLE ensino_estudo_grupos (
    estudo_id UUID NOT NULL REFERENCES ensino_estudos(id) ON DELETE CASCADE,
    celula_id UUID NOT NULL REFERENCES celulas(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (estudo_id, celula_id)
);
CREATE INDEX idx_ensino_estudo_grupos_celula ON ensino_estudo_grupos(celula_id);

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
    descricao TEXT,
    valor_inscricao NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (valor_inscricao >= 0),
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

CREATE TABLE agenda_atividade_excecoes (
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

CREATE TABLE agenda_eventos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escopo escopo_recurso_enum NOT NULL DEFAULT 'LOCAL',
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    evento_origem_id UUID REFERENCES agenda_eventos(id) ON DELETE SET NULL,
    centro_custo_id UUID REFERENCES financeiro_centros_custos(id) ON DELETE SET NULL,
    titulo VARCHAR(200) NOT NULL,
    descricao TEXT,
    valor_inscricao NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (valor_inscricao >= 0),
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
    visitante_nome VARCHAR(180),
    visitante_email VARCHAR(255),
    visitante_telefone VARCHAR(30),
    checkin_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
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
CREATE INDEX idx_pessoas_cpf ON pessoas(cpf) WHERE cpf IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_pessoa_cat_presb_nome ON pessoa_categorias(presbiterio_id, LOWER(TRIM(nome))) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_pessoa_cat_local_nome ON pessoa_categorias(igreja_id, LOWER(TRIM(nome))) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE INDEX idx_pessoa_cat_vinculos_categoria ON pessoa_categoria_vinculos(categoria_id);
CREATE INDEX idx_usuario_papeis_usuario ON usuario_papeis(usuario_id) WHERE ativo = TRUE;
CREATE INDEX idx_usuario_papeis_igreja ON usuario_papeis(igreja_id) WHERE ativo = TRUE;
CREATE INDEX idx_audit_igreja_data ON audit_logs(igreja_id, created_at DESC);
CREATE INDEX idx_audit_presbiterio_data ON audit_logs(presbiterio_id, created_at DESC);

-- Grupos / Células
CREATE INDEX idx_celula_membros_celula ON celula_membros(celula_id) WHERE ativo = TRUE;
CREATE INDEX idx_celula_membros_pessoa ON celula_membros(pessoa_id) WHERE ativo = TRUE;
CREATE UNIQUE INDEX uq_celula_membro_ativo_unico ON celula_membros(celula_id, pessoa_id) WHERE ativo = TRUE;
CREATE INDEX idx_celula_reunioes_data ON celula_reunioes(igreja_id, celula_id, data_reuniao DESC);
CREATE INDEX idx_celula_reunioes_estudo ON celula_reunioes(estudo_id) WHERE estudo_id IS NOT NULL;
CREATE INDEX idx_celula_reuniao_visitantes_reuniao ON celula_reuniao_visitantes(reuniao_id);
CREATE UNIQUE INDEX uq_celula_cat_presb_nome ON celula_categorias(presbiterio_id, LOWER(TRIM(nome))) WHERE is_sistema = FALSE AND presbiterio_id IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_celula_cat_local_nome ON celula_categorias(igreja_id, LOWER(TRIM(nome))) WHERE is_sistema = FALSE AND igreja_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX idx_celula_cat_vinculos_categoria ON celula_categoria_vinculos(categoria_id);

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
CREATE UNIQUE INDEX uq_inscricao_evento_pessoa_ativa ON agenda_evento_inscricoes(evento_id, pessoa_id) WHERE pessoa_id IS NOT NULL AND status_inscricao <> 'CANCELADA';

-- Pessoas (índices adicionais - Migration 004)
CREATE INDEX idx_pessoas_aniversario ON pessoas(EXTRACT(MONTH FROM data_nascimento), EXTRACT(DAY FROM data_nascimento)) WHERE deleted_at IS NULL AND status = 'ATIVO' AND data_nascimento IS NOT NULL;
CREATE INDEX idx_pessoas_busca_nome ON pessoas USING gin(to_tsvector('portuguese', nome_completo)) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoa_transf_pessoa ON pessoa_transferencias(pessoa_id, data_transferencia DESC);

-- ----------------------------------------------------------------------------
-- 8. MÓDULO NOTIFICAÇÕES (IN-APP + WEB PUSH VAPID - Migration 003)
-- ----------------------------------------------------------------------------
CREATE TYPE tipo_notificacao_enum AS ENUM (
    'NOVO_ESTUDO',
    'ANIVERSARIANTE_DIA',
    'RELATORIO_CELULA',
    'NOVO_EVENTO_GLOBAL',
    'SISTEMA'
);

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

CREATE INDEX idx_push_sub_usuario_ativo ON push_subscriptions(usuario_id) WHERE ativo = TRUE;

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

CREATE INDEX idx_notificacoes_destinatario ON notificacoes(destinatario_usuario_id, lida, created_at DESC);
CREATE INDEX idx_notificacoes_igreja_data ON notificacoes(igreja_id, created_at DESC);
```

---

## 5. Isolamento por Igreja Local e Consolidação para o `ADMIN_GLOBAL`

O isolamento entre as **igrejas locais** (cadastradas dinamicamente em `igrejas_locais`) e a visão consolidada do **Pastor do Presbitério (`ADMIN_GLOBAL`)** são garantidos em conjunto pelo esquema relacional e pelo middleware `TenantGuard` no backend. Para usuários locais (`ADMIN_LOCAL`, `TESOUREIRO_LOCAL`, `LIDER_CELULA`, `PROFESSOR_ENSINO`, `MEMBRO`), o backend ignora identificadores enviados pelo frontend e injeta `req.tenantIgrejaId` (e `req.allowedCelulaIds` para líderes de célula) a partir do vínculo ativo em `usuario_papeis`. Para o `ADMIN_GLOBAL`, o cabeçalho `X-Context-Modo = PRESBITERIO` libera consultas agregadas sem filtro restritivo de `igreja_id`, enquanto `X-Context-Igreja-Id` permite operar em suporte ou gestão direta dentro de qualquer unidade — **com exceção do módulo Financeiro**, que é estritamente restrito a `ADMIN_LOCAL` e `TESOUREIRO_LOCAL` (`403 Forbidden` para `ADMIN_GLOBAL`).

| **Módulo** | **Tabelas Principais** | **Isolamento Estrito entre Igrejas (`LOCAL`)** | **Visibilidade Híbrida (`PRESBITERIO + LOCAL`)** | **Consolidação e Governança para `ADMIN_GLOBAL`** |
| --- | --- | --- | --- | --- |
| **Core & RBAC** | `presbiterios`, `igrejas_locais`, `usuarios`, `papeis`, `usuario_papeis`, `audit_logs` | Usuários locais visualizam apenas a própria `igreja_id` e seus vínculos ativos em `usuario_papeis`; logs em `audit_logs` são filtrados por `igreja_id`. | Não aplicável a dados operacionais; apenas `papeis` é catálogo global compartilhado. | Enxerga todas as unidades dinâmicas de `igrejas_locais`, gerencia criação de *tenants*, atribui papéis e audita ações globais (`presbiterio_id`) e locais. |
| **Pessoas** | `pessoas`, `pessoa_transferencias`, `pessoa_categorias`, `pessoa_cargos`, `pessoa_campos_adicionais`, `pessoa_vinculos_familiares` | Consultas em `pessoas` aplicam `WHERE igreja_id = :tenantIgrejaId`. `cpf` é opcional e **não** possui constraint `UNIQUE` obrigatória; `id UUID PRIMARY KEY` + `codigo BIGSERIAL` garantem identificação única. | `pessoa_categorias`, `pessoa_cargos` e `pessoa_campos_adicionais` aceitam `escopo = 'PRESBITERIO'` ou `'LOCAL'`. | Visualiza o rol consolidado do presbitério e gerencia pessoas (`igreja_id` opcional para `ADMIN_GLOBAL`), além de exclusão definitiva (`HARD_DELETE`) ou desativação (`INATIVO`). |
| **Grupos / Células** | `celulas`, `celula_membros`, `celula_categorias`, `celula_reunioes`, `celula_reuniao_presencas`, `celula_reuniao_visitantes` | `celulas` pertence estritamente a uma `igreja_id`. `LIDER_CELULA` tem acesso restringido adicionalmente por `celula_id IN (:allowedCelulaIds)`. | `celula_categorias` possui categorias nativas globais (`igreja_id IS NULL AND is_sistema = TRUE`) e categorias customizadas por igreja ou presbitério. | Consolida total de células ativas/inativas (regra de 30 dias via `ultima_reuniao_em`), taxa de frequência e visitantes das igrejas no dashboard do Presbitério. |
| **Ensino** | `ensino_estudos`, `ensino_estudo_categorias`, `ensino_escolas`, `ensino_turmas`, `ensino_turma_matriculas`, `ensino_acompanhamentos` | Turmas, escolas, estudos e acompanhamentos locais ficam isolados por `igreja_id` (`escopo = 'LOCAL'`). `ensino_acompanhamentos` suporta sub-escopo por `celula_id`. | Usuários locais leem recursos com `(escopo = 'PRESBITERIO') OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)`, podendo matricular jovens locais em turmas do Presbitério. | Cria trilhas, estudos e escolas globais (`escopo = 'PRESBITERIO'`) e consolida matrículas (`ensino_turma_matriculas.igreja_id`) e certificados das igrejas. |
| **Financeiro** | `financeiro_contas`, `financeiro_categorias`, `financeiro_centros_custos`, `financeiro_contatos`, `financeiro_transacoes`, `financeiro_orcamentos` | Cada igreja opera seu próprio caixa, plano de contas, contatos e orçamentos (`escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId`), acessível exclusivamente a `ADMIN_LOCAL` e `TESOUREIRO_LOCAL`. | Operacionalmente segregado: uma igreja local nunca acessa o caixa de outra igreja. | **Bloqueado (`403 Forbidden`)** conforme regra vigente desde a Fase A10: `ADMIN_GLOBAL` não acessa endpoints nem menus financeiros. |
| **Agenda & Eventos** | `agenda_categorias`, `agenda_atividades`, `agenda_atividade_excecoes`, `agenda_eventos`, `agenda_evento_inscricoes`, `agenda_murais` | Atividades, eventos, inscrições e murais locais são isolados por `igreja_id`. Atividades podem vincular-se a uma `celula_id` específica. | Calendário, eventos e mural aplicam `(escopo = 'PRESBITERIO') OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)` para exibição aos jovens e líderes locais. | Publica eventos e avisos globais (`escopo = 'PRESBITERIO'`) e consolida inscrições (`agenda_evento_inscricoes.igreja_id`) e check-ins por igreja participante. |
