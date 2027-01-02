# 07-PLANO-EXECUCAO-SETUP: Plano de Execução, Monorepo e Setup do Sistema Jovens PSP

> [!NOTE] Alinhamento Vigente na `main` (Migrations `001`–`025` / Pós-`PR-15`)
> Documento histórico de setup inicial (originalmente redigido como `Sistema Jovens PSP`, 7 papéis e 41 tabelas). Na `main` consolidada (**Lighthouse Sistema de Gestão Ministerial**), o banco conta com **52 tabelas** e **25 migrations (`001`–`025`)** descritas em `docs/00-DB-SCHEMA-GLOBAL.md`, além de **4 papéis RBAC** + **2 designações locais** (`docs/Estruturacao_RBAC.md`) e pipeline `deploy-hom.yml` com compilação exclusiva no runner CI para a VM `lighthouse-v1` (`/var/www/jpsp`).

Este documento consolida o plano mestre de implementação do **Sistema Integrado de Gestão da Juventude do Presbitério (Sistema Jovens PSP)** para execução assistida por agente de IA na IDE. Ele integra a arquitetura multi-tenant (`sdd-core-arquitetura.md` e `SDD.md`), o modelo relacional unificado (`00-DB-SCHEMA-GLOBAL.md`), as especificações modulares (`01-SDD-PESSOAS.md` a `05-SDD-AGENDA.md`), os fluxos de interface (`06-UI-UX-FLUXOS.md`) e as três skills operacionais do projeto (`presbiterio-arquitetura-tenant`, `presbiterio-regras-modulos` e `presbiterio-workflow-sdd`).

---

## 1. Stack Tecnológica e Estrutura de Pastas (Monorepo)

A aplicação adota uma arquitetura **Monorepo** com workspaces separados para API (`backend/`) e cliente web (`frontend/`), compartilhando contratos e padronização de tipagem em TypeScript, banco de dados PostgreSQL conteinerizado via Docker e diretório `.skills/` na raiz para governança contínua do agente da IDE.

### 1.1. Stack Tecnológica Oficial

A tabela abaixo resume as tecnologias, bibliotecas e responsabilidades de cada camada definidas nas especificações do projeto.

| **Camada** | **Tecnologias e Bibliotecas** | **Responsabilidade Arquitetural** |
| --- | --- | --- |
| **Infraestrutura** | Docker, Docker Compose, PostgreSQL 16 (extensão `pgcrypto`) | Banco relacional multi-tenant local e isolado para desenvolvimento e testes. |
| **Backend (API)** | Node.js 20 LTS, TypeScript, Express (ou Fastify), `pg` / Pool SQL tipado (ou Query Builder), `zod`, `jsonwebtoken`, `bcrypt`/`argon2`, `node-cron`, `rrule`, `ics` | API REST `/api/v1/*`, `TenantGuard`, `RoleGuard`, validação de DTOs, jobs agendados e auditoria imutável. |
| **Testes (Backend)** | Vitest (ou Jest) + Supertest | Testes unitários de domínio e testes de integração cross-tenant / RBAC contra PostgreSQL. |
| **Frontend (Web/PWA)** | React 18+, TypeScript, Vite, Tailwind CSS, React Router, TanStack React Query, Lucide React, IndexedDB (`idb`) | SPA responsiva mobile-first, `TenantSwitcher`, tabelas/cards adaptativos e fila offline de check-in. |
| **Governança de IA** | `.skills/presbiterio-*/SKILL.md` | Regras de multi-tenancy, integração entre os 5 módulos e protocolo sequencial de SDD. |

### 1.2. Árvore Completa do Monorepo

Organize os arquivos na raiz do repositório conforme a hierarquia abaixo para manter separação clara entre documentação de especificação, skills do agente, infraestrutura, backend modular e frontend.

