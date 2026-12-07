# Ajustes.md (v3) — Especificação Técnica e Plano em Fases (Login, Resend, Igrejas, Células, RBAC e CRUD Completo)

Este documento consolida os ajustes evolutivos do **Sistema Jovens PSP** em **fases sequenciais e independentes**, atualizadas após o diagnóstico real do repositório. As Fases **A1 a A5** estão concluídas; as novas fases **A7, A8 e A9** resolvem os bugs de runtime, o desbloqueio na Visão Presbitério e as lacunas de CRUD nos 6 módulos, encerrando com a **Fase A6** (suíte de testes e validação final).

---

## Resumo das Fases

| Fase | Nome | Status | Escopo Principal | Dependência |
| :--- | :--- | :--- | :--- | :--- |
| **Fase A1** | Banco de Dados (Prisma/SQL) e Variáveis de Ambiente | **Concluída** | Mapeamento `mustChangePassword`, `senha_redefinida_em`, categorias padrão e `RESEND_*` | Nenhuma |
| **Fase A2** | Backend Auth — Recuperação via Resend e Troca Obrigatória | **Concluída** | `POST /auth/forgot-password` (rate limit, senha provisória, Resend), `change-password` e `PASSWORD_CHANGE_REQUIRED` | Fase A1 |
| **Fase A3** | Backend Core & Grupos — CRUD de Igrejas e Células por Igreja | **Concluída** | CRUD `/api/v1/igrejas`, criação de células por `LIDER_CELULA` e coluna `sem_celula` | Fase A1 |
| **Fase A4** | Backend Pessoas — Categoria, Igreja, Célula e Hierarquia RBAC | **Concluída** | Validação estrita de `categoriaPessoa`, `perfilAcesso`, `igrejaId` e `celulaId`/`semCelula` | Fases A1 e A3 |
| **Fase A5** | Frontend — Login, Resend, Seletor Dinâmico, Igrejas e `/pessoas/novo` | **Concluída** | Olho de senha (`>= 44px`), fluxo Resend, `TenantSwitcher` dinâmico, `/igrejas` e `/pessoas/novo` | Fases A2–A4 |
| **Fase A7** | Correções Críticas de Runtime, Resend Logs, VAPID e Code-Splitting | **Concluída** | Fix `chk_celula_cat_sistema` em modo `PRESBITERIO`, logs/erro do Resend, `VAPID_SUBJECT` (`mailto:`) e `React.lazy`/`manualChunks` | Fases A2 e A5 |
| **Fase A8** | Desbloqueio Visão Presbitério & Lacunas CRUD no Backend | **Concluída** | `POST /celulas` aceitando `igrejaId` para `ADMIN_GLOBAL` + endpoints faltantes (`GET /igrejas/:id`, `PATCH/DELETE` taxonomias Pessoas, `DELETE /agenda/eventos/:id`, `DELETE /financeiro/orcamentos/:id`) | Fases A3–A5 |
| **Fase A9** | Frontend — CRUD Completo nos 6 Módulos + Criação em Visão Presbitério | **Concluída** | Desbloqueio `+ Nova Célula` em `PRESBITERIO` + ações de Visualizar/Editar/Excluir (com confirmação) em Igrejas, Pessoas, Células, Agenda, Ensino e Financeiro | Fases A7 e A8 |
| **Fase A6** | Testes Automatizados e Validação Ponta a Ponta (`T01` a `T20`) | **Concluída** | Suíte completa cobrindo Login/Resend, RBAC, Igrejas, Células, CRUD completo, `typecheck` e builds de produção | Fases A7–A9 |

## Checklist de Acompanhamento

- [x] **Fase A1** — Banco de Dados (Prisma/SQL) e Variáveis de Ambiente *(Concluída)*
- [x] **Fase A2** — Backend Auth: Recuperação via Resend e Troca Obrigatória *(Concluída)*
- [x] **Fase A3** — Backend Core & Grupos: CRUD de Igrejas e Células por Igreja *(Concluída)*
- [x] **Fase A4** — Backend Pessoas: Categoria, Igreja, Célula Obrigatória e Hierarquia RBAC *(Concluída)*
- [x] **Fase A5** — Frontend: Login, Resend, Seletor Dinâmico, Gestão de Igrejas e `/pessoas/novo` *(Concluída)*
- [x] **Fase A7** — Correções Críticas de Runtime (`chk_celula_cat_sistema`, Resend Logs, `VAPID_SUBJECT` e Code-Splitting) *(Concluída)*
- [x] **Fase A8** — Desbloqueio Visão Presbitério & Lacunas CRUD no Backend *(Concluída)*
- [x] **Fase A9** — Frontend: CRUD Completo nos 6 Módulos + Criação em Visão Presbitério *(Concluída)*
- [x] **Fase A6** — Testes Automatizados e Validação Ponta a Ponta (`T01` a `T20`) *(Concluída)*

