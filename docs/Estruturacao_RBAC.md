# Estruturação do RBAC, Designações Locais, Autoedição e Marca Oficial (Lighthouse Sistema de Gestão Ministerial)

> **Regra de Execução:** Este documento é a fonte de verdade para a reestruturação do RBAC e para a adoção da marca oficial **Lighthouse Sistema de Gestão Ministerial** (substituindo referências antigas a "PSP" / "Sistema Jovens PSP"). Cada fase e tarefa possui um campo explícito de **`Status`** que deve ser atualizado para `Concluído` à medida que for executada e validada. As alterações de RBAC e de marca são agrupadas por arquivo/módulo para evitar retrabalho em duplo passo.

---

## 1. Contexto do Problema Atual

No modelo anterior, o sistema operava com 7 papéis (`ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO`, `ADMIN_LOCAL`, `TESOUREIRO_LOCAL`, `LIDER_CELULA`, `PROFESSOR_ENSINO`, `MEMBRO`) e validações acopladas em `roleGuard` que geravam bloqueios indevidos:

1. **Bloqueio de autoedição (`403 FORBIDDEN_ROLE`):** Ao tentar editar o próprio cadastro em `/pessoas/:id/editar` com um usuário `LIDER_CELULA`, `PATCH /api/v1/pessoas/:id` falhava no `roleGuard('ADMIN_GLOBAL', 'ADMIN_LOCAL', 'MEMBRO')` antes mesmo de alcançar o fallback de autoedição (`before.id === req.user.pessoa_id`) já existente em `pessoa.service.ts`.
2. **Papéis redundantes ou fora do domínio:** `DIRETORIA_PRESBITERIO` e `PROFESSOR_ENSINO` não fazem sentido operacional neste modelo.
3. **Tesoureiro como papel rígido isolado:** O responsável pelo financeiro precisa deixar de ser um papel RBAC isolado fora da base de membros para se tornar uma **designação local** atribuída pelo `ADMIN_LOCAL` sobre membros da própria igreja.
4. **Identidade oficial:** O sistema passa a adotar oficialmente o nome **Lighthouse Sistema de Gestão Ministerial** no lugar de "PSP" / "Sistema Jovens PSP" (respeitando o *Stealth Gate* em DEV/HOM até a transição para PRD).

---

## 2. Nova Arquitetura RBAC, Designações Locais e Marca

### 2.1. Papéis Mantidos (`papeis` — 4 papéis)

| Código | Nível de Escopo | Responsabilidades e Limites |
| :--- | :--- | :--- |
| **`ADMIN_GLOBAL`** | `PRESBITERIO` | O `ADMIN_GLOBAL` inicial permanece. Pode criar qualquer usuário (inclusive outros `ADMIN_GLOBAL` e `ADMIN_LOCAL`). Tem visibilidade total sobre todas as igrejas, grupos/células, membros e sobre quem são os designados financeiros/estudos em cada igreja. **Restrição financeira:** não possui acesso às finanças de cada igreja (`403 Forbidden` em `/api/v1/financeiro/*`). |
| **`ADMIN_LOCAL`** | `IGREJA` | Atua estritamente na própria `igreja_id`. Cadastra e gerencia membros e grupos da sua igreja. Escolhe, entre os membros da igreja, quem será **`LIDER_CELULA`**, quem terá a designação de **Responsável Financeiro (`FINANCEIRO`)** e quem terá a designação de **Estudos (`ESTUDOS`)**. Também pode publicar estudos diretamente. |
| **`LIDER_CELULA`** | `CELULA` | Designado pelo `ADMIN_LOCAL` a partir dos membros da igreja. Opera na própria `igreja_id` restrito às células sob sua liderança (`allowedCelulaIds`). Gerencia membros/visitantes, reuniões e frequência do(s) seu(s) grupo(s), acessa estudos e edita o próprio cadastro (exceto o próprio grupo). |
| **`MEMBRO`** | `PROPRIO` | Papel base de todo usuário comum da igreja (evitando perda de ações básicas ao acumular funções/designações). Pode editar qualquer campo do próprio cadastro, **exceto o seu grupo**. |