- **`/` (Raiz do Monorepo)**
  - `.skills/`
    - `presbiterio-arquitetura-tenant/SKILL.md`
    - `presbiterio-regras-modulos/SKILL.md`
    - `presbiterio-workflow-sdd/SKILL.md`
  - `docs/`
    - `00-DB-SCHEMA-GLOBAL.md`
    - `01-SDD-PESSOAS.md`
    - `02-SDD-GRUPOS.md`
    - `03-SDD-ENSINO.md`
    - `04-SDD-FINANCEIRO.md`
    - `05-SDD-AGENDA.md`
    - `06-UI-UX-FLUXOS.md`
    - `07-PLANO-EXECUCAO-SETUP.md`
  - `docker-compose.yml`
  - `.env.example`
  - `package.json` (workspaces: `backend`, `frontend` e scripts globais)
  - `tsconfig.base.json`
  - **`backend/`**
    - `package.json`
    - `tsconfig.json`
    - `vitest.config.ts`
    - `src/`
      - `app.ts` (configuração Express/Fastify, CORS, JSON parser, rotas e error handler)
      - `server.ts` (bootstrap HTTP e inicialização de cron jobs)
      - `config/`
        - `env.ts` (validação de variáveis de ambiente com Zod)
        - `database.ts` (pool PostgreSQL e helper transacional `withTransaction`)
      - `database/`
        - `migrations/`
          - `001_init_global_schema.sql` (DDL completo de `00-DB-SCHEMA-GLOBAL.md`)
          - `002_seed_core_and_defaults.sql` (opcional ou executado via `seeds/`)
        - `migrate.ts` (executor idempotente de migrations)
        - `seeds/`
          - `seed_core.ts` (Presbitério, 7 papéis RBAC, 13 igrejas locais, `ADMIN_GLOBAL` e catálogos globais iniciais)
      - `shared/`
        - `middlewares/`
          - `auth.middleware.ts` (decodificação JWT)
          - `tenant-guard.middleware.ts` (`TenantGuard`: injeta `req.tenantIgrejaId`, `req.contextModo`, `req.allowedCelulaIds`)
          - `role-guard.middleware.ts` (`RoleGuard`: valida papéis e permissões granulares)
          - `validate-dto.middleware.ts` (validador genérico Zod para `body`, `query`, `params`)
          - `audit-log.interceptor.ts` (gravação automática em `audit_logs`)
        - `errors/` (`AppError.ts`, mapeamento `400`, `401`, `403`, `404`, `409`)
        - `utils/` (`phone.ts` E.164, `currency.ts`, `pagination.ts`)
      - `modules/`
        - `auth/` (`auth.schemas.ts`, `auth.repository.ts`, `auth.service.ts`, `auth.controller.ts`, `auth.routes.ts`)
        - `core/` (`presbiterio` e `igrejas_locais`, `usuario_papeis`, `audit_logs`)
        - `pessoas/` (`repositories/`, `services/`, `controllers/`, `schemas/`, `jobs/`, `pessoas.routes.ts`)
        - `grupos/` (`repositories/`, `services/`, `controllers/`, `schemas/`, `jobs/`, `grupos.routes.ts`)
        - `agenda/` (`repositories/`, `services/`, `controllers/`, `schemas/`, `agenda.routes.ts`)
        - `ensino/` (`repositories/`, `services/`, `controllers/`, `schemas/`, `jobs/`, `ensino.routes.ts`)
        - `financeiro/` (`repositories/`, `services/`, `controllers/`, `schemas/`, `financeiro.routes.ts`)
    - `tests/`
      - `helpers/` (`test-db.ts`, `auth-helper.ts` com tokens de `ADMIN_GLOBAL`, `ADMIN_LOCAL` Igreja A/B, `LIDER_CELULA`, `TESOUREIRO_LOCAL`, `MEMBRO`)
      - `core/` (`tenant-guard.spec.ts`, `auth.spec.ts`)
      - `pessoas/` (`pessoas-security.spec.ts`, `pessoas-domain.spec.ts`)
      - `grupos/` (`grupos-security.spec.ts`, `grupos-domain.spec.ts`)
      - `agenda/` (`agenda-security.spec.ts`, `agenda-domain.spec.ts`)
      - `ensino/` (`ensino-security.spec.ts`, `ensino-domain.spec.ts`)
      - `financeiro/` (`financeiro-security.spec.ts`, `financeiro-accounting.spec.ts`)
  - **`frontend/`**
    - `package.json`
    - `tsconfig.json`
    - `vite.config.ts`
    - `tailwind.config.js`
    - `index.html`
    - `src/`
      - `main.tsx`
      - `App.tsx`
      - `lib/`
        - `api-client.ts` (Axios/Fetch com interceptors de `Authorization`, `X-Context-Igreja-Id`, `X-Context-Modo` e refresh automático)
        - `formatters.ts` (`formatBRL`, datas, telefones E.164)
        - `offline-checkin-db.ts` (IndexedDB para check-in offline-first)
      - `contexts/`
        - `AuthContext.tsx` (sessão, `contextos_disponiveis`, `switchContext`)
        - `TenantThemeContext.tsx` (aplica `logo_url`, `nome_juventude` e `cor_primaria` da igreja ativa)
      - `components/`
        - `layout/` (`AppShell.tsx`, `Sidebar.tsx`, `BottomNav.tsx`, `TenantSwitcher.tsx`)
        - `ui/` (`DataTableOrCards.tsx`, `FilterDrawer.tsx`, `BatchActionBar.tsx`, `ScopeBadge.tsx`, `AsyncPersonAutocomplete.tsx`)
      - `features/`
        - `auth/` (`LoginPage.tsx`)
        - `dashboard/` (`DashboardPresbiterioPage.tsx`, `DashboardLocalPage.tsx`, `DashboardCelulaPage.tsx`, `DashboardMembroPage.tsx`)
        - `pessoas/` (`PessoasListPage.tsx`, `PessoaFormPage.tsx`, `AniversariantesPage.tsx`, `PessoaTaxonomiasPage.tsx`, `PessoaRelatoriosPage.tsx`, `PessoaHistoricoPage.tsx`, `AutocadastroPublicoPage.tsx`)
        - `grupos/` (`CelulasListPage.tsx`, `CelulaFormPage.tsx`, `CelulaDetailPage.tsx`, `CelulaChamadaDrawer.tsx`, `CelulaCategoriasPage.tsx`, `CelulaRelatoriosPage.tsx`)
        - `agenda/` (`CalendarioPage.tsx`, `EventosHubPage.tsx`, `EventoDetailPage.tsx`, `CheckinScannerPage.tsx`, `MuraisPage.tsx`)
        - `ensino/` (`EstudosPage.tsx`, `EscolasPage.tsx`, `TurmasPage.tsx`, `TurmaDetailPage.tsx`, `AcompanhamentosPage.tsx`)
        - `financeiro/` (`FinanceiroOverviewPage.tsx`, `TransacoesPage.tsx`, `OrcamentosPage.tsx`, `MeusComprovantesPage.tsx`, `FinanceiroCadastrosPage.tsx`, `FinanceiroRelatoriosPage.tsx`, `FinanceiroHistoricoPage.tsx`)