---

## Fases A1 a A5 *(Concluídas)*
*(Mantidas integralmente conforme entregas validadas no repositório.)*

---

## Fase A7 — Correções Críticas de Runtime, Resend Logs, VAPID e Code-Splitting

### Objetivo
Resolver os três erros/avisos de runtime identificados em ambiente local sem alterar regras de segurança ou remover constraints do banco.

### Entregas Obrigatórias
1. **Fix `chk_celula_cat_sistema` em `celula_categorias`:**
   - **Causa raiz diagnosticada:** `CelulaCategoriasPage.tsx` envia `{ nome }` sem `escopo`; `CreateCategoriaCelulaSchema` aplica `.default('LOCAL')`; em `Visão Presbitério` (`req.tenantIgrejaId = null`), `celula-categoria.service.ts` envia `presbiterioId = null` e `igrejaId = null`, violando `chk_celula_cat_sistema`.
   - **Correção:** Em `celula.schemas.ts` e `celula-categoria.service.ts`, não forçar `LOCAL` quando `req.contextModo === 'PRESBITERIO'` e `req.tenantIgrejaId === null`. Se o usuário for `ADMIN_GLOBAL` em modo `PRESBITERIO`, resolver `escopo = 'PRESBITERIO'` com `presbiterioId = req.presbiterioId` (e `igrejaId = null`). Em modo `LOCAL`, manter `escopo = 'LOCAL'` com `igrejaId = req.tenantIgrejaId`. **Não remover nem alterar a constraint `chk_celula_cat_sistema`.**
2. **Tratamento Explícito e Logs Seguros no Resend (`ResendEmailService` e `AuthService`):**
   - **Causa raiz diagnosticada:** `gaaj.iprsm@gmail.com` não existia em `usuarios` (havia apenas `admin@jovenspsp.org.br`), fazendo o `forgotPassword` retornar `200 OK` silenciosamente sem logs; além disso, o SDK `resend.emails.send(...)` retorna `{ data, error }` sem lançar exceção automática.
   - **Correção:**
     - Em `resend-email.service.ts`, inspecionar `const { data, error } = await resend.emails.send(...)`; se `error` existir, registrar erro estruturado no logger/console e lançar exceção para acionar `ROLLBACK` na transação.
     - Em `auth.service.ts` (`forgotPassword`), adicionar logs diagnósticos seguros em ambiente `development` (informando quando o e-mail não foi encontrado/está inativo ou quando o envio foi aceito pelo Resend com `data.id`) — **nunca** logar a senha provisória em texto puro.
     - Manter a resposta HTTP `200 OK` genérica ao cliente para prevenir enumeração de contas.
3. **Normalização de `VAPID_SUBJECT` (`backend/src/config/env.ts`):**
   - Atualizar `.env` e `.env.example` para `mailto:gaaj.iprsm@gmail.com` (ou equivalente).
   - No Zod schema de `env.ts`, se `VAPID_SUBJECT` for um e-mail válido sem esquema `mailto:` / `http://` / `https://`, prefixar automaticamente com `mailto:`, evitando `ERR_INVALID_URL` no `web-push`.
4. **Code-Splitting no Frontend (`frontend/src/App.tsx` e `frontend/vite.config.ts`):**
   - Aplicar `React.lazy` + `Suspense` nas páginas dos módulos principais (`Pessoas`, `Grupos`, `Agenda`, `Ensino`, `Financeiro`, `Dashboards`, `IgrejasAdminPage`).
   - Configurar `build.rollupOptions.output.manualChunks` no `vite.config.ts` separando `react-vendor`, `recharts` e `lucide-react` para eliminar o aviso de chunk `> 500 kB`, preservando o `injectManifest` (`dist/sw.js`).

### Critérios de Aceite da Fase A7
- Criar categoria `"Amplie I"` em modo `PRESBITERIO` funciona (`201 Created`) com `presbiterio_id` preenchido.
- `npm run dev` no backend sobe sem erro de `VAPID_SUBJECT`.
- `forgotPassword` loga diagnóstico seguro no terminal em `development` e trata `{ data, error }` do Resend.
- `npm run build:frontend` gera chunks `< 500 kB` sem warnings.

---

## Fase A8 — Desbloqueio Visão Presbitério & Lacunas CRUD no Backend

