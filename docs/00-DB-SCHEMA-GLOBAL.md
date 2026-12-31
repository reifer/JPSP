# 00-DB-SCHEMA-GLOBAL: Modelo Relacional Unificado (PostgreSQL) — Lighthouse Sistema de Gestão Ministerial

Este documento consolida a arquitetura de dados do **Lighthouse Sistema de Gestão Ministerial**, unificando as especificações de infraestrutura multi-tenant, autenticação, notificações e controle de acesso (`RBAC` de 4 papéis + designações locais) com os modelos de domínio dos cinco módulos operacionais (**Pessoas**, **Grupos**, **Ensino**, **Financeiro** e **Agenda**). O objetivo é fornecer uma fonte única de verdade em PostgreSQL alinhada às migrations `001`–`025`, garantindo isolamento estrito entre as **igrejas locais** (`igrejas_locais`) com capacidade de consolidação e publicação compartilhada para o **Presbitério (`ADMIN_GLOBAL`)**.

---

## 1. Arquitetura Multi-Tenant e Premissas de Unificação

A modelagem global substitui o conceito genérico de `organizations` por uma hierarquia de três níveis extraída da arquitetura core: o **Presbitério** (`presbiterios`) como entidade raiz, as **Igrejas Locais** (`igrejas_locais`) como *tenants* operacionais dinâmicos identificados por `igreja_id`, e os **Grupos / Células** (`celulas`) como sub-escopos organizacionais identificados por `celula_id`.

Para suportar recursos que pertencem ora a uma igreja específica, ora ao Presbitério como um todo, as entidades híbridas dos módulos **Ensino**, **Financeiro** e **Agenda** (bem como taxonomias compartilháveis de **Pessoas** e **Grupos**) adotam o padrão de **Escopo Híbrido** por meio da coluna `escopo` (`PRESBITERIO | LOCAL`) associada a uma restrição de integridade (`CHECK`). Quando `escopo = 'PRESBITERIO'`, o registro vincula-se obrigatoriamente a `presbiterio_id` com `igreja_id IS NULL`; quando `escopo = 'LOCAL'`, vincula-se obrigatoriamente a `igreja_id`. Além disso, todas as entidades críticas preservam histórico por meio de *soft delete* (`deleted_at`) e auditoria centralizada e **imutável** em `audit_logs` (protegida por trigger `BEFORE UPDATE OR DELETE / TRUNCATE`, mascaramento LGPD de PII e retenção operacional de 730 dias).

---

## 2. Consolidação de Entidades e Eliminação de Duplicidades

Durante o cruzamento entre a arquitetura core e os cinco levantamentos modulares, diversas tabelas surgiram com nomes diferentes para o mesmo conceito de negócio ou com estruturas de auditoria replicadas por módulo. A tabela abaixo detalha como essas sobreposições foram resolvidas para manter um esquema relacional único e coeso.