### 1.3. Arquivos de Infraestrutura Base

O `package.json` raiz coordena os scripts de desenvolvimento, migrations e testes entre `backend` e `frontend`, enquanto `docker-compose.yml` provisiona o PostgreSQL 16 e `.env.example` documenta todas as variáveis obrigatórias.

```yaml
# docker-compose.yml
services:
  postgres:
    image: postgres:16-alpine
    container_name: jpsp_postgres
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${DB_USER:-jpsp_admin}
      POSTGRES_PASSWORD: ${DB_PASSWORD:-jpsp_secret_dev}
      POSTGRES_DB: ${DB_NAME:-sistema_jovens_psp}
    ports:
      - "${DB_PORT:-5432}:5432"
    volumes:
      - jpsp_pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${DB_USER:-jpsp_admin} -d ${DB_NAME:-sistema_jovens_psp}"]
      interval: 5s
      timeout: 5s
      retries: 5

volumes:
  jpsp_pgdata:
```

```dotenv
# .env.example
NODE_ENV=development
PORT=3001

# PostgreSQL
DB_HOST=localhost
DB_PORT=5432
DB_USER=jpsp_admin
DB_PASSWORD=jpsp_secret_dev
DB_NAME=sistema_jovens_psp
DATABASE_URL=postgresql://jpsp_admin:jpsp_secret_dev@localhost:5432/sistema_jovens_psp

# Autenticação JWT
JWT_ACCESS_SECRET=troque_por_segredo_forte_min_32_chars_access
JWT_REFRESH_SECRET=troque_por_segredo_forte_min_32_chars_refresh
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d

# Frontend
VITE_API_URL=http://localhost:3001/api/v1
```

```json
{
  "name": "sistema-jovens-psp",
  "private": true,
  "workspaces": [
    "backend",
    "frontend"
  ],
  "scripts": {
    "db:up": "docker compose up -d postgres",
    "db:down": "docker compose down",
    "db:migrate": "npm --workspace=backend run db:migrate",
    "db:seed": "npm --workspace=backend run db:seed",
    "dev:backend": "npm --workspace=backend run dev",
    "dev:frontend": "npm --workspace=frontend run dev",
    "test:backend": "npm --workspace=backend run test",
    "typecheck": "npm --workspace=backend run typecheck && npm --workspace=frontend run typecheck"
  }
}
```