### Objetivo
Permitir criação de células pelo `ADMIN_GLOBAL` mesmo em `Visão Presbitério` (informando `igrejaId` no body) e preencher todas as rotas de API faltantes identificadas no inventário CRUD dos 6 módulos.

### Entregas Obrigatórias (Backend)
1. **Células — Criação em `Visão Presbitério` (`celula.schemas.ts`, `celula.service.ts`):**
   - Permitir `igrejaId` (opcional no schema, obrigatório em runtime quando `ADMIN_GLOBAL` estiver em `PRESBITERIO`) em `POST /api/v1/celulas`.
   - Para `ADMIN_LOCAL` e `LIDER_CELULA`, continuar forçando `req.tenantIgrejaId` (`403 CROSS_TENANT_FORBIDDEN` se tentar enviar outra igreja).
2. **Igrejas (`core.routes.ts`, `core.controller.ts`, `core.service.ts`):**
   - Adicionar `GET /api/v1/igrejas/:id` respeitando isolamento (`ADMIN_GLOBAL` lê qualquer igreja; perfis locais leem apenas a própria).
3. **Pessoas — CRUD Completo de Taxonomias (`pessoas.routes.ts`, controllers/services/repos):**
   - Adicionar `PATCH` e `DELETE` (soft delete + `audit_logs`) para:
     - `/api/v1/pessoas/categorias/:id`
     - `/api/v1/pessoas/cargos/:id`
     - `/api/v1/pessoas/campos-adicionais/:id`
4. **Agenda — Exclusão Lógica de Eventos (`agenda.routes.ts`, `evento.service.ts`):**
   - Adicionar `DELETE /api/v1/agenda/eventos/:id` (soft delete / cancelamento em `deleted_at` ou `ARCHIVED` + `audit_logs`), respeitando escopo (`ADMIN_GLOBAL` para `PRESBITERIO`/`LOCAL`; `ADMIN_LOCAL` apenas `LOCAL` da própria igreja).
5. **Financeiro — Exclusão Lógica de Orçamentos (`financeiro.routes.ts`, `orcamento.service.ts`):**
   - Adicionar `DELETE /api/v1/financeiro/orcamentos/:id` (soft delete + `audit_logs`) respeitando segregação estrita (`PRESBITERIO` vs. `LOCAL` por `igreja_id`).

### Critérios de Aceite da Fase A8
- `POST /api/v1/celulas` aceita `igrejaId` no modo `PRESBITERIO` para `ADMIN_GLOBAL` e bloqueia cross-tenant (`403`) para locais.
- Todas as novas rotas (`GET /igrejas/:id`, `PATCH/DELETE` taxonomias Pessoas, `DELETE /agenda/eventos/:id`, `DELETE /financeiro/orcamentos/:id`) protegem escopo via `TenantGuard` + `RoleGuard` e gravam `audit_logs`.

---

## Fase A9 — Frontend: CRUD Completo nos 6 Módulos + Criação em Visão Presbitério

### Objetivo
Eliminar o bloqueio de criação na Visão Presbitério e entregar botões consistentes de **Visualizar**, **Editar** e **Excluir/Inativar** (com modal de confirmação) em todas as listagens e sub-recursos dos 6 módulos.

### Entregas Obrigatórias (Frontend)
1. **Células (`CelulasListPage.tsx`, `CelulaFormPage.tsx`, `CelulaDetailPage.tsx`, `CelulaCategoriasPage.tsx`, `App.tsx`):**
   - Remover o estado desabilitado `"Selecione uma igreja para criar"` em `CelulasListPage.tsx`; manter `[+ Nova Célula]` sempre ativo para `ADMIN_GLOBAL`, `ADMIN_LOCAL` e `LIDER_CELULA`.
   - Em `CelulaFormPage.tsx`, exibir `<select>` obrigatório **`Igreja`** quando `ADMIN_GLOBAL` estiver em `Visão Presbitério` (ou pré-preenchido em modo `LOCAL`).
   - Adicionar rota `/celulas/:id/editar` e botões **Editar** e **Excluir/Inativar** (modal de confirmação) nos cards/detalhes da célula.
   - Em `CelulaCategoriasPage.tsx`, adicionar ações **Editar** e **Excluir** para categorias customizadas (`is_sistema === false`, mantendo cadeado nas nativas).
   - Em `CelulaDetailPage.tsx` (aba Participantes), adicionar fluxo direto para **Adicionar** e **Remover** membro da célula.