| **Entidades Originais nos Módulos** | **Entidade Unificada no Schema Global** | **Decisão Arquitetural e Justificativa** |
| --- | --- | --- |
| `organizations` (Pessoas, Grupos, Ensino, Financeiro, Agenda) | `presbiterios` + `igrejas_locais` | Substitui o *tenant* plano por hierarquia de Presbitério (global) e Igrejas Locais (`igreja_id`) cadastradas dinamicamente. |
| `people` (`Pessoas.md`) + `pessoas` (`SDD.md`) | `pessoas` | Unifica o cadastro com `id UUID PRIMARY KEY` + `codigo BIGSERIAL NOT NULL UNIQUE` (opaco global à instância), `cpf` opcional e não único, `sem_celula` sincronizado com `celula_membros`, atributos cadastrais completos (escolaridade, estado civil + campos condicionais de cônjuge sincronizados com `SPOUSE`, batismo + `local_batismo`, conversão, endereço sem defaults geográficos hardcoded, LGPD). |
| `users` (`Grupos.md`, `Pessoas.md`) + `usuarios` (`SDD.md`) | `usuarios` | Centraliza credenciais de autenticação em relação `1:1` estrita com `pessoas` (`pessoa_id UNIQUE`), `email_login VARCHAR(255)` com unicidade `LOWER(TRIM(email_login))`, WebAuthn (`biometria_habilitada`, `credencial_biometria_id`, `biometria_sign_count`), `versao_token` e ciclo de primeiro acesso (`primeiro_acesso_concluido*`). |
| `groups` (`Grupos.md`) + `celulas` (`SDD.md`) | `celulas` | Consolida células e grupos em uma única tabela com `igreja_id`, autorrelacionamento `celula_origem_id`, geolocalização, regra de atividade de 30 dias (`ultima_reuniao_em`) e `status` (`ATIVO \| INATIVO \| ARQUIVADO`). |
| `group_members` (`Grupos.md`) + `celula_membros` (`SDD.md`) | `celula_membros` | Unifica vínculos e papéis (`LIDER`, `CO_LIDER`, `ANFITRIAO`, `MEMBRO`, `VISITANTE`), com `uq_celula_membro_ativo_unico` e sincronia automática de `pessoas.sem_celula`. |
| `person_audit_logs` (`Pessoas.md`) + `financial_audit_logs` (`Financeiro.md`) + `audit_logs` (`SDD.md`) | `audit_logs` | Concentra todas as trilhas imutáveis (`CREATE`, `UPDATE`, `DELETE`, `TRANSFER`, `LOGIN`, `CHECKIN`, etc.) com mascaramento LGPD de PII e bloqueio de `UPDATE`/`DELETE`/`TRUNCATE` via `fn_prevent_audit_logs_mutation()`. |
| `person_roles` (`Pessoas.md`) vs. `papeis` (`SDD.md`) | `pessoa_cargos` (MDM), `papeis` / `usuario_papeis` (4 papéis RBAC) e `igreja_designacoes` (`FINANCEIRO`, `ESTUDOS`) | Separa cargos ministeriais (`pessoa_cargos`) dos 4 papéis técnicos (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`, `MEMBRO`) e das designações locais por igreja (`igreja_designacoes`). |
| `spouse_name` (texto livre em `Pessoas.md`) | `pessoa_vinculos_familiares` + `pessoas.{nome_conjuge, conjuge_convertido, conjuge_pessoa_id}` | Mantém grafo familiar tipado (`SPOUSE`, `PARENT`, `CHILD`, `SIBLING`) com sincronia bidirecional automática para `SPOUSE` ↔ `conjuge_pessoa_id`. |

---

## 3. Diagrama Entidade-Relacionamento Global (Mermaid)

O diagrama a seguir conecta as **52 tabelas** do sistema (incluindo `schema_migrations`, `igreja_designacoes`, módulos operacionais, notificações e tabelas de segurança/autenticação), evidenciando como `PRESBITERIOS`, `IGREJAS_LOCAIS` e `CELULAS` governam o isolamento e o compartilhamento de dados.

```mermaid
erDiagram
    %% ==========================================
    %% CORE, TENANTS, RBAC & AUTH HARDENING
    %% ==========================================
    PRESBITERIOS ||--o{ IGREJAS_LOCAIS : "congrega unidades"
    PRESBITERIOS ||--o{ USUARIO_PAPEIS : "escopo PRESBITERIO"
    IGREJAS_LOCAIS ||--o{ CELULAS : "possui"
    IGREJAS_LOCAIS ||--o{ PESSOAS : "vincula cadastro atual"
    IGREJAS_LOCAIS ||--o{ USUARIO_PAPEIS : "escopo IGREJA"
    IGREJAS_LOCAIS ||--o{ IGREJA_DESIGNACOES : "designa locais"
    PESSOAS ||--o{ IGREJA_DESIGNACOES : "recebe FINANCEIRO/ESTUDOS"
    CELULAS ||--o{ USUARIO_PAPEIS : "escopo CELULA"

    PESSOAS ||--o| USUARIOS : "autentica (1:1)"
    USUARIOS ||--o{ USUARIO_PAPEIS : "possui permissoes"
    PAPEIS ||--o{ USUARIO_PAPEIS : "define"
    USUARIOS ||--o{ USUARIO_TOKENS_ACESSO : "reset/primeiro acesso"
    USUARIOS |o--o{ WEBAUTHN_DESAFIOS : "desafios passkey"
    USUARIOS ||--o{ AUDIT_LOGS : "executa"
    PRESBITERIOS |o--o{ AUDIT_LOGS : "contextualiza global"
    IGREJAS_LOCAIS |o--o{ AUDIT_LOGS : "contextualiza local"
    USUARIOS ||--o{ PUSH_SUBSCRIPTIONS : "inscreve dispositivos"
    IGREJAS_LOCAIS |o--o{ PUSH_SUBSCRIPTIONS : "escopo push"
    USUARIOS ||--o{ NOTIFICACOES : "recebe"
    IGREJAS_LOCAIS |o--o{ NOTIFICACOES : "contextualiza"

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
    CELULA_REUNIOES ||--o{ CELULA_REUNIAO_VISITANTES : "recebe"
    PESSOAS |o--o{ CELULA_REUNIAO_VISITANTES : "vincula opcional"

    %% ==========================================
    %% MODULO ENSINO
    %% ==========================================
    PRESBITERIOS |o--o{ ENSINO_ESTUDO_CATEGORIAS : "escopo global"
    IGREJAS_LOCAIS |o--o{ ENSINO_ESTUDO_CATEGORIAS : "escopo local"
    ENSINO_ESTUDO_CATEGORIAS |o--o{ ENSINO_ESTUDOS : "classifica"
    PRESBITERIOS |o--o{ ENSINO_ESTUDOS : "publica global"
    IGREJAS_LOCAIS |o--o{ ENSINO_ESTUDOS : "publica local"
    ENSINO_ESTUDOS ||--o{ ENSINO_ESTUDO_GRUPOS : "destina grupos"
    CELULAS ||--o{ ENSINO_ESTUDO_GRUPOS : "recebe estudo"
    ENSINO_ESTUDOS ||--o{ ENSINO_ESTUDO_LEITURAS : "rastreia leitura"
    USUARIOS ||--o{ ENSINO_ESTUDO_LEITURAS : "marca lido"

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
    AGENDA_ATIVIDADES ||--o{ AGENDA_ATIVIDADE_EXCECOES : "registra excecoes"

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
-- Lighthouse Sistema de Gestão Ministerial
-- PostgreSQL 16+ | Multi-Tenant Hierárquico + RBAC (4 Papéis + Designações)
-- Consolidado até Migration 025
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
    nome_ministerio VARCHAR(150) NOT NULL DEFAULT 'Lighthouse Sistema de Gestão Ministerial',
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
    cor_primaria VARCHAR(7) DEFAULT '#1E3A8A' CHECK (cor_primaria IS NULL OR cor_primaria ~ '^#[0-9A-Fa-f]{6}$'),
    cidade VARCHAR(100),
    bairro VARCHAR(100),
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE celulas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo BIGSERIAL NOT NULL UNIQUE, -- Identificador curto opaco global à instância (DB-21)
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
    cidade VARCHAR(120), -- Sem default geográfico hardcoded (Migration 025)
    estado VARCHAR(80),  -- Sem default geográfico hardcoded (Migration 025)
    pais VARCHAR(80),    -- Sem default geográfico hardcoded (Migration 025)
    latitude DECIMAL(9,6),
    longitude DECIMAL(9,6),
    anotacoes TEXT,
    ultima_reuniao_em TIMESTAMPTZ,
    status status_celula_enum NOT NULL DEFAULT 'ATIVO',
    ativo BOOLEAN NOT NULL DEFAULT TRUE, -- Coluna legada redundante (substituída por status + deleted_at)
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

CREATE TABLE pessoas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo BIGSERIAL NOT NULL UNIQUE, -- Identificador curto opaco global à instância (DB-21)
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE RESTRICT, -- NULL permitido apenas para ADMIN_GLOBAL (Migration 008)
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
    conjuge_pessoa_id UUID REFERENCES pessoas(id) ON DELETE SET NULL, -- Sincronizado com pessoa_vinculos_familiares (SPOUSE)
    data_conversao DATE,
    batizado BOOLEAN,
    data_batismo DATE,
    local_batismo VARCHAR(180),
    endereco_logradouro VARCHAR(255),
    endereco_numero VARCHAR(20),
    endereco_bairro VARCHAR(100),
    endereco_cep VARCHAR(20),
    endereco_cidade VARCHAR(100), -- Sem default geográfico hardcoded (Migration 025)
    endereco_estado VARCHAR(80),  -- Sem default geográfico hardcoded (Migration 025)
    endereco_pais VARCHAR(80),    -- Sem default geográfico hardcoded (Migration 025)
    anotacoes_publicas TEXT,
    anotacoes_privadas TEXT,
    sem_celula BOOLEAN NOT NULL DEFAULT FALSE, -- Sincronizado com celula_membros (Migration 007 / PR-14)
    lgpd_consent BOOLEAN NOT NULL DEFAULT FALSE,
    status status_pessoa_enum NOT NULL DEFAULT 'ATIVO',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ
);

-- Máquina de estados Primeiro Acesso / Troca de Senha:
-- Provisionamento: precisa_trocar_senha = TRUE, primeiro_acesso_concluido = FALSE
-- Conclusão (/primeiro-acesso ou changePassword): precisa_trocar_senha = FALSE, primeiro_acesso_concluido = TRUE
-- Reset posterior (/forgot-password): precisa_trocar_senha = TRUE, primeiro_acesso_concluido = TRUE
CREATE TABLE usuarios (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pessoa_id UUID NOT NULL UNIQUE REFERENCES pessoas(id) ON DELETE RESTRICT,
    email_login VARCHAR(255) NOT NULL UNIQUE, -- VARCHAR(255) + UNIQUE LOWER(TRIM(email_login)) (Migration 024)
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
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_usuarios_biometria_coerente CHECK (
        biometria_habilitada = FALSE OR credencial_biometria_id IS NOT NULL
    )
);

CREATE UNIQUE INDEX uq_usuarios_email_login_norm
    ON usuarios (LOWER(TRIM(email_login)));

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

-- Nota RBAC (Migration 018):
-- Papéis vigentes (4): ADMIN_GLOBAL, ADMIN_LOCAL, LIDER_CELULA, MEMBRO (extintos: DIRETORIA_PRESBITERIO, PROFESSOR_ENSINO, TESOUREIRO_LOCAL).
-- Designações locais (FINANCEIRO, ESTUDOS) gerenciadas via tabela igreja_designacoes.
CREATE TABLE papeis (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo VARCHAR(50) NOT NULL UNIQUE,
    nome VARCHAR(100) NOT NULL,
    nivel_escopo escopo_nivel_enum NOT NULL,
    permissoes JSONB NOT NULL DEFAULT '{}'::jsonb, -- Coluna legada reservada (não lida pelo RBAC)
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

CREATE UNIQUE INDEX uq_usuario_papeis_ativo_escopo
    ON usuario_papeis (
        usuario_id,
        papel_id,
        COALESCE(presbiterio_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(igreja_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(celula_id, '00000000-0000-0000-0000-000000000000'::uuid)
    )
    WHERE ativo = TRUE;

-- Designações locais por igreja (Migration 018)
CREATE TABLE igreja_designacoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    igreja_id UUID NOT NULL REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    pessoa_id UUID NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
    tipo_designacao VARCHAR(30) NOT NULL CHECK (tipo_designacao IN ('FINANCEIRO', 'ESTUDOS')),
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    atribuido_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    atribuido_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revogado_em TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_igreja_designacoes_ativo
    ON igreja_designacoes (igreja_id, pessoa_id, tipo_designacao)
    WHERE ativo = TRUE;
CREATE INDEX idx_igreja_designacoes_igreja_ativo ON igreja_designacoes (igreja_id, ativo);
CREATE INDEX idx_igreja_designacoes_pessoa_ativo ON igreja_designacoes (pessoa_id, ativo);

-- Segurança de Autenticação: Rate Limit persistido, Tokens de uso único e Desafios WebAuthn (Migration 023)
CREATE TABLE auth_rate_limits (
    escopo VARCHAR(64) NOT NULL,
    chave VARCHAR(255) NOT NULL,
    contagem INTEGER NOT NULL DEFAULT 1,
    expira_em TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (escopo, chave)
);
CREATE INDEX idx_auth_rate_limits_expira_em ON auth_rate_limits (expira_em);

CREATE TABLE usuario_tokens_acesso (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    tipo VARCHAR(30) NOT NULL CHECK (tipo IN ('RESET_SENHA', 'PRIMEIRO_ACESSO')),
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expira_em TIMESTAMPTZ NOT NULL,
    consumido_em TIMESTAMPTZ,
    ip_solicitacao VARCHAR(45),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_usuario_tokens_acesso_usuario_ativo
    ON usuario_tokens_acesso (usuario_id, tipo, expira_em)
    WHERE consumido_em IS NULL;

CREATE TABLE webauthn_desafios (
    id UUID PRIMARY KEY,
    desafio VARCHAR(128) NOT NULL,
    usuario_id UUID REFERENCES usuarios(id) ON DELETE CASCADE,
    email VARCHAR(255),
    finalidade VARCHAR(20) NOT NULL CHECK (finalidade IN ('autenticacao', 'registro')),
    invalido BOOLEAN NOT NULL DEFAULT FALSE,
    expira_em TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_webauthn_desafios_expira_em ON webauthn_desafios (expira_em);

-- Controle de migrations aplicadas (gerenciado por migrate.ts)
CREATE TABLE schema_migrations (
    filename VARCHAR(255) PRIMARY KEY,
    executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Trilha imutável de auditoria (LGPD: mascaramento de PII, retenção operacional 730 dias, bloqueio de UPDATE/DELETE/TRUNCATE - Migration 025)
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
    relatorio_notificado_em TIMESTAMPTZ,
    ultimo_lembrete_pendente_em TIMESTAMPTZ,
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

CREATE TABLE ensino_estudo_leituras (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    estudo_id UUID NOT NULL REFERENCES ensino_estudos(id) ON DELETE CASCADE,
    usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    lido_em TIMESTAMPTZ,
    ultimo_lembrete_em TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (estudo_id, usuario_id)
);
CREATE INDEX idx_estudo_leituras_usuario ON ensino_estudo_leituras(usuario_id, lido_em);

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
    import_hash VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_fin_transacao_par_distinto CHECK (
        transacao_par_id IS NULL OR transacao_par_id <> id
    ),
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
    cor_hex VARCHAR(7) CHECK (cor_hex IS NULL OR cor_hex ~ '^#[0-9A-Fa-f]{6}$'),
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
CREATE UNIQUE INDEX uq_presbiterios_sigla_norm ON presbiterios(LOWER(TRIM(sigla)));
CREATE INDEX idx_igrejas_presbiterio ON igrejas_locais(presbiterio_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_celulas_igreja ON celulas(igreja_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_celulas_ultima_reuniao ON celulas(igreja_id, ultima_reuniao_em) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoas_igreja ON pessoas(igreja_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoas_status ON pessoas(igreja_id, status) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoas_cpf ON pessoas(cpf) WHERE cpf IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_pessoa_cat_presb_nome ON pessoa_categorias(presbiterio_id, LOWER(TRIM(nome))) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_pessoa_cat_local_nome ON pessoa_categorias(igreja_id, LOWER(TRIM(nome))) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_pessoa_cargo_presb_nome ON pessoa_cargos(presbiterio_id, LOWER(TRIM(nome))) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_pessoa_cargo_local_nome ON pessoa_cargos(igreja_id, LOWER(TRIM(nome))) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_pessoa_campo_adic_presb_rotulo ON pessoa_campos_adicionais(presbiterio_id, LOWER(TRIM(rotulo))) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_pessoa_campo_adic_local_rotulo ON pessoa_campos_adicionais(igreja_id, LOWER(TRIM(rotulo))) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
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
CREATE UNIQUE INDEX uq_celula_reunioes_estudo_data ON celula_reunioes(celula_id, data_reuniao, estudo_id) WHERE estudo_id IS NOT NULL;
CREATE INDEX idx_celula_reuniao_visitantes_reuniao ON celula_reuniao_visitantes(reuniao_id);
CREATE UNIQUE INDEX uq_celula_cat_sistema_nome ON celula_categorias(LOWER(TRIM(nome))) WHERE is_sistema = TRUE AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_celula_cat_presb_nome ON celula_categorias(presbiterio_id, LOWER(TRIM(nome))) WHERE is_sistema = FALSE AND presbiterio_id IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_celula_cat_local_nome ON celula_categorias(igreja_id, LOWER(TRIM(nome))) WHERE is_sistema = FALSE AND igreja_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX idx_celula_cat_vinculos_categoria ON celula_categoria_vinculos(categoria_id);

-- Ensino
CREATE UNIQUE INDEX uq_ensino_estudo_cat_local_nome ON ensino_estudo_categorias(igreja_id, LOWER(TRIM(nome))) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_ensino_estudo_cat_presb_nome ON ensino_estudo_categorias(presbiterio_id, LOWER(TRIM(nome))) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_ensino_escola_presb_nome ON ensino_escolas(presbiterio_id, LOWER(TRIM(nome))) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_ensino_escola_local_nome ON ensino_escolas(igreja_id, LOWER(TRIM(nome))) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE INDEX idx_ensino_estudos_escopo ON ensino_estudos(escopo, igreja_id, presbiterio_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_ensino_escolas_escopo ON ensino_escolas(escopo, igreja_id, presbiterio_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_ensino_turmas_escola ON ensino_turmas(escola_id, status) WHERE deleted_at IS NULL;
CREATE INDEX idx_ensino_matriculas_igreja ON ensino_turma_matriculas(igreja_id, turma_id);
CREATE INDEX idx_ensino_acomp_igreja ON ensino_acompanhamentos(igreja_id, status) WHERE deleted_at IS NULL;

-- Financeiro
CREATE UNIQUE INDEX uq_fin_conta_presb_nome ON financeiro_contas(presbiterio_id, LOWER(TRIM(nome))) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_conta_local_nome ON financeiro_contas(igreja_id, LOWER(TRIM(nome))) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_cat_local_nome ON financeiro_categorias(igreja_id, tipo, LOWER(TRIM(nome))) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_cat_presb_nome ON financeiro_categorias(presbiterio_id, tipo, LOWER(TRIM(nome))) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_cc_local_nome ON financeiro_centros_custos(igreja_id, LOWER(TRIM(nome))) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_cc_presb_nome ON financeiro_centros_custos(presbiterio_id, LOWER(TRIM(nome))) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_contato_cat_presb_nome ON financeiro_contato_categorias(presbiterio_id, LOWER(TRIM(nome))) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_contato_cat_local_nome ON financeiro_contato_categorias(igreja_id, LOWER(TRIM(nome))) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_transacoes_import_hash_ativo ON financeiro_transacoes(import_hash) WHERE import_hash IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_fin_orcamento_linhas_chave ON financeiro_orcamento_linhas(orcamento_id, COALESCE(categoria_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(centro_custo_id, '00000000-0000-0000-0000-000000000000'::uuid), mes);
CREATE INDEX idx_fin_contas_escopo ON financeiro_contas(escopo, igreja_id, presbiterio_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_fin_transacoes_tenant_datas ON financeiro_transacoes(escopo, igreja_id, status, data_vencimento) WHERE deleted_at IS NULL;
CREATE INDEX idx_fin_transacoes_competencia ON financeiro_transacoes(igreja_id, data_competencia) WHERE deleted_at IS NULL;
CREATE INDEX idx_fin_transacoes_pessoa ON financeiro_transacoes(pessoa_id) WHERE deleted_at IS NULL;

-- Agenda & Eventos
CREATE UNIQUE INDEX uq_agenda_cat_local_nome ON agenda_categorias(igreja_id, LOWER(TRIM(nome))) WHERE escopo = 'LOCAL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_agenda_cat_presb_nome ON agenda_categorias(presbiterio_id, LOWER(TRIM(nome))) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL;
CREATE INDEX idx_agenda_ativ_periodo ON agenda_atividades(escopo, igreja_id, inicio_em, fim_em) WHERE deleted_at IS NULL;
CREATE INDEX idx_agenda_eventos_escopo ON agenda_eventos(escopo, igreja_id, status, inicio_em) WHERE deleted_at IS NULL;
CREATE INDEX idx_agenda_inscricoes_evento ON agenda_evento_inscricoes(evento_id, igreja_id, status_inscricao);
CREATE UNIQUE INDEX uq_inscricao_evento_pessoa_ativa ON agenda_evento_inscricoes(evento_id, pessoa_id) WHERE pessoa_id IS NOT NULL AND status_inscricao <> 'CANCELADA';

-- Pessoas (índices adicionais - Migration 004)
CREATE INDEX idx_pessoas_aniversario ON pessoas(EXTRACT(MONTH FROM data_nascimento), EXTRACT(DAY FROM data_nascimento)) WHERE deleted_at IS NULL AND status = 'ATIVO' AND data_nascimento IS NOT NULL;
CREATE INDEX idx_pessoas_busca_nome ON pessoas USING gin(to_tsvector('portuguese', nome_completo)) WHERE deleted_at IS NULL;
CREATE INDEX idx_pessoa_transf_pessoa ON pessoa_transferencias(pessoa_id, data_transferencia DESC);

-- ----------------------------------------------------------------------------
-- 9. MÓDULO NOTIFICAÇÕES (IN-APP + WEB PUSH VAPID - Migrations 003 e 020)
-- ----------------------------------------------------------------------------
CREATE TYPE tipo_notificacao_enum AS ENUM (
    'NOVO_ESTUDO',
    'ANIVERSARIANTE_DIA',
    'RELATORIO_CELULA',
    'NOVO_EVENTO_GLOBAL',
    'SISTEMA',
    'RELATORIO_PENDENTE',
    'LEMBRETE_EVENTO',
    'ALERTA_EVASAO',
    'GRUPO_SEM_REUNIAO'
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

-- ----------------------------------------------------------------------------
-- 10. GOVERNANÇA E IMUTABILIDADE DE audit_logs (Migration 025)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_prevent_audit_logs_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND pg_trigger_depth() > 1
     AND NEW.id IS NOT DISTINCT FROM OLD.id
     AND NEW.entidade IS NOT DISTINCT FROM OLD.entidade
     AND NEW.entidade_id IS NOT DISTINCT FROM OLD.entidade_id
     AND NEW.acao IS NOT DISTINCT FROM OLD.acao
     AND NEW.dados_anteriores IS NOT DISTINCT FROM OLD.dados_anteriores
     AND NEW.dados_novos IS NOT DISTINCT FROM OLD.dados_novos
     AND NEW.ip_address IS NOT DISTINCT FROM OLD.ip_address
     AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
     AND (
       NEW.usuario_id IS NOT DISTINCT FROM OLD.usuario_id
       OR (OLD.usuario_id IS NOT NULL AND NEW.usuario_id IS NULL AND NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.id = OLD.usuario_id))
     )
     AND (
       NEW.presbiterio_id IS NOT DISTINCT FROM OLD.presbiterio_id
       OR (OLD.presbiterio_id IS NOT NULL AND NEW.presbiterio_id IS NULL AND NOT EXISTS (SELECT 1 FROM presbiterios pr WHERE pr.id = OLD.presbiterio_id))
     )
     AND (
       NEW.igreja_id IS NOT DISTINCT FROM OLD.igreja_id
       OR (OLD.igreja_id IS NOT NULL AND NEW.igreja_id IS NULL AND NOT EXISTS (SELECT 1 FROM igrejas_locais il WHERE il.id = OLD.igreja_id))
     )
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'audit_logs é imutável: operação % não permitida.', TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW EXECUTE FUNCTION fn_prevent_audit_logs_mutation();

CREATE TRIGGER trg_audit_logs_immutable_truncate
    BEFORE TRUNCATE ON audit_logs
    FOR EACH STATEMENT EXECUTE FUNCTION fn_prevent_audit_logs_mutation();
```

### 4.1. Histórico de Migrations (`001`–`025`)

| Faixa | Resumo das Evoluções Aplicadas |
| --- | --- |
| `001`–`017` | Schema global base, `offline_local_id`, notificações Web Push, `PENDENTE_REVISAO`, exceções de agenda, `sem_celula`, `igreja_id` nullable para `ADMIN_GLOBAL`, branding presbitério, códigos `BIGSERIAL`, remoção de CPF único, `celula_reuniao_visitantes`, avaliações de reunião e estudos com grupos/datas planejadas. |
| `018` | Consolidação RBAC para 4 papéis (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`, `MEMBRO`), criação de `igreja_designacoes` (`FINANCEIRO`, `ESTUDOS`) e atualização da marca para **Lighthouse Sistema de Gestão Ministerial**. |
| `019` | Suporte a WebAuthn / Passkeys (`biometria_habilitada`, `credencial_biometria_id`, `biometria_sign_count`) e `versao_token` para revogação de sessões. |
| `020` | Novos tipos de notificação (`RELATORIO_PENDENTE`, `LEMBRETE_EVENTO`, `ALERTA_EVASAO`, `GRUPO_SEM_REUNIAO`), `ensino_estudo_leituras` e colunas de controle em `celula_reunioes`. |
| `021`–`022` | Padronização idempotente de e-mail master e ciclo de vida `primeiro_acesso_concluido*`. |
| `023` | Store compartilhado `auth_rate_limits`, tokens de uso único `usuario_tokens_acesso` e `webauthn_desafios`. |
| `024` | `usuarios.email_login VARCHAR(255)` + `uq_usuarios_email_login_norm`, `uq_usuario_papeis_ativo_escopo`, `import_hash` em `financeiro_transacoes`, `uq_fin_orcamento_linhas_chave`, `chk_fin_transacao_par_distinto` e `uq_celula_reunioes_estudo_data`. |
| `025` | Imutabilidade de `audit_logs` (`fn_prevent_audit_logs_mutation`), índices únicos `LOWER(TRIM(...))` em todas as taxonomias/cadastros, `CHECK` de biometria e cores hex, remoção de defaults geográficos hardcoded e cura de `sem_celula`/`qtd_visitantes`/`SPOUSE`. |

---

## 5. Isolamento por Igreja Local e Consolidação para o `ADMIN_GLOBAL`

O isolamento entre as **igrejas locais** (cadastradas dinamicamente em `igrejas_locais`) e a visão consolidada do **Pastor do Presbitério (`ADMIN_GLOBAL`)** são garantidos em conjunto pelo esquema relacional e pelo middleware `TenantGuard` no backend. O sistema adota **4 papéis técnicos** (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`, `MEMBRO`) combinados com **designações locais** por igreja em `igreja_designacoes` (`FINANCEIRO` e `ESTUDOS`). Para usuários locais (`ADMIN_LOCAL`, `LIDER_CELULA`, `MEMBRO` e eventuais designados `FINANCEIRO`/`ESTUDOS`), o backend ignora identificadores enviados pelo frontend e injeta `req.tenantIgrejaId` (e `req.allowedCelulaIds` para líderes de grupo, além de `req.activeDesignacoes`) a partir do vínculo ativo em `usuario_papeis` e `igreja_designacoes`. Para o `ADMIN_GLOBAL`, o cabeçalho `X-Context-Modo = PRESBITERIO` libera consultas agregadas sem filtro restritivo de `igreja_id`, enquanto `X-Context-Igreja-Id` permite operar em suporte ou gestão direta dentro de qualquer unidade — **com exceção do módulo Financeiro**, que é estritamente restrito a `ADMIN_LOCAL` e designados locais `FINANCEIRO` (`403 Forbidden` para `ADMIN_GLOBAL`).

| **Módulo** | **Tabelas Principais** | **Isolamento Estrito entre Igrejas (`LOCAL`)** | **Visibilidade Híbrida (`PRESBITERIO + LOCAL`)** | **Consolidação e Governança para `ADMIN_GLOBAL`** |
| --- | --- | --- | --- | --- |
| **Core & RBAC** | `presbiterios`, `igrejas_locais`, `usuarios`, `papeis`, `usuario_papeis`, `igreja_designacoes`, `audit_logs`, `auth_rate_limits`, `usuario_tokens_acesso`, `webauthn_desafios` | Usuários locais visualizam apenas a própria `igreja_id` e seus vínculos ativos em `usuario_papeis`/`igreja_designacoes`; logs imutáveis em `audit_logs` são filtrados por `igreja_id` e têm PII mascarada. | Não aplicável a dados operacionais; apenas `papeis` é catálogo global compartilhado. | Enxerga todas as unidades dinâmicas de `igrejas_locais`, gerencia criação de *tenants*, atribui papéis (designações `FINANCEIRO`/`ESTUDOS` são exclusivas de `ADMIN_LOCAL`) e audita ações globais (`presbiterio_id`) e locais. |
| **Pessoas** | `pessoas`, `pessoa_transferencias`, `pessoa_categorias`, `pessoa_cargos`, `pessoa_campos_adicionais`, `pessoa_vinculos_familiares` | Consultas em `pessoas` aplicam `WHERE igreja_id = :tenantIgrejaId`. `cpf` é opcional e **não** possui constraint `UNIQUE` obrigatória; `id UUID PRIMARY KEY` + `codigo BIGSERIAL` garantem identificação única. | `pessoa_categorias`, `pessoa_cargos` e `pessoa_campos_adicionais` aceitam `escopo = 'PRESBITERIO'` ou `'LOCAL'`. | Visualiza o rol consolidado do presbitério e gerencia pessoas (`igreja_id` opcional para `ADMIN_GLOBAL`), transferência entre igrejas, arquivamento (`deleted_at`) ou exclusão definitiva (`HARD_DELETE` somente sem histórico operacional). |
| **Grupos / Células** | `celulas`, `celula_membros`, `celula_categorias`, `celula_reunioes`, `celula_reuniao_presencas`, `celula_reuniao_visitantes` | `celulas` pertence estritamente a uma `igreja_id`. `LIDER_CELULA` tem acesso restringido adicionalmente por `celula_id IN (:allowedCelulaIds)`. | `celula_categorias` possui categorias nativas globais (`igreja_id IS NULL AND is_sistema = TRUE`) e categorias customizadas por igreja ou presbitério. | Consolida total de grupos ativos/inativos (regra de 30 dias via `ultima_reuniao_em`), taxa de frequência e visitantes das igrejas no dashboard do Presbitério. |
| **Ensino** | `ensino_estudos`, `ensino_estudo_categorias`, `ensino_estudo_grupos`, `ensino_estudo_leituras`, `ensino_escolas`, `ensino_turmas`, `ensino_turma_matriculas`, `ensino_acompanhamentos` | Turmas, escolas, estudos e acompanhamentos locais ficam isolados por `igreja_id` (`escopo = 'LOCAL'`). `ADMIN_LOCAL` e designados `ESTUDOS` gerenciam estudos locais; `ensino_acompanhamentos` suporta sub-escopo por `celula_id`. | Usuários locais leem recursos com `(escopo = 'PRESBITERIO') OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)`, podendo matricular jovens locais em turmas do Presbitério. | Cria trilhas, estudos e escolas globais (`escopo = 'PRESBITERIO'`) e consolida matrículas (`ensino_turma_matriculas.igreja_id`) e certificados das igrejas. |
| **Financeiro** | `financeiro_contas`, `financeiro_categorias`, `financeiro_centros_custos`, `financeiro_contatos`, `financeiro_transacoes`, `financeiro_orcamentos`, `financeiro_orcamento_linhas` | Cada igreja opera seu próprio caixa, plano de contas, contatos e orçamentos (`escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId`), acessível exclusivamente a `ADMIN_LOCAL` e designados locais `FINANCEIRO` (exceto `GET /transacoes/meus-comprovantes`, aberto aos 4 papéis para os próprios lançamentos). | Operacionalmente segregado: uma igreja local nunca acessa o caixa de outra igreja. | **Bloqueado (`403 Forbidden`)** conforme regra vigente: `ADMIN_GLOBAL` não acessa endpoints nem menus financeiros. |
| **Agenda & Eventos** | `agenda_categorias`, `agenda_atividades`, `agenda_atividade_excecoes`, `agenda_eventos`, `agenda_evento_inscricoes`, `agenda_murais` | Atividades, eventos, inscrições e murais locais são isolados por `igreja_id`. Atividades podem vincular-se a uma `celula_id` específica. | Calendário, eventos e mural aplicam `(escopo = 'PRESBITERIO') OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)` para exibição aos jovens e líderes locais. | Publica eventos e avisos globais (`escopo = 'PRESBITERIO'`) e consolida inscrições (`agenda_evento_inscricoes.igreja_id`) e check-ins por igreja participante. |