---

## 2. Sprint 0 — Setup e Fundação (Ordem de Execução)

A Sprint 0 estabelece a fundação imutável de banco de dados, multi-tenancy e segurança antes de qualquer regra modular. Nenhuma tarefa de negócio deve ser iniciada até que todos os critérios de aceite da Sprint 0 sejam validados.

### Tarefa 0.1 — Inicializar Projeto, Docker com PostgreSQL e Variáveis de Ambiente

Esta tarefa prepara o monorepo executável, sobe o banco de dados conteinerizado e valida a compilação inicial de ambos os workspaces.

1. Criar o `package.json` raiz com workspaces `backend` e `frontend`, `tsconfig.base.json`, `.env.example` (e cópia local `.env`), `.gitignore` e `docker-compose.yml`.
2. Inicializar `backend/` com TypeScript, Express (ou Fastify), `pg`, `zod`, `jsonwebtoken`, `bcrypt`, `dotenv`, `cors`, `helmet` e `vitest` + `supertest`.
3. Inicializar `frontend/` com Vite + React + TypeScript + Tailwind CSS, React Router, TanStack React Query e Lucide React.
4. Criar `backend/src/config/env.ts` (validação estrita via Zod) e `backend/src/config/database.ts` (pool `pg` + helper `withTransaction`).
5. Subir o container PostgreSQL (`npm run db:up`) e validar healthcheck e conexão ativa com `SELECT NOW()`.

**Critério de Aceite:** `docker compose ps` exibe `jpsp_postgres` saudável, `npm run typecheck` passa sem erros e o servidor backend responde `200 OK` em `GET /api/v1/health`.

### Tarefa 0.2 — Rodar Migration Inicial do `00-DB-SCHEMA-GLOBAL.md` e Script de Seed

Para evitar dependências cruzadas ou ordens conflitantes de chaves estrangeiras entre módulos (como a referência de `agenda_eventos` para `financeiro_centros_custos`), o schema global completo das 41 tabelas é aplicado já na fundação.

1. Criar `backend/src/database/migrations/001_init_global_schema.sql` copiando integralmente o script DDL ordenado de `00-DB-SCHEMA-GLOBAL.md` (extensão `pgcrypto`, todos os enums de domínio, tabelas Core/RBAC, Pessoas, Grupos, Ensino, Financeiro, Agenda, constraints `CHECK` de escopo e índices parciais).
2. Implementar `backend/src/database/migrate.ts` com tabela de controle `schema_migrations` para execução idempotente.
3. Implementar `backend/src/database/seeds/seed_core.ts` inserindo de forma idempotente:
   - O registro raiz em `presbiterios`.
   - Os **7 papéis padrão** em `papeis`: `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL`, `LIDER_CELULA`, `PROFESSOR_ENSINO` e `MEMBRO`.
   - As **13 igrejas locais** iniciais em `igrejas_locais` (com `slug`, `nome_igreja`, `nome_juventude`, `cor_primaria`).
   - O registro de pessoa + usuário do Pastor do Presbitério (`ADMIN_GLOBAL`) vinculado ao `presbiterio_id` em `usuario_papeis`.
   - Taxonomias globais iniciais (`escopo = 'PRESBITERIO'` ou `is_sistema = TRUE`) para Pessoas, Grupos (6 categorias nativas), Agenda e Ensino.
4. Executar `npm run db:migrate` e `npm run db:seed`.

**Critério de Aceite:** Todas as 41 tabelas e índices constam no PostgreSQL e o banco contém 1 presbitério, 7 papéis, 13 igrejas locais e 1 `ADMIN_GLOBAL` pronto para login.

### Tarefa 0.3 — Implementar Autenticação JWT + `TenantGuard` + `RoleGuard` + `AuditLog` + Shell Core

Esta tarefa implementa o núcleo de segurança descrito em `sdd-core-arquitetura.md` e `SDD.md`, garantindo isolamento entre as 13 igrejas desde a primeira requisição.

