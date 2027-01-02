# SDD-00: Arquitetura Core, Multi-Tenancy, Autenticação e RBAC

- **Projeto:** Lighthouse Sistema de Gestão Ministerial *(especificação fundacional originalmente redigida como `Sistema Jovens PSP`)*
- **Módulo:** `00 - Core, Multi-Tenancy, Auth & RBAC`
- **Stack Alvo:** Node.js + TypeScript + PostgreSQL + React
- **Dependências Obrigatórias:** `sdd-core-arquitetura.md`, `SDD.md` e `00-DB-SCHEMA-GLOBAL.md`
- **Status:** Aprovado para Implementação
- **Versão:** 1.0.0

> [!NOTE] Alinhamento Vigente na `main` (Migrations `001`–`025` / Pós-`PR-15`)
> Este SDD preserva a especificação fundacional do projeto. Na `main` consolidada (até a Migration `025` em `docs/00-DB-SCHEMA-GLOBAL.md`, **52 tabelas**), prevalecem: marca oficial **Lighthouse Sistema de Gestão Ministerial**, RBAC de **4 papéis** (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`, `MEMBRO`) + **2 designações locais** (`FINANCEIRO`, `ESTUDOS` em `igreja_designacoes`, mantendo `ADMIN_GLOBAL` bloqueado no módulo Financeiro), igrejas locais dinâmicas (sem teto fixo de "13 igrejas"), `cpf` opcional não-único, `usuarios.email_login VARCHAR(255)` com `UNIQUE LOWER(TRIM(email_login))`, WebAuthn/Passkeys com `versao_token`, tokens de uso único em `usuario_tokens_acesso`, rate-limit persistido em `auth_rate_limits` e trilha imutável em `audit_logs` com mascaramento LGPD.

---

## 1. Visão Geral e Premissas Arquiteturais

O sistema opera sob uma arquitetura **Multi-Tenant Hierárquica com RBAC (Role-Based Access Control) Baseado em Escopo**, projetada para atender simultaneamente ao **Presbitério (nível global)**, às **13 Igrejas Locais / Grupos de Jovens (tenants operacionais)** e às **Células de Jovens (sub-escopos)**. O objetivo central é garantir isolamento estrito de dados entre as 13 congregações locais enquanto o **Pastor do Presbitério (`ADMIN_GLOBAL`)** mantém governança consolidada e capacidade de publicar recursos compartilhados.

### 1.1. Cinco Pilares Inegociáveis do Sistema

1. **Identidade Única Global (`pessoas` + `usuarios`):** Cada jovem possui apenas **um cadastro de pessoa** (`pessoas`, com `cpf` único em todo o presbitério) e **uma conta de acesso** (`usuarios`, relação `1:1` via `pessoa_id UNIQUE` e `email_login UNIQUE`). Em transferências entre as 13 igrejas, nunca se duplica cadastro: atualiza-se `pessoas.igreja_id` e registra-se o histórico em `pessoa_transferencias`, preservando certificados de ensino e participação anterior.
2. **Isolamento Estrito por Tenant (`igreja_id`):** Todos os dados operacionais locais (Membros, Células, Caixa Financeiro Local, Agenda Local e Turmas Locais) pertencem obrigatoriamente a uma `igreja_id`. Nenhuma consulta ou mutação local pode vazar registros de outra igreja.
3. **Separação entre Autenticação e Autorização:** Papéis não ficam fixos na tabela `usuarios`. Eles são atribuídos via `usuario_papeis` ligados a um **escopo** (`PRESBITERIO`, `IGREJA` ou `CELULA`), permitindo que a mesma pessoa acumule funções sem duplicar conta (ex.: ser `MEMBRO` na sua igreja, `LIDER_CELULA` em uma célula e `TESOUREIRO_LOCAL` ou `PROFESSOR_ENSINO`).
4. **Recursos Híbridos (`escopo = 'PRESBITERIO' | 'LOCAL'`):** Os módulos compartilhados (**Agenda**, **Ensino** e **Financeiro**, além de taxonomias configuráveis) utilizam a coluna `escopo` para distinguir recursos globais do Presbitério de recursos pertencentes a uma igreja específica.
5. **Auditoria Imutável e Soft Delete:** Nenhuma entidade crítica (`igrejas_locais`, `celulas`, `pessoas`, lançamentos financeiros, eventos, estudos/turmas) sofre `DELETE` físico. Utiliza-se `deleted_at TIMESTAMPTZ` e registro obrigatório em `audit_logs`.

### 1.2. Matriz de Papéis Padrão (`papeis`) e Permissões por Módulo

Estes 7 registros devem ser inseridos via *seed* inicial na tabela `papeis`:

| **Código (`codigo`)** | **Nome de Exibição** | **Nível de Escopo (`nivel_escopo`)** | **Descrição Operacional** |
| --- | --- | --- | --- |
| `ADMIN_GLOBAL` | Pastor / Admin do Presbitério | `PRESBITERIO` | Acesso irrestrito às 13 igrejas, métricas consolidadas, caixa do presbitério, eventos/cursos globais e transferências inter-igrejas. |
| `DIRETORIA_PRESBITERIO` | Diretoria do Presbitério | `PRESBITERIO` | Apoio administrativo global (secretaria, agenda e relatórios do presbitério) sem alterar configurações críticas de tenant. |
| `ADMIN_LOCAL` | Líder Geral da Juventude Local | `IGREJA` | Controle total (CRUD) sobre Pessoas, Células, Ensino Local, Financeiro Local e Agenda Local da sua `igreja_id`, além de inscrever jovens em recursos globais. |
| `TESOUREIRO_LOCAL` | Tesoureiro da Juventude Local | `IGREJA` | Acesso total ao módulo Financeiro da sua `igreja_id` e leitura básica de Pessoas/Agenda (para vincular contribuições e inscrições). |
| `LIDER_CELULA` | Líder / Co-Líder de Célula | `CELULA` | Gerencia membros, visitantes e frequência estritamente das `celula_id` vinculadas; lê progresso de ensino da célula e agenda local/global. |
| `PROFESSOR_ENSINO` | Professor / Instrutor | `IGREJA` | Gerencia aulas, chamadas e avaliações apenas das turmas de Ensino onde atua como instrutor. |
| `MEMBRO` | Jovem / Membro | `PROPRIO` | Edita seus próprios dados de contato, visualiza sua célula, agenda local/global, faz check-in em eventos, acessa aulas/certificados e lê seus comprovantes. |

---

## 2. Modelagem de Dados Core (PostgreSQL)

As tabelas do núcleo seguem estritamente o **`00-DB-SCHEMA-GLOBAL.md`**. Todas utilizam `UUID` gerado por `gen_random_uuid()` e timestamps `TIMESTAMPTZ`.

### 2.1. Enums e Tabelas Core / RBAC

```sql
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TYPE escopo_nivel_enum AS ENUM ('PRESBITERIO', 'IGREJA', 'CELULA', 'PROPRIO');
CREATE TYPE escopo_recurso_enum AS ENUM ('PRESBITERIO', 'LOCAL');

-- 1. Presbitérios (Nível Raiz)
CREATE TABLE presbiterios (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nome VARCHAR(150) NOT NULL,
    sigla VARCHAR(20) NOT NULL,
    cidade_sede VARCHAR(100),
    uf CHAR(2),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Igrejas Locais / Grupos de Jovens (Tenants - 13 Unidades)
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

CREATE INDEX idx_igrejas_presbiterio ON igrejas_locais(presbiterio_id) WHERE deleted_at IS NULL;

-- 3. Usuários (Credenciais de Autenticação 1:1 com pessoas)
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

-- 4. Catálogo de Papéis RBAC
CREATE TABLE papeis (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo VARCHAR(50) NOT NULL UNIQUE,
    nome VARCHAR(100) NOT NULL,
    nivel_escopo escopo_nivel_enum NOT NULL,
    permissoes JSONB NOT NULL DEFAULT '{}'::jsonb,
    descricao TEXT
);

-- 5. Atribuição de Papéis por Escopo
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

CREATE INDEX idx_usuario_papeis_usuario ON usuario_papeis(usuario_id) WHERE ativo = TRUE;
CREATE INDEX idx_usuario_papeis_igreja ON usuario_papeis(igreja_id) WHERE ativo = TRUE;

-- 6. Logs de Auditoria Imutáveis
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

CREATE INDEX idx_audit_igreja_data ON audit_logs(igreja_id, created_at DESC);
```

> **Nota de Dependência:** Na migration global (`001_init_global_schema.sql`), `celulas` e `pessoas` são criadas antes de `usuarios` e `usuario_papeis` para satisfazer todas as chaves estrangeiras sem necessidade de `ALTER TABLE` circular.

---

## 3. Arquitetura de Segurança e Middlewares (Backend)

### 3.1. Fluxo de Autenticação e Contexto

1. **Login (`POST /api/v1/auth/login`):** Valida `email_login` e `senha_hash` (bcrypt/argon2) e retorna:
   - `access_token`: JWT de curta duração (`15m`) contendo `{ sub: usuario_id, pessoa_id, is_global_admin }`.
   - `refresh_token`: Cookie `HttpOnly`, `Secure` (em produção), `SameSite=Lax`, validade de `7d`.
   - `contextos_disponiveis`: lista de vínculos ativos (`igreja_id`, `nome_juventude`, `cor_primaria`, `papel_codigo`, `celula_id`).
2. **Cabeçalhos Obrigatórios nas Requisições Autenticadas:**
   - `Authorization: Bearer <access_token>`
   - `X-Context-Modo: PRESBITERIO | LOCAL`
   - `X-Context-Igreja-Id: <uuid>` (obrigatório quando `X-Context-Modo = LOCAL`)

### 3.2. Regras de Ouro do `TenantGuard` (`tenant-guard.middleware.ts`)

O `TenantGuard` executa obrigatoriamente **após** o `AuthMiddleware` e **antes** de qualquer `RoleGuard` ou Controller:

1. **Carregamento de Vínculos:** Busca em `usuario_papeis` (com `JOIN papeis`) todos os papéis com `ativo = TRUE` para o `usuario_id` do JWT. Caso não haja nenhum vínculo ativo, retorna `403 Forbidden`.
2. **Tratamento para `ADMIN_GLOBAL` (e `DIRETORIA_PRESBITERIO` em leitura):**
   - Se `X-Context-Modo === 'PRESBITERIO'`: injeta `req.contextModo = 'PRESBITERIO'`, `req.presbiterioId = papel.presbiterio_id` e `req.tenantIgrejaId = null`, liberando consultas agregadas das 13 igrejas.
   - Se `X-Context-Modo === 'LOCAL'` e `X-Context-Igreja-Id` for informado: valida se a igreja existe em `igrejas_locais` (`deleted_at IS NULL`) e injeta `req.tenantIgrejaId = headerIgrejaId` (modo gestão/suporte na unidade selecionada).
3. **Tratamento para Usuários Locais (`ADMIN_LOCAL`, `TESOUREIRO_LOCAL`, `LIDER_CELULA`, `PROFESSOR_ENSINO`, `MEMBRO`):**
   - Se o usuário tentar enviar `X-Context-Modo = 'PRESBITERIO'` sem possuir papel de nível `PRESBITERIO`, retorna `403 Forbidden`.
   - **Ignora** qualquer `igreja_id` enviado no `body`, `params` ou `query` que não pertença aos vínculos ativos do usuário. Se `X-Context-Igreja-Id` pertencer a outra igreja, retorna `403 Forbidden`.
   - Injeta obrigatoriamente `req.tenantIgrejaId` com o ID da igreja validada no banco.
   - Se o papel ativo for `LIDER_CELULA`, injeta `req.allowedCelulaIds = [...]` com todas as `celula_id` vinculadas ao usuário (e também em `celula_membros` onde `funcao IN ('LIDER', 'CO_LIDER')` e `ativo = TRUE`).
4. **Regra de Visibilidade Híbrida (`Agenda`, `Ensino` e Taxonomias):**
   - Leituras locais aplicam obrigatoriamente:
     ```sql
     WHERE (escopo = 'PRESBITERIO')
        OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)
     ```
   - Mutações (`POST`, `PUT`, `PATCH`, `DELETE`) em registros com `escopo = 'PRESBITERIO'` retornam `403 Forbidden` se o usuário não possuir papel `PRESBITERIO`.

### 3.3. `RoleGuard` e `AuditLogInterceptor`

- **`RoleGuard(...codigosPermitidos)`:** Verifica se o papel ativo do usuário no contexto corrente está autorizado para a rota/ação; caso contrário, retorna `403 Forbidden`.
- **`AuditLogInterceptor`:** Toda operação de escrita bem-sucedida (`2xx`) nos módulos Core e operacionais grava automaticamente em `audit_logs` com `usuario_id`, `presbiterio_id`, `igreja_id`, `entidade`, `entidade_id`, `acao`, `dados_anteriores`, `dados_novos` e `ip_address`.

---

## 4. Contratos de API Core (REST + Zod)

### 4.1. Catálogo de Endpoints Core

| **Método** | **Rota** | **Descrição** | **Papéis Permitidos** |
| --- | --- | --- | --- |
| `GET` | `/api/v1/health` | Healthcheck da API e conexão PostgreSQL | Público |
| `GET` | `/api/v1/public/manifest.webmanifest` | Manifesto PWA dinâmico por `?igreja_slug=` (`Cache-Control: no-store`, inclui `has_pending_first_access`) | Público |
| `POST` | `/api/v1/auth/login` | Autentica credenciais e retorna JWT + `contextos_disponiveis` | Público |
| `POST` | `/api/v1/auth/first-access` | Solicita senha inicial amigável (`<GrupoSlug><Light|House><00..99>`, hash `bcrypt`) para contas com `primeiro_acesso_concluido = FALSE` com resposta genérica `200 OK` (anti-enumeração) e rate limit dedicado | Público |
| `POST` | `/api/v1/auth/forgot-password` | Recuperação de senha com senha provisória forte (14 caracteres), rate limit dedicado e resposta genérica `200 OK` | Público |
| `POST` | `/api/v1/auth/change-password` | Troca a senha atual/provisória, limpa `precisa_trocar_senha` e marca `primeiro_acesso_concluido = TRUE` | Autenticado |
| `POST` | `/api/v1/auth/refresh` | Renova `access_token` usando `refresh_token` (cookie HttpOnly) | Público (cookie válido) |
| `POST` | `/api/v1/auth/logout` | Limpa cookie de refresh e registra saída em `audit_logs` | Autenticado |
| `GET` | `/api/v1/auth/me` | Retorna pessoa logada, igreja ativa, células e permissões efetivas | Autenticado |
| `POST` | `/api/v1/auth/switch-context` | Valida troca de igreja/papel ativo e grava `SWITCH_CONTEXT` em `audit_logs` | Autenticado |
| `GET` | `/api/v1/igrejas` | Lista as 13 igrejas (todas para `PRESBITERIO`; vinculadas para locais) | Autenticado |
| `POST` | `/api/v1/igrejas` | Cadastra nova igreja local / juventude (`tenant`) | `ADMIN_GLOBAL` |
| `PATCH` | `/api/v1/igrejas/:id` | Atualiza `nome_juventude`, `logo_url`, `cor_primaria` ou `ativo` | `ADMIN_GLOBAL`, `ADMIN_LOCAL` (própria igreja) |
| `GET` | `/api/v1/igrejas/:igrejaId/papeis` | Lista atribuições de papéis ativos da igreja | `ADMIN_GLOBAL`, `ADMIN_LOCAL` (própria igreja) |
| `POST` | `/api/v1/igrejas/:igrejaId/papeis` | Atribui papel (`ADMIN_LOCAL`, `TESOUREIRO_LOCAL`, `LIDER_CELULA`, etc.) | `ADMIN_GLOBAL`, `ADMIN_LOCAL` (própria igreja) |
| `DELETE` | `/api/v1/igrejas/:igrejaId/papeis/:usuarioPapelId` | Revoga papel (`ativo = FALSE`) com registro em `audit_logs` | `ADMIN_GLOBAL`, `ADMIN_LOCAL` (própria igreja) |
| `GET` | `/api/v1/audit-logs` | Consulta trilha de auditoria filtrada por `igreja_id` ou global | `ADMIN_GLOBAL`, `ADMIN_LOCAL` (própria igreja) |

### 4.2. Schemas de Validação (Zod / TypeScript)

```typescript
// backend/src/modules/auth/auth.schemas.ts
import { z } from 'zod';

export const loginSchema = z.object({
  email_login: z.string().email('E-mail inválido').max(180),
  senha: z.string().min(6, 'Senha deve ter no mínimo 6 caracteres'),
});

export const switchContextSchema = z.object({
  modo: z.enum(['PRESBITERIO', 'LOCAL']),
  igreja_id: z.string().uuid().optional().nullable(),
  papel_codigo: z.string().max(50).optional(),
}).refine(
  (data) => data.modo === 'PRESBITERIO' || Boolean(data.igreja_id),
  { message: 'igreja_id é obrigatório quando modo = LOCAL' }
);

// backend/src/modules/core/core.schemas.ts
export const createIgrejaSchema = z.object({
  nome_igreja: z.string().min(3).max(150),
  nome_juventude: z.string().min(3).max(150),
  slug: z.string().regex(/^[a-z0-9-]+$/, 'Slug deve conter apenas letras minúsculas, números e hífen').max(100),
  logo_url: z.string().url().optional().nullable(),
  cor_primaria: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#1E3A8A'),
  cidade: z.string().max(100).optional(),
  bairro: z.string().max(100).optional(),
});

export const updateIgrejaSchema = createIgrejaSchema.partial().extend({
  ativo: z.boolean().optional(),
});

export const atribuirPapelSchema = z.object({
  usuario_id: z.string().uuid(),
  papel_codigo: z.enum([
    'ADMIN_LOCAL',
    'TESOUREIRO_LOCAL',
    'LIDER_CELULA',
    'PROFESSOR_ENSINO',
    'MEMBRO',
  ]),
  celula_id: z.string().uuid().optional().nullable(),
}).refine(
  (data) => data.papel_codigo !== 'LIDER_CELULA' || Boolean(data.celula_id),
  { message: 'celula_id é obrigatório para o papel LIDER_CELULA' }
);
```

---

## 5. Especificação de Frontend Core (`AuthContext`, `TenantSwitcher`, `AppShell`)

1. **`AuthContext.tsx`:** Armazena `accessToken` em memória (nunca em `localStorage` para mitigar XSS), `usuario`, `contextosDisponiveis` e `contextoAtivo`. No bootstrap da aplicação, chama `POST /auth/refresh` para restaurar a sessão silenciosamente.
2. **`api-client.ts`:** Interceptor injeta automaticamente `Authorization: Bearer <token>`, `X-Context-Modo` e `X-Context-Igreja-Id` em toda chamada HTTP e renova o token automaticamente ao receber `401 Unauthorized`.
3. **`TenantSwitcher.tsx`:**
   - Para `ADMIN_GLOBAL`: exibe **Visão Presbitério** + dropdown com as **13 igrejas locais**. Ao selecionar uma igreja, dispara `POST /auth/switch-context`, atualiza os headers e invalida o cache do React Query (`queryClient.invalidateQueries()`).
   - Para usuários locais: exibe apenas o nome da igreja vinculada (ou seletor de papel/célula caso acumule funções na mesma igreja).
4. **`TenantThemeContext.tsx`:** Aplica `nome_juventude`, `logo_url` e `cor_primaria` na barra superior e atualiza `<meta name="theme-color">` no PWA.
5. **`AppShell.tsx` (`Sidebar` + `BottomNav`):** Renderiza dinamicamente os itens de menu conforme o papel ativo (seguindo `06-UI-UX-FLUXOS.md` e `07-SDD-DASHBOARDS-PWA.md`), garantindo alvos de toque `>= 44px` no mobile.

---

## 6. Checklist de Implementação Atômica (Sprint 0 / Fase 1)

1. **Task 01 — Migration Global (`001_init_global_schema.sql`):** Aplicar todas as 41 tabelas, enums e índices de `00-DB-SCHEMA-GLOBAL.md`, garantindo execução idempotente via `migrate.ts`.
2. **Task 02 — Seed Core (`seed_core.ts`):** Inserir o Presbitério raiz, os 7 papéis padrão em `papeis`, as 13 igrejas locais iniciais em `igrejas_locais` e o usuário `ADMIN_GLOBAL` vinculado em `usuario_papeis`.
3. **Task 03 — Auth Backend (`/api/v1/auth/*`):** Implementar `AuthRepository`, `AuthService` (bcrypt + JWT + refresh cookie HttpOnly) e `AuthController` (`/login`, `/refresh`, `/logout`, `/me`, `/switch-context`).
4. **Task 04 — Middlewares de Segurança (`TenantGuard`, `RoleGuard`, `AuditLog`):** Implementar injeção automática de `req.tenantIgrejaId` e `req.allowedCelulaIds`, bloqueio de mutações locais em recursos `PRESBITERIO` (`403`) e interceptor de `audit_logs`.
5. **Task 05 — Core Admin (`/api/v1/igrejas/*` e `/papeis`):** Implementar CRUD das 13 igrejas, atribuição/revogação de `usuario_papeis`, consulta de `audit_logs` e endpoint `/public/manifest.webmanifest`.
6. **Task 06 — Testes de Segurança Core (Vitest + Supertest):** Validar que `ADMIN_LOCAL` da Igreja A recebe `403` ao forjar `X-Context-Igreja-Id` da Igreja B, que `LIDER_CELULA` recebe apenas suas células e que `ADMIN_GLOBAL` alterna livremente entre `PRESBITERIO` e `LOCAL`.
7. **Task 07 — Frontend Core (`AuthContext`, `TenantSwitcher`, `AppShell`):** Implementar tela de login, `api-client.ts` com refresh automático, `TenantSwitcher`, `TenantThemeContext` e navegação responsiva (`Sidebar` desktop + `BottomNav` mobile `>= 44px`).