2. **Pessoas (`PessoasListPage.tsx`, `PessoaDetailPage.tsx`, `PessoaTaxonomiasPage.tsx`):**
   - Adicionar visualização read-only de detalhe (`/pessoas/:id` ou modal completo) antes da edição.
   - Em `PessoaTaxonomiasPage.tsx`, adicionar ações **Editar** e **Excluir** para Categorias, Cargos e Campos Adicionais.
3. **Agenda (`EventosHubPage.tsx`, `CalendarioPage.tsx`, `MuraisPage.tsx`):**
   - Adicionar ações **Visualizar**, **Editar** e **Excluir** (modal de confirmação) em **Eventos**, **Atividades** e **Murais**, além de UI para editar/excluir categorias de agenda (bloqueando mutação local em itens `PRESBITERIO`).
4. **Ensino (`EstudosPage.tsx`, `EscolasPage.tsx`, `TurmasPage.tsx`, `TurmaDetailPage.tsx`, `AcompanhamentosPage.tsx`):**
   - Adicionar modais/formulários de **Criar Turma** e **Criar Acompanhamento**.
   - Adicionar ações **Visualizar**, **Editar** e **Excluir** (modal de confirmação) em **Estudos**, **Escolas**, **Turmas**, **Matrículas** e **Acompanhamentos**.
5. **Financeiro (`TransacoesPage.tsx`, `OrcamentosPage.tsx`, `CadastrosFinanceirosPages.tsx`):**
   - Adicionar ação **Editar** (modal preenchido) em **Transações**, **Contas**, **Categorias**, **Centros de Custo**, **Contatos** e **Orçamentos**.
   - Adicionar ação **Excluir** (modal de confirmação) em **Orçamentos**.

### Critérios de Aceite da Fase A9
- `ADMIN_GLOBAL` em `Visão Presbitério` consegue clicar em `[+ Nova Célula]` e criar célula escolhendo a igreja no formulário.
- Todos os 6 módulos exibem **Criar**, **Visualizar**, **Editar** e **Excluir/Inativar** (respeitando visibilidade por perfil RBAC e mobile-first `>= 44px`).

---

## Fase A6 — Testes Automatizados e Validação Ponta a Ponta (`T01` a `T20`)

### Plano de Testes Consolidado

| ID | Camada | Cenário | Resultado Esperado |
| :--- | :--- | :--- | :--- |
| `T01`–`T05` | Front / Back | Olho de senha acessível, `forgot-password` genérico, rate limit `429`, `mustChangePassword = true` e bloqueio `403 PASSWORD_CHANGE_REQUIRED` | Fluxo validado sem vazamento de senha |
| `T06`–`T10` | Front / Back | Hierarquia RBAC em `/pessoas/novo` (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`) | Escalonamento bloqueado com `403` + `audit_logs` |
| `T11`–`T12` | Back / Front | CRUD de `/api/v1/igrejas` (`ADMIN_GLOBAL`) + `TenantSwitcher` sem contagem fixa | `201`/`200` para `ADMIN_GLOBAL`, `403` para locais; UI lista dinamicamente |
| `T13`–`T15` | Backend | `igrejaId` obrigatório (`400`), bloqueio `403 CROSS_TENANT_FORBIDDEN`, `400 CELULA_REQUIRED`, `semCelula: true` e `celulaId` | Isolamento e obrigatoriedade garantidos |
| `T16` | Backend | `LIDER_CELULA` cria nova célula na própria igreja | `201 Created` + vínculo automático em `celula_membros` e `usuario_papeis` |
| `T17` | Backend | Criar categoria customizada (`"Amplie I"`) em modo `PRESBITERIO` e em modo `LOCAL` | `201 Created` sem violar `chk_celula_cat_sistema` |
| `T18` | Backend | `ResendEmailService` tratando `{ data, error }` e logs seguros | Erro do Resend aciona `ROLLBACK`; logs sem senha em texto puro |
| `T19` | Back / Front | `ADMIN_GLOBAL` em `Visão Presbitério` cria célula selecionando `igrejaId` no form | `201 Created` na igreja escolhida; locais não forjam `igrejaId` (`403`) |
| `T20` | Backend | Novos `DELETE` (`eventos`, `orcamentos`, taxonomias de `pessoas`) e `GET /igrejas/:id` | Soft delete + `audit_logs` + isolamento multi-tenant |

### Critérios de Aceite da Fase A6
- `npm run typecheck` com 0 erros em `@jpsp/backend` e `@jpsp/frontend`.
- `npm run test:backend` com 100% de aprovação.
- `npm run build:backend` e `npm run build:frontend` sem erros nem warnings de chunk `> 500 kB`.