1. **Autenticação (`/api/v1/auth/*`):** Implementar `POST /auth/login` (retornando `access_token` de 15 min, `refresh_token` em HttpOnly Cookie de 7 dias e `contextos_disponiveis`), `POST /auth/refresh`, `GET /auth/me` e `POST /auth/switch-context`.
2. **`TenantGuard` (`tenant-guard.middleware.ts`):** Decodificar JWT, carregar vínculos ativos de `usuario_papeis`, tratar `X-Context-Modo` (`PRESBITERIO | LOCAL`) e `X-Context-Igreja-Id` para `ADMIN_GLOBAL`, **ignorar** qualquer `igreja_id` forjado para usuários locais injetando `req.tenantIgrejaId` do banco, e injetar `req.allowedCelulaIds` para `LIDER_CELULA`.
3. **`RoleGuard` (`role-guard.middleware.ts`):** Validar se o papel ativo no contexto possui permissão para o módulo/ação e bloquear com `403 Forbidden` qualquer mutação local em recursos com `escopo = 'PRESBITERIO'`.
4. **`AuditLog` (`audit-log.interceptor.ts`):** Interceptar mutações (`CREATE`, `UPDATE`, `DELETE`, `TRANSFER`, `LOGIN`, `SWITCH_CONTEXT`) gravando `dados_anteriores`, `dados_novos`, `usuario_id`, `igreja_id`, `presbiterio_id` e `ip_address` em `audit_logs`.
5. **Core Admin (`/api/v1/igrejas`, `/api/v1/presbiterio/dashboard`):** Implementar listagem/gestão das 13 igrejas e atribuição/revogação de `usuario_papeis`.
6. **Testes de Segurança Core:** Garantir via Vitest + Supertest que `ADMIN_LOCAL` da Igreja A recebe `403` ao tentar enviar `X-Context-Igreja-Id` da Igreja B e que `ADMIN_GLOBAL` alterna livremente entre `PRESBITERIO` e qualquer uma das 13 igrejas.
7. **Frontend Core (`AuthContext`, `TenantSwitcher`, `AppShell`):** Criar tela de login, seletor de contexto no cabeçalho (aplicando `nome_juventude`, `logo_url` e `cor_primaria`), menu lateral/inferior responsivo conforme `06-UI-UX-FLUXOS.md` e cliente HTTP enviando os headers de contexto.

**Critério de Aceite:** Login funcional no frontend, troca de contexto operacional para `ADMIN_GLOBAL`, bloqueio cross-tenant comprovado por teste automatizado e logs gravados em `audit_logs`.

---

## 3. Ordem de Construção dos SDDs (Sprints 1 a 5)

A construção dos módulos segue a sequência estratégica **Pessoas → Grupos → Agenda → Ensino → Financeiro**, respeitando que `Pessoas` é o MDM central consumido por todos os demais módulos e que as tabelas base já foram criadas na Tarefa 0.2. Em cada Sprint, execute as micro-tarefas na ordem exata (**Schema/Seed → Repository → Service → Controller → Testes → Frontend**).

### Sprint 1 — Módulo Pessoas (`01-SDD-PESSOAS.md`)

Consolida o cadastro único global (`cpf` único no presbitério), fluxo de transferência inter-igrejas, LGPD nativa (`anotacoes_publicas` vs. `anotacoes_privadas`), grafo familiar e autocadastro público com deduplicação.

1. **S1.1 — Verificação de Schema e Seeds de Pessoas:** Validar tabelas `pessoas`, `pessoa_transferencias`, `pessoa_categorias`, `pessoa_cargos`, `pessoa_campos_adicionais`, `pessoa_valores_campos_adicionais`, `pessoa_vinculos_familiares` e garantir seed de categorias/cargos com `escopo = 'PRESBITERIO'`.
2. **S1.2 — `PessoaRepository`:** Implementar queries tipadas com filtro obrigatório de `igreja_id` (ou `presbiterio_id` para `ADMIN_GLOBAL`), restrição `celula_id IN (:allowedCelulaIds)` para `LIDER_CELULA`, whitelist de 22 colunas ordenáveis e cálculo SQL de idade/faixa etária.
3. **S1.3 — Repositories Auxiliares de Pessoas:** Implementar repositórios de categorias, cargos, campos adicionais (filtro híbrido `PRESBITERIO | LOCAL`), vínculos familiares e histórico de transferências.
4. **S1.4 — `PessoaService`:** Implementar criação/edição com normalização E.164, checagem de CPF duplicado (`409`), ocultação de `anotacoes_privadas` para perfis não autorizados, criação `1:1` opcional de `usuarios`, arquivamento lógico e `audit_logs`.
5. **S1.5 — `TransferenciaService`, `DeduplicacaoService` e `AniversariantesCronJob`:** Implementar transferência transacional entre as 13 igrejas (atualizando `pessoas.igreja_id` e encerrando vínculos de célula), fila `PENDENTE_REVISAO` com fuzzy matching no autocadastro público, 10 relatórios analíticos e job diário de aniversariantes (`06:30`).
6. **S1.6 — Schemas Zod e Controllers (`/api/v1/pessoas/*` e rota pública):** Criar `pessoa.schemas.ts` e expor rotas protegidas por `TenantGuard` e `RoleGuard`, além de `POST /api/v1/public/igrejas/:slug/autocadastro`.
7. **S1.7 — Testes Automatizados de Pessoas:** Validar isolamento cross-tenant entre Igreja A e B, restrição de `LIDER_CELULA`, ocultação de `anotacoes_privadas` para `MEMBRO`, bloqueio de CPF duplicado (`409`) e preservação de `pessoa_id` após transferência.
8. **S1.8 — Frontend (`PessoasListPage`, `PessoaFormPage`, `Autocadastro` e `Submódulos`):** Implementar listagem com 22 colunas, drawer de filtros no mobile, cards `< 768px`, formulário com ViaCEP, máscara E.164, grafo familiar, abas de anotações, aniversariantes, taxonomias, 10 relatórios e histórico de auditoria.