### 2.2. Papéis Extintos / Removidos (3 papéis)
- **`DIRETORIA_PRESBITERIO`:** Removido completamente do banco (`papeis`, `usuario_papeis`), seeds, tipos, middlewares, rotas, frontend, testes e documentação.
- **`PROFESSOR_ENSINO`:** Extinto como papel RBAC. O `ADMIN_LOCAL` publica estudos diretamente e pode atribuir a designação **`ESTUDOS`** a qualquer membro da igreja.
- **`TESOUREIRO_LOCAL`:** Extinto como papel isolado no RBAC. Substituído pela designação **`FINANCEIRO`** atribuída pelo `ADMIN_LOCAL` sobre membros da própria igreja.

### 2.3. Designações Locais (`igreja_designacoes`)
- Tabela `igreja_designacoes` vinculando `(igreja_id, pessoa_id, tipo_designacao IN ('FINANCEIRO', 'ESTUDOS'))` com `ativo`, `atribuido_por_usuario_id`, `atribuido_em`, `revogado_em` e registro obrigatório em `audit_logs`.
- **`FINANCEIRO`:** Concede acesso completo a todas as funcionalidades do módulo Financeiro daquela `igreja_id`. O `ADMIN_GLOBAL` visualiza quem é o responsável designado em cada igreja, mas segue bloqueado nas operações financeiras.
- **`ESTUDOS`:** Permite criar, editar e excluir estudos (`escopo = 'LOCAL'`) da própria igreja no módulo de Ensino.