### Sprint 2 — Módulo Grupos / Células (`02-SDD-GRUPOS.md`)

Estrutura a gestão das células das 13 igrejas, liderança relacional sem limites fixos, regra automática de inatividade de 30 dias e lançamento rápido de frequência no celular.

1. **S2.1 — Verificação de Schema e Seeds de Células:** Validar tabelas `celulas`, `celula_membros`, `celula_categorias`, `celula_categoria_vinculos`, `celula_reunioes`, `celula_reuniao_presencas` e confirmar seed das 6 categorias nativas (`is_sistema = TRUE`).
2. **S2.2 — `CelulaRepository` e `CelulaMembroRepository`:** Implementar listagem multi-tenant com filtros combinados, árvore de multiplicação (`celula_origem_id`), gestão de funções em `celula_membros` e query cruzada de `pessoas_sem_grupos`.
3. **S2.3 — `CelulaReuniaoRepository`, `CategoriaRepository` e `RelatorioRepository`:** Implementar gravação em lote de presenças com atualização de `ultima_reuniao_em`, categorias híbridas e agregações dos 14 relatórios + mapa geográfico.
4. **S2.4 — `CelulaService`, `CelulaReuniaoService` e `CelulaHealthJob`:** Implementar detecção de ciclos em `celula_origem_id`, bloqueio `403` em categorias `is_sistema = TRUE`, criação transacional de visitante pela célula (`pessoas` + `celula_membros`), reativação automática ao lançar reunião e cron jobs (30 dias inatividade, 21 dias alerta preventivo, 3 ausências consecutivas).
5. **S2.5 — Schemas Zod e Controllers (`/api/v1/celulas/*`):** Criar `celula.schemas.ts` e expor rotas com validação estrita de `req.allowedCelulaIds` para `LIDER_CELULA`.
6. **S2.6 — Testes Automatizados de Grupos:** Validar bloqueio de `LIDER_CELULA` tentando acessar outra célula da mesma igreja, bloqueio cross-tenant entre igrejas, detecção de ciclo em multiplicação e regra de 30 dias.
7. **S2.7 — Frontend (`CelulasListPage`, `CelulaFormPage`, `CelulaDetailPage` e `CelulaChamadaDrawer`):** Implementar grade de cards, autocomplete assíncrono paginado de líderes (substituindo selects planos), cadastro sem defaults silenciosos, chamada mobile-first em 1 toque (`>= 44px`), cadastro rápido de visitante e 14 relatórios.

### Sprint 3 — Módulo Agenda & Eventos (`05-SDD-AGENDA.md`)

Implementa o calendário unificado com recorrência RFC 5545 (`RRULE`), feed `.ics`, eventos com vagas/clonagem e check-in QR Code com suporte offline-first.

1. **S3.1 — Verificação de Schema e Seeds de Agenda:** Validar `agenda_categorias`, `agenda_atividades`, `agenda_atividade_excecoes`, `agenda_eventos`, `agenda_evento_inscricoes` e `agenda_murais`, e confirmar categorias padrão com `escopo = 'PRESBITERIO'`.
2. **S3.2 — Repositories de Agenda (`Categoria`, `Atividade`, `Evento`, `Inscricao`, `Mural`):** Implementar filtro híbrido `(escopo = 'PRESBITERIO') OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)`, CRUD de exceções pontuais e lock `FOR UPDATE` na validação de `limite_vagas`.
3. **S3.3 — `CalendarioService` (Motor `RRULE` + Feed `.ics`):** Implementar expansão de recorrências no intervalo solicitado aplicando exceções, fusão visual com eventos publicados e reuniões de células, e geração de feed `.ics` público por slug/categoria.
4. **S3.4 — `EventoService` e `CheckinService` (Online + Sync Offline):** Implementar ciclo `RASCUNHO -> PUBLICADO -> ARQUIVADO`, clonagem profunda (`evento_origem_id` resetando para `RASCUNHO`), lista de espera, geração de `codigo_checkin` único, validação `409` em check-in duplicado e processamento idempotente em lote (`/checkin/sync`).
5. **S3.5 — Schemas Zod e Controllers (`/api/v1/agenda/*` e `/public/:slug/agenda.ics`):** Criar `agenda.schemas.ts` e conectar todas as rotas com `TenantGuard` e `RoleGuard`.
6. **S3.6 — Testes Automatizados de Agenda:** Validar que usuários locais veem eventos `PRESBITERIO` + sua igreja e recebem `403` ao tentar editar recursos globais, além de testes de expansão `RRULE`, limite de vagas e idempotência do sync offline.
7. **S3.7 — Frontend (`CalendarioPage`, `EventosHubPage`, `CheckinScannerPage`, `MuraisPage`):** Implementar calendário priorizando `Lista semanal` no mobile, badges `Presbitério`, ação `[Duplicar]`, inscrição em lote por igreja, cartão QR Code do membro, leitor offline com fila em IndexedDB e mural com expiração automática.

### Sprint 4 — Módulo Ensino (`03-SDD-ENSINO.md`)

Entrega o repositório de estudos (integrável às células), escolas e turmas com matrícula em cursos globais do Presbitério e acompanhamento pessoal (discipulado).

1. **S4.1 — Verificação de Schema e Seeds de Ensino:** Validar `ensino_estudo_categorias`, `ensino_estudos`, `ensino_escolas`, `ensino_turmas`, `ensino_turma_matriculas`, `ensino_acompanhamentos` e `ensino_acompanhamento_participantes`, com estudos iniciais `PRESBITERIO`.
2. **S4.2 — Repositories de Ensino (`Estudo`, `EscolaTurma`, `Acompanhamento`):** Implementar filtro híbrido `PRESBITERIO | LOCAL`, agregação de matrículas por `igreja_id` para o `ADMIN_GLOBAL` e filtro por `allowedCelulaIds` para acompanhamento de leitura do `LIDER_CELULA`.
3. **S4.3 — `EstudoService`, `EscolaTurmaService` e `AcompanhamentoService`:** Implementar bloqueio `403` em mutação local de conteúdo `PRESBITERIO`, bloqueio `409` ao arquivar escola com turmas ativas ou matricular em turma `FINALIZADA`, validação cross-tenant na matrícula e job diário para transição automática de `ATRASADO` / `CONCLUIDO`.
4. **S4.4 — Schemas Zod e Controllers (`/api/v1/ensino/*`):** Criar `ensino.schemas.ts` e expor rotas de estudos, categorias, escolas, turmas, matrículas e acompanhamentos.
5. **S4.5 — Testes Automatizados de Ensino:** Validar matrícula de jovem local em turma `PRESBITERIO`, bloqueio de matrícula de jovem de outra igreja, preservação do histórico após transferência de igreja e cálculo de status em acompanhamentos.
6. **S4.6 — Frontend (`EstudosPage`, `EscolasPage`, `TurmasPage`, `AcompanhamentosPage`):** Implementar leitor de estudos responsivo, listagem padronizada de turmas, inscrição em turmas globais/locais e tela de acompanhamento com barra de progresso e layout em cards no mobile.

### Sprint 5 — Módulo Financeiro (`04-SDD-FINANCEIRO.md`)

Fecha o sistema com tesouraria estritamente isolada por igreja, caixa próprio do Presbitério, transferências em duas pernas, orçamentos em `R$`, importação OFX/CSV e integração com inscrições pagas de eventos.