### 2.4. Regra de Autoedição em `Pessoas` (`PATCH /api/v1/pessoas/:id`)
- Qualquer usuário autenticado (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`, `MEMBRO`) pode editar o **próprio registro** (`pessoa.id === req.user.pessoa_id`) nos campos pessoais (nome, dados pessoais, contato, endereço, foto, estado civil/cônjuge, batismo, anotações públicas).
- **Exceção obrigatória:** na autoedição, o usuário **não pode alterar o seu próprio grupo** (`celula_id`, `sem_celula` ou vínculo em `celula_membros`), nem campos administrativos (`igreja_id`, `status`, `anotacoes_privadas`, `criar_usuario`, `perfilAcesso`).

### 2.5. Diretriz de Marca — `Lighthouse Sistema de Gestão Ministerial`
- **Frontend & Documentação (foco principal):** substituir referências antigas a `"Sistema Jovens PSP"` / `"Jovens PSP"` / `"PSP"` por **`Lighthouse Sistema de Gestão Ministerial`** em títulos (`index.html`), manifest PWA (`vite.config.ts`), `TenantThemeContext.tsx`, `LoginPage.tsx`, `IgrejasAdminPage.tsx`, `DashboardRouterPage.tsx` e documentação do projeto — **preservando o Stealth Gate** (`Lighthouse` / `noindex`) em DEV/HOM até a transição para PRD.
- **Backend (ajustes pontuais e seguros):** atualizar apenas mensagens/textos não-quebráveis (`resend-email.service.ts`, `core.service.ts`, `calendario.service.ts`, `relatorios.service.ts`, fallback textual em `env.ts` e `service` em `app.ts` quando Stealth Gate estiver desligado).
- **O que NÃO renomear:** rotas da API (`/api/v1/...`), variáveis de ambiente existentes no `.env`/VM, nomes de tabelas/colunas do PostgreSQL, migrations históricas (`001`–`017`), nomes de pacotes/workspaces ou pastas/serviços do servidor.

---

## 3. Matriz CRUD Completa (Nova Arquitetura)

> **Legenda:** `C` = Criar | `R` = Ler | `U` = Editar | `D` = Excluir/Arquivar | `—` = Bloqueado (`403`)

| Módulo / Recurso | `ADMIN_GLOBAL` | `ADMIN_LOCAL` | `LIDER_CELULA` | `MEMBRO` (base) | `MEMBRO + Designação FINANCEIRO` | `MEMBRO + Designação ESTUDOS` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Pessoas — Gestão** | **C R U D** (todas as igrejas; cria qualquer papel) | **C R U D** (própria igreja; cria `LIDER_CELULA`, `MEMBRO`) | **C R** (só `allowedCelulaIds`; cria `MEMBRO`; transfere célula) | — (sem listagem geral) | Idem `MEMBRO` | Idem `MEMBRO` |
| **Pessoas — Autoedição** (`self`) | **R U** | **R U** | **R U** (exceto próprio grupo) | **R U** (exceto próprio grupo) | **R U** (exceto próprio grupo) | **R U** (exceto próprio grupo) |
| **Igrejas & Designações** | **C R U D** igrejas + branding + **R** designados | **R** própria igreja + **C R D** designações (`FINANCEIRO`, `ESTUDOS`) e papéis locais | **R** própria igreja | **R** própria igreja | **R** própria igreja | **R** própria igreja |
| **Grupos / Células & Reuniões** | **C R U D** (todas as igrejas + relatórios) | **C R U D** (própria igreja + relatórios) | **C R U** (só `allowedCelulaIds`; reuniões/presenças; sem `D`) | **R** (apenas células onde participa) | Idem `MEMBRO` | Idem `MEMBRO` |
| **Agenda** (`eventos`, `atividades`, `murais`) | **C R U D** (`PRESBITERIO` e `LOCAL`) + check-in | **C R U D** (`LOCAL`) + inscrições + check-in | **R** + check-in + própria inscrição | **R** + própria inscrição | Idem `MEMBRO` | Idem `MEMBRO` |
| **Ensino — Estudos** | **C R U D** (`PRESBITERIO` e `LOCAL`) | **C R U D** (`LOCAL`) | **R** (`PRESBITERIO` e `LOCAL`) | **R** (`PRESBITERIO` e `LOCAL`) | Idem `MEMBRO` | **C R U D** (`LOCAL`) |
| **Ensino — Escolas / Turmas / Acompanhamentos** | **C R U D** | **C R U D** (`LOCAL`) | **R** turmas + **C R U** acompanhamentos | **R** | Idem `MEMBRO` | **R** |
| **Financeiro** (`/api/v1/financeiro/*`) | — (**`403 Forbidden`**) | **C R U D** (própria igreja) | — (`403`) | — (`403`) | **C R U D** (própria igreja) | — (`403`) |
| **Auditoria** (`/api/v1/audit-logs`) | **R** (global / por igreja) | **R** (própria igreja) | — | — | — | — |

---

## 4. Plano de Ajustes em Fases e Tarefas (RBAC + Marca Conjuntos)

### Fase 0 — Alinhamento Documental (Pré-Código)
- **Status:** `Concluído`
- [x] **Tarefa 0.1** (`Status: Concluído`) `[RBAC]`: Criar `docs/Estruturacao_RBAC.md` com diagnóstico, nova arquitetura, matriz CRUD e plano completo em fases/tarefas.
- [x] **Tarefa 0.2** (`Status: Concluído`) `[RBAC]`: Atualizar `docs/00-DB-SCHEMA-GLOBAL.md` e os SDDs (`00` a `05`) com notas de alinhamento apontando para `docs/Estruturacao_RBAC.md`.
- [x] **Tarefa 0.3** (`Status: Concluído`) `[RBAC + Marca]`: Incorporar a marca **Lighthouse Sistema de Gestão Ministerial** em `docs/Estruturacao_RBAC.md`, `README.md`, `docs/privacidade.md` e nos SDDs (`00` a `05`).

### Fase 1 — Banco de Dados, Migration `018` e Seed
- **Status:** `Concluído`
- [x] **Tarefa 1.1** (`Status: Concluído`) `[RBAC]`: Criar `backend/src/database/migrations/018_estruturacao_rbac_e_designacoes.sql` criando a tabela `igreja_designacoes` (`id`, `igreja_id`, `pessoa_id`, `tipo_designacao`, `ativo`, `atribuido_por_usuario_id`, `atribuido_em`, `revogado_em`) com índice único parcial em `(igreja_id, pessoa_id, tipo_designacao) WHERE ativo = TRUE`.
- [x] **Tarefa 1.2** (`Status: Concluído`) `[RBAC]`: Na migration `018`, migrar vínculos ativos de `TESOUREIRO_LOCAL` em `usuario_papeis` para `igreja_designacoes` (`tipo_designacao = 'FINANCEIRO'`) + papel base `MEMBRO`, e remover `DIRETORIA_PRESBITERIO`, `PROFESSOR_ENSINO` e `TESOUREIRO_LOCAL` de `usuario_papeis` e `papeis`.
- [x] **Tarefa 1.3** (`Status: Concluído`) `[RBAC + Marca]`: Atualizar `backend/src/database/seeds/seed_core.ts` para manter apenas os 4 papéis (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`, `MEMBRO`) e adotar o nome padrão `Lighthouse Sistema de Gestão Ministerial` nos textos do seed.
- [x] **Tarefa 1.4** (`Status: Concluído`) `[RBAC]`: Executar `npm run db:migrate` em `dev` validando a integridade das tabelas e constraints.

### Fase 2 — Core Backend: Tipos, Guards, Auth, Designações e Textos Core
- **Status:** `Concluído`
- [x] **Tarefa 2.1** (`Status: Concluído`) `[RBAC]`: Atualizar `backend/src/shared/types/auth.types.ts` removendo os 3 papéis extintos de `PapelCodigo` e adicionando `DesignacaoTipo = 'FINANCEIRO' | 'ESTUDOS'` e `req.activeDesignacoes`.
- [x] **Tarefa 2.2** (`Status: Concluído`) `[RBAC]`: Atualizar `backend/src/shared/middlewares/tenant-guard.middleware.ts` e `role-guard.middleware.ts` para carregar `igreja_designacoes` ativas em `req.activeDesignacoes`, remover referências a `DIRETORIA_PRESBITERIO` e criar `roleOrDesignacaoGuard`.
- [x] **Tarefa 2.3** (`Status: Concluído`) `[RBAC]`: Atualizar `backend/src/modules/auth/auth.schemas.ts` e `auth.service.ts` removendo os papéis extintos e retornando `designacoes` nos payloads de `/auth/login`, `/auth/refresh`, `/auth/me` e `/auth/switch-context`.
- [x] **Tarefa 2.4** (`Status: Concluído`) `[RBAC + Marca]`: Atualizar `backend/src/modules/core/core.schemas.ts`, `core.service.ts` e `core.routes.ts` com endpoints `GET/POST/DELETE /api/v1/igrejas/:igrejaId/designacoes` (com `audit_logs` e leitura pelo `ADMIN_GLOBAL`) e fallback textual `Lighthouse Sistema de Gestão Ministerial`.
- [x] **Tarefa 2.5** (`Status: Concluído`) `[Marca]`: Atualizar textos seguros de marca em `backend/src/modules/auth/resend-email.service.ts`, `backend/src/config/env.ts` (fallback de `RESEND_FROM_EMAIL`) e `backend/src/app.ts` (`service` no healthcheck quando Stealth Gate estiver desligado), validando `npm run typecheck`.

### Fase 3 — Módulo Pessoas: Autoedição Universal (Exceto Grupo) e Hierarquia RBAC
- **Status:** `Concluído`
- [x] **Tarefa 3.1** (`Status: Concluído`) `[RBAC]`: Atualizar `backend/src/modules/pessoas/pessoas.routes.ts` liberando `PATCH /api/v1/pessoas/:id` para `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA` e `MEMBRO`, e removendo `DIRETORIA_PRESBITERIO`, `TESOUREIRO_LOCAL` e `PROFESSOR_ENSINO` dos `roleGuard`.
- [x] **Tarefa 3.2** (`Status: Concluído`) `[RBAC]`: Atualizar `backend/src/modules/pessoas/schemas/pessoa.schemas.ts` e `pessoa.service.ts` removendo `TESOUREIRO_LOCAL` da hierarquia de `perfilAcesso` e permitindo na autoedição (`before.id === req.user.pessoa_id`) todos os campos pessoais permitidos, bloqueando explicitamente alteração de grupo (`celula_id`, `sem_celula`) e campos administrativos.
- [x] **Tarefa 3.3** (`Status: Concluído`) `[RBAC]`: Garantir que `getPessoaById` permita leitura do próprio perfil para qualquer usuário autenticado na mesma igreja.

### Fase 4 — Demais Módulos Backend (Financeiro, Ensino, Grupos, Agenda, Dashboards)
- **Status:** `Concluído`
- [x] **Tarefa 4.1** (`Status: Concluído`) `[RBAC + Marca]`: **Financeiro** (`backend/src/modules/financeiro/routes/financeiro.routes.ts`, `financeiro-scope.ts`, `services/relatorios.service.ts`): aceitar `ADMIN_LOCAL` ou designação ativa `FINANCEIRO`, mantendo `ADMIN_GLOBAL` bloqueado com `403`, e atualizar cabeçalho textual para `Lighthouse Sistema de Gestão Ministerial`.
- [x] **Tarefa 4.2** (`Status: Concluído`) `[RBAC]`: **Ensino** (`backend/src/modules/ensino/ensino.routes.ts`, `estudo.service.ts`, `escola-turma.service.ts`, `acompanhamento.service.ts`): remover `DIRETORIA_PRESBITERIO` e `PROFESSOR_ENSINO`; liberar CRUD de estudos `LOCAL` para `ADMIN_LOCAL` e designação ativa `ESTUDOS`.
- [x] **Tarefa 4.3** (`Status: Concluído`) `[RBAC]`: **Grupos** (`backend/src/modules/grupos/grupos.routes.ts`, `celula.service.ts`): remover `DIRETORIA_PRESBITERIO`.
- [x] **Tarefa 4.4** (`Status: Concluído`) `[RBAC + Marca]`: **Agenda** (`backend/src/modules/agenda/agenda.routes.ts`, `evento.service.ts`, `calendario.service.ts`): remover `DIRETORIA_PRESBITERIO` e `TESOUREIRO_LOCAL`, liberar inscrições próprias para `LIDER_CELULA`/`MEMBRO` e atualizar `PRODID` do feed `.ics` para `Lighthouse Sistema de Gestão Ministerial`.
- [x] **Tarefa 4.5** (`Status: Concluído`) `[RBAC]`: **Dashboards** (`backend/src/modules/dashboard/routes/dashboard.routes.ts`): remover `DIRETORIA_PRESBITERIO`; aceitar `ADMIN_LOCAL` ou designação `FINANCEIRO` em `/dashboard/igreja`.

### Fase 5 — Frontend: Contexto, Marca, Navegação, Designações e Autoedição
- **Status:** `Concluído`
- [x] **Tarefa 5.1** (`Status: Concluído`) `[RBAC + Marca]`: Atualizar `frontend/src/types/auth.ts`, `TenantThemeContext.tsx`, `Sidebar.tsx`, `BottomNav.tsx` e `App.tsx` removendo os 3 papéis extintos, adicionando `designacoes` (`FINANCEIRO`, `ESTUDOS`) e adotando `Lighthouse Sistema de Gestão Ministerial` como título padrão fora do Stealth Gate.
- [x] **Tarefa 5.2** (`Status: Concluído`) `[Marca]`: Atualizar `frontend/index.html`, `frontend/vite.config.ts` e `frontend/src/features/auth/LoginPage.tsx` para exibir `Lighthouse Sistema de Gestão Ministerial` (mantendo o Stealth Gate em DEV/HOM intacto).
- [x] **Tarefa 5.3** (`Status: Concluído`) `[RBAC]`: Atualizar `frontend/src/features/pessoas/PessoaFormPage.tsx`, `PessoaDetailPage.tsx` e `PessoasLayout.tsx` para suportar autoedição de `LIDER_CELULA`/`MEMBRO` com campo de grupo bloqueado na autoedição e ocultar botões administrativos sem permissão.
- [x] **Tarefa 5.4** (`Status: Concluído`) `[RBAC + Marca]`: Atualizar `frontend/src/features/core/IgrejasAdminPage.tsx` e adicionar UI de gestão de designações (`FINANCEIRO` e `ESTUDOS`) pelo `ADMIN_LOCAL` e visualização pelo `ADMIN_GLOBAL`, além da marca `Lighthouse Sistema de Gestão Ministerial`.
- [x] **Tarefa 5.5** (`Status: Concluído`) `[RBAC + Marca]`: Atualizar `DashboardRouterPage.tsx`, `DashboardIgrejaPage.tsx`, `FinanceiroLayout.tsx`, `FinanceiroOverviewPage.tsx`, `EstudosPage.tsx`, `EscolasPage.tsx`, `TurmasPage.tsx`, `CalendarioPage.tsx`, `EventosHubPage.tsx`, `MuraisPage.tsx` e `CelulasLayout.tsx` removendo os papéis extintos, considerando `designacoes` e atualizando textos de marca.

### Fase 6 — Testes Automatizados e Validação Final em `dev`
- **Status:** `Concluído`
- [x] **Tarefa 6.1** (`Status: Concluído`) `[RBAC + Marca]`: Atualizar testes existentes (`backend/tests/core/ajustes-a10.spec.ts`, `backend/tests/financeiro/financeiro.spec.ts`, `backend/tests/core/health.spec.ts`, `frontend/src/features/__tests__/ajustes-a13.spec.tsx`, `frontend/src/features/stealth-gate/__tests__/stealth-gate.spec.tsx`).
- [x] **Tarefa 6.2** (`Status: Concluído`) `[RBAC]`: Adicionar testes cobrindo autoedição de `LIDER_CELULA` e `MEMBRO` sem alterar grupo, designação `FINANCEIRO` (acesso financeiro + bloqueio `ADMIN_GLOBAL`) e designação `ESTUDOS`.
- [x] **Tarefa 6.3** (`Status: Concluído`) `[RBAC + Marca]`: Executar bateria completa em `dev` (`npm run db:migrate`, `npm run typecheck`, `npm run test:backend`, `npm --workspace=frontend run test`, `npm run build:backend`, `npm run build:frontend`) com 100% de aprovação.

---

## 5. Resumo de Acompanhamento

| Fase | Descrição | Status |
| :--- | :--- | :--- |
| **Fase 0** | Alinhamento Documental (Pré-Código) | `Concluído` |
| **Fase 1** | Banco de Dados, Migration `018` e Seed | `Concluído` |
| **Fase 2** | Core Backend, Guards, Designações e Textos Core | `Concluído` |
| **Fase 3** | Módulo Pessoas (Autoedição + Hierarquia RBAC) | `Concluído` |
| **Fase 4** | Demais Módulos Backend | `Concluído` |
| **Fase 5** | Frontend (Contexto, Marca, UI de Designações e Autoedição) | `Concluído` |
| **Fase 6** | Testes Automatizados e Validação Final em `dev` | `Concluído` |