1. **S5.1 — Verificação de Schema e Seeds Financeiros:** Validar as 8 tabelas financeiras (`financeiro_contas` com `saldo_inicial`, `financeiro_categorias`, `financeiro_centros_custos`, `financeiro_contato_categorias`, `financeiro_contatos`, `financeiro_transacoes` em `NUMERIC(15,2)`, `financeiro_orcamentos`, `financeiro_orcamento_linhas`) e seeds de plano de contas padrão.
2. **S5.2 — Repositories Financeiros (`Auxiliares`, `Transacao`, `Orcamento`):** Implementar isolamento estrito (`escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId` ou caixa `PRESBITERIO` exclusivo do `ADMIN_GLOBAL`), cálculo de saldo considerando `saldo_inicial`, apuração `CAIXA` vs. `COMPETENCIA` e visão consolidada das 13 igrejas.
3. **S5.3 — `TransacaoService`, `TransferenciaService` e `Orcamento/ImportacaoService`:** Implementar criação/baixa em lote com precisão decimal, transferência atômica em duas pernas (`transacao_par_id`), soft delete coordenado do par, parser OFX/CSV com detecção de duplicidade e vinculação com `agenda_evento_inscricoes.transacao_financeira_id`.
4. **S5.4 — Schemas Zod e Controllers (`/api/v1/financeiro/*`):** Criar `financeiro.schemas.ts` e proteger rotas bloqueando `LIDER_CELULA` e `PROFESSOR_ENSINO` (`403`) e restringindo `MEMBRO` a `/transacoes/meus-comprovantes`.
5. **S5.5 — Testes Automatizados Financeiros:** Validar segregação total entre caixas das 13 igrejas e do Presbitério, atomicidade e exclusão de transferências dos totais de receita/despesa, cálculo de `saldo_inicial` e regimes `CAIXA` vs. `COMPETENCIA`.
6. **S5.6 — Frontend (`FinanceiroOverviewPage`, `TransacoesPage`, `OrcamentosPage`, `MeusComprovantesPage` e `Relatorios`):** Implementar dashboard com 6 KPIs, gráficos anual/mensal, visão consolidada do Presbitério para `ADMIN_GLOBAL`, filtros em drawer e cards no mobile, modais de Receita/Despesa/Transferência/OFX, orçamentos 100% em `R$`, 15 relatórios e auditoria nativa.

---

## 4. Prompt de Inicialização para a Antigravity IDE

Copie e cole exatamente o prompt abaixo no chat do agente da sua IDE para iniciar a **Tarefa 0.1** garantindo aderência às três skills e aos documentos de especificação.

```text
Você é o Engenheiro de Software Sênior responsável por implementar do zero o **Sistema Integrado de Gestão da Juventude do Presbitério (Sistema Jovens PSP)** em arquitetura Monorepo (Node.js + TypeScript + PostgreSQL no backend; React + TypeScript + Tailwind CSS no frontend).

ANTES DE ESCREVER QUALQUER CÓDIGO, carregue e leia obrigatoriamente as 3 skills do projeto localizadas em `.skills/`:
1. `.skills/presbiterio-arquitetura-tenant/SKILL.md`
2. `.skills/presbiterio-regras-modulos/SKILL.md`
3. `.skills/presbiterio-workflow-sdd/SKILL.md`

Em seguida, leia os documentos de fundação em `docs/`:
- `docs/00-DB-SCHEMA-GLOBAL.md`
- `docs/07-PLANO-EXECUCAO-SETUP.md`

Regras estritas de execução:
- Trabalhe em APENAS UMA tarefa por vez, seguindo exatamente a ordem do `07-PLANO-EXECUCAO-SETUP.md`.
- Não invente colunas, enums ou rotas fora dos SDDs.
- Valide `tsc --noEmit` e testes antes de marcar qualquer tarefa como concluída.
- Ao concluir cada tarefa, atualize obrigatoriamente o `ROADMAP.md` marcando `- [x]` na tarefa entregue e atualizando o quadro "Resumo de Status" (Fase Atual, Última Tarefa Concluída, Próxima Tarefa e Progresso Geral).


Inicie agora exclusivamente a **Tarefa 0.1 (Sprint 0 — Inicializar Projeto, Docker com PostgreSQL e Variáveis de Ambiente)** conforme descrito na Seção 1 e Seção 2 do `07-PLANO-EXECUCAO-SETUP.md`. Ao finalizar a Tarefa 0.1, execute o check de saúde do PostgreSQL e o `typecheck`, apresente o resumo dos arquivos criados e aguarde minha confirmação para avançar para a Tarefa 0.2.
```
