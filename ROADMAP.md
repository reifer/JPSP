# ROADMAP — Sistema Integrado de Gestão da Juventude do Presbitério (Sistema Jovens PSP)

Este é o **arquivo mestre de acompanhamento** do desenvolvimento do **Sistema Jovens PSP** na stack **Monorepo (Node.js + TypeScript + PostgreSQL + React + Tailwind CSS + Vite PWA)**. Ele consolida todas as entregas especificadas em `00-DB-SCHEMA-GLOBAL.md`, `00-SDD-CORE-ARQUITETURA.md`, `01-SDD-PESSOAS.md` a `05-SDD-AGENDA.md`, `06-UI-UX-FLUXOS.md`, `07-SDD-DASHBOARDS-PWA.md`, `08-PLANO-EXECUCAO-SETUP.md` e `09-SDD-NOTIFICACOES-PUSH.md`.

> **Protocolo para o Agente da IDE:** Trabalhe em **apenas uma micro-tarefa por vez**, seguindo a ordem sequencial das fases. Antes de marcar `[x]` em qualquer tarefa, valide compilação TypeScript (`tsc --noEmit`), migrations/build e testes da respectiva camada, e atualize imediatamente o quadro de **Resumo de Status** abaixo.

---

## Resumo de Status

| **Campo** | **Valor Atual** |
| :--- | :--- |
| **Fase Atual** | `Fase 7: Dashboards & Métricas (07-SDD-DASHBOARDS-PWA.md)` |
| **Última Tarefa Concluída** | `F6.1–F6.7 — [DB/BACK/FRONT/TEST] Módulo Financeiro (Segregação de Caixas, Transferências Atômicas, Orçamentos R$, OFX/CSV e 15 Relatórios)` |
| **Próxima Tarefa** | `F7.1 — [BACK] Implementar DashboardRepository com queries otimizadas de Assiduidade, Ranking e Radar de Evasão` |
| **Progresso Geral** | `58 / 69 micro-tarefas concluídas (84%)` |
| **Referência Ativa** | `docs/07-SDD-DASHBOARDS-PWA.md` |

---

## Fase 0: Setup & PWA

Base de infraestrutura do monorepo, banco de dados conteinerizado, aplicação do schema global de 41 tabelas e fundação Progressive Web App (`vite-plugin-pwa`).

### `[DB]` Banco de Dados e Infraestrutura
- [x] **F0.1** Criar `package.json` raiz (workspaces `backend` e `frontend`), `tsconfig.base.json`, `.env.example`, `.env`, `.gitignore` e `docker-compose.yml` com PostgreSQL 16 (`pgcrypto`).
- [x] **F0.2** Criar `backend/src/database/migrations/001_init_global_schema.sql` com o DDL completo de `00-DB-SCHEMA-GLOBAL.md` (enums, 41 tabelas, FKs, constraints `CHECK` de escopo e índices parciais).
- [x] **F0.3** Criar `backend/src/database/migrations/002_add_offline_sync_id.sql` adicionando `offline_local_id UUID UNIQUE` em `celula_reunioes` para idempotência de sincronização offline.
- [x] **F0.4** Implementar executor idempotente `backend/src/database/migrate.ts` (tabela `schema_migrations`) e executar `npm run db:migrate`.
- [x] **F0.5** Implementar `backend/src/database/seeds/seed_core.ts` populando 1 `presbiterios` raiz, 7 `papeis` RBAC, 13 `igrejas_locais`, 1 usuário `ADMIN_GLOBAL` e taxonomias iniciais (`PRESBITERIO` / `is_sistema = TRUE`), executando `npm run db:seed`.

### `[BACK]` Bootstrap da API
- [x] **F0.6** Inicializar workspace `backend/` (Node.js 20, TypeScript, Express/Fastify, `pg`, `zod`, `jsonwebtoken`, `bcrypt`, `cors`, `helmet`, `vitest`, `supertest`), `env.ts`, `database.ts` (`withTransaction`) e endpoint `GET /api/v1/health`.

### `[FRONT/PWA]` Bootstrap Web + PWA
- [x] **F0.7** Inicializar workspace `frontend/` (React 18+, TypeScript, Vite, Tailwind CSS, React Router, TanStack React Query, `recharts`, `lucide-react`, `idb`) e configurar `vite-plugin-pwa` + `workbox-window` (`NetworkFirst` para células, `StaleWhileRevalidate` para dashboards/agenda, ícones `192x192` e `512x512`).

### `[TEST]` Validação da Fundação
- [x] **F0.8** Validar healthcheck do container `jpsp_postgres`, conexão `SELECT NOW()`, `npm run typecheck` e `npm run build:frontend` gerando `sw.js` e `manifest.webmanifest`.

---

## Fase 1: Core Auth / RBAC / Tenants

Núcleo de autenticação JWT, isolamento estrito entre as 13 igrejas (`TenantGuard`), permissões granulares (`RoleGuard`), auditoria imutável (`audit_logs`) e shell de navegação responsiva.

### `[BACK]` Autenticação, Segurança e Governança Core
- [x] **F1.1** Implementar módulo `auth` (`POST /api/v1/auth/login` com `access_token` 15m + `refresh_token` HttpOnly 7d + `contextos_disponiveis`, `POST /refresh`, `GET /me` e `POST /switch-context`).
- [x] **F1.2** Implementar `TenantGuard` (`tenant-guard.middleware.ts`): decodificar JWT, tratar `X-Context-Modo` (`PRESBITERIO | LOCAL`) e `X-Context-Igreja-Id` para `ADMIN_GLOBAL`, ignorar IDs forjados para usuários locais injetando `req.tenantIgrejaId` do banco e injetar `req.allowedCelulaIds` para `LIDER_CELULA`.
- [x] **F1.3** Implementar `RoleGuard` (`role-guard.middleware.ts`) validando papéis por módulo e bloqueando com `403 Forbidden` mutações locais em recursos com `escopo = 'PRESBITERIO'`.
- [x] **F1.4** Implementar `audit-log.interceptor.ts` gravando `usuario_id`, `presbiterio_id`, `igreja_id`, `entidade`, `entidade_id`, `acao`, `dados_anteriores`, `dados_novos` e `ip_address` em `audit_logs`.
- [x] **F1.5** Implementar endpoints Core (`GET/POST/PATCH /api/v1/igrejas`, atribuição/revogação de `usuario_papeis`, `GET /api/v1/public/manifest.webmanifest` dinâmico por `igreja_slug`).

### `[FRONT/PWA]` Shell Multi-Tenant e Contexto
- [x] **F1.6** Implementar `AuthContext`, `TenantThemeContext` (aplicando `nome_juventude`, `logo_url`, `cor_primaria` e `<meta name="theme-color">`), `api-client.ts` (headers `X-Context-Igreja-Id` e `X-Context-Modo`) e `LoginPage`.
- [x] **F1.7** Implementar `AppShell`, `TenantSwitcher`, `Sidebar` (desktop), `BottomNav` (mobile `< 768px` com touch targets `>= 44px`) e `OfflineSyncBanner` conforme `06-UI-UX-FLUXOS.md` e `07-SDD-DASHBOARDS-PWA.md`.

### `[TEST]` Testes de Segurança Core
- [x] **F1.8** Criar testes de integração (`auth.spec.ts`, `tenant-guard.spec.ts`) comprovando que `ADMIN_LOCAL` da Igreja A recebe `403` ao enviar `X-Context-Igreja-Id` da Igreja B e que `ADMIN_GLOBAL` alterna livremente entre `PRESBITERIO` e qualquer unidade.

---

## Etapa 0.4: Infraestrutura de Notificações (In-App + Web Push PWA) (`09-SDD-NOTIFICACOES-PUSH.md`)

Motor centralizado de notificações com sino in-app, Web Push VAPID e Service Worker customizado antes do início dos módulos de negócio.

### `[DB]` Schema de Notificações
- [x] **F1.9** Criar migration `003_init_notificacoes_schema.sql` com `tipo_notificacao_enum`, `push_subscriptions` e `notificacoes` (com `igreja_id`, `presbiterio_id` e índices parciais) e executar `npm run db:migrate`.

### `[BACK]` NotificationService e Endpoints VAPID
- [x] **F1.10** Instalar `web-push`, adicionar `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` em `.env.example`/`env.ts` e implementar `NotificacaoRepository` + `NotificationService` (com deduplicação de `usuario_id`, bloqueio de auto-notificação e desativação automática de endpoints `404`/`410`).
- [x] **F1.11** Criar `notificacao.schemas.ts` (Zod) e expor `/api/v1/notificacoes/*` (`vapid-public-key`, `push/subscribe`, `push/unsubscribe`, listagem, `/:id/lida` e `/marcar-todas-lidas`) protegidos por `TenantGuard`.

### `[FRONT/PWA]` Service Worker `injectManifest` e Sino In-App
- [x] **F1.12** Migrar `frontend/vite.config.ts` de `generateSW` para `injectManifest` com `frontend/src/sw.ts` (preservando cache Workbox + listeners `push` e `notificationclick`) e implementar `NotificationBell.tsx` no `AppShell` + botão explícito de ativação Push.

### `[TEST]` Testes do Motor de Notificações
- [x] **F1.13** Testar deduplicação quando usuário acumula `ADMIN_LOCAL` + `LIDER_CELULA`, exclusão do `ator_usuario_id` (sem auto-notificação), isolamento por `destinatario_usuario_id` e desativação de subscription ao simular `410 Gone`.
- [x] **F1.14** Validar `npm run typecheck`, `npm run test:backend` e `npm run build:frontend` gerando `sw.js` customizado com handler `push`.

---

## Fase 2: Pessoas (`01-SDD-PESSOAS.md`)

Master Data Management (MDM) global com CPF único no presbitério, transferências entre as 13 igrejas sem perda de histórico, LGPD nativa e autocadastro com deduplicação.

### `[DB]` Schema e Taxonomias de Pessoas
- [x] **F2.1** Validar tabelas `pessoas`, `pessoa_transferencias`, `pessoa_categorias`, `pessoa_categoria_vinculos`, `pessoa_cargos`, `pessoa_cargo_vinculos`, `pessoa_campos_adicionais`, `pessoa_valores_campos_adicionais` e `pessoa_vinculos_familiares` e garantir seed de categorias/cargos com `escopo = 'PRESBITERIO'`.

### `[BACK]` Repositórios, Serviços, Jobs e API de Pessoas
- [x] **F2.2** Implementar `PessoaRepository` (filtro por `igreja_id` ou `presbiterio_id`, restrição `allowedCelulaIds` para `LIDER_CELULA`, whitelist de 22 colunas ordenáveis, cálculo SQL de idade/faixa etária) e repositórios auxiliares (categorias, cargos, campos adicionais híbridos, vínculos familiares e transferências).
- [x] **F2.3** Implementar `PessoaService` (normalização E.164, checagem de CPF único global `409`, ocultação de `anotacoes_privadas` para perfis não administrativos, criação `1:1` opcional de `usuarios`, soft delete com desativação de login e `audit_logs`).
- [x] **F2.4** Implementar `TransferenciaService` (transação atômica atualizando `pessoas.igreja_id`, encerrando `celula_membros` na origem e gravando `pessoa_transferencias`), `DeduplicacaoService` (fila `PENDENTE_REVISAO` com fuzzy matching), 10 relatórios analíticos e `AniversariantesCronJob` (`08:00`) conectado ao `notificationService.notificarAniversarianteDoDia` (notificando `LIDER_CELULA` das células do membro + `ADMIN_LOCAL` da igreja).
- [x] **F2.5** Criar `pessoa.schemas.ts` (Zod) e expor controllers `/api/v1/pessoas/*` e rota pública `POST /api/v1/public/igrejas/:slug/autocadastro`.

### `[FRONT/PWA]` Telas do Módulo Pessoas
- [x] **F2.6** Implementar `PessoasListPage` (abas Ativos/Arquivados/Pendentes, 22 colunas, ações em lote, drawer de filtros e cards empilhados em `< 768px`) e `PessoaFormPage` (ViaCEP, máscara E.164, sem gênero pré-selecionado, abas `anotacoes_publicas` / `anotacoes_privadas`, grafo familiar e modal de transferência).
- [x] **F2.7** Implementar `AutocadastroPublicoPage`, `AniversariantesPage`, `PessoaTaxonomiasPage` (categorias, cargos, campos adicionais), `PessoaRelatoriosPage` (10 relatórios + exportação) e `PessoaHistoricoPage` (auditoria nativa sem paywall).

### `[TEST]` Testes de Segurança e Domínio de Pessoas
- [x] **F2.8** Testar isolamento cross-tenant entre Igreja A e B, restrição de `LIDER_CELULA`, sigilo de `anotacoes_privadas` para `MEMBRO`, bloqueio de CPF duplicado (`409`), deduplicação no autocadastro e preservação de `pessoa_id` após transferência.

---

## Fase 3: Grupos / Células (`02-SDD-GRUPOS.md`)

Gestão das células das 13 igrejas, liderança semântica normalizada, árvore de multiplicação, regra automática de 30 dias e chamada mobile-first.

### `[DB]` Schema e Categorias Nativas
- [x] **F3.1** Validar tabelas `celulas`, `celula_membros`, `celula_categorias`, `celula_categoria_vinculos`, `celula_reunioes` e `celula_reuniao_presencas` e confirmar seed das 6 categorias nativas (`is_sistema = TRUE`).

### `[BACK]` Repositórios, Serviços, Jobs e API de Grupos
- [x] **F3.2** Implementar `CelulaRepository`, `CelulaMembroRepository` (papéis `LIDER`, `CO_LIDER`, `ANFITRIAO`, `MEMBRO`, `VISITANTE` + query `pessoas_sem_grupos`), `CelulaReuniaoRepository` (atualização atômica de `ultima_reuniao_em`) e `CelulaRelatorioRepository` (14 relatórios + mapa geográfico).
- [x] **F3.3** Implementar `CelulaService` (detecção de ciclos em `celula_origem_id` na mesma igreja), `CelulaReuniaoService` (reativação automática `INATIVO -> ATIVO`, criação transacional de visitante pela célula e disparo de `notificationService.notificarRelatorioCelulaPreenchido` para `ADMIN_LOCAL` + `ADMIN_GLOBAL` no envio online ou sync), `CelulaCategoriaService` (bloqueio `403` em `is_sistema = TRUE`) e `CelulaHealthJob` (cron 30 dias inatividade, 21 dias alerta preventivo e 3 ausências consecutivas).
- [x] **F3.4** Criar `celula.schemas.ts` (Zod) e expor controllers `/api/v1/celulas/*` validando `req.allowedCelulaIds` para `LIDER_CELULA`.

### `[FRONT/PWA]` Telas e Chamada Mobile-First
- [x] **F3.5** Implementar `CelulasListPage` (cards responsivos + drawer de filtros), `CelulaFormPage` (autocomplete assíncrono paginado de pessoas, sem defaults silenciosos e geocodificação por CEP) e `CelulaCategoriasPage` (cadeado em categorias nativas).
- [x] **F3.6** Implementar `CelulaDetailPage` (4 abas), `CelulaChamadaDrawer` (toque único `Presente / Ausente` com botões `>= 44px`, modal rápido de novo visitante) e `CelulaRelatoriosPage` (14 relatórios + mapa).

### `[TEST]` Testes de Segurança e Domínio de Grupos
- [x] **F3.7** Testar bloqueio de `LIDER_CELULA` tentando acessar/lançar frequência em outra célula da mesma igreja, bloqueio cross-tenant, bloqueio `403` em categoria nativa, detecção de ciclo em multiplicação e regra de 30 dias.

---

## Fase 4: Agenda (`05-SDD-AGENDA.md`)

Calendário unificado com recorrência RFC 5545 (`RRULE`), feed `.ics`, motor único de eventos com clonagem, vagas e check-in QR Code offline-first.

### `[DB]` Schema e Categorias de Agenda
- [x] **F4.1** Validar tabelas `agenda_categorias`, `agenda_atividades`, `agenda_atividade_excecoes`, `agenda_eventos`, `agenda_evento_inscricoes` e `agenda_murais`, e confirmar seed de categorias globais (`escopo = 'PRESBITERIO'`).

### `[BACK]` Repositórios, Serviços e API de Agenda
- [x] **F4.2** Implementar repositórios de Agenda aplicando filtro híbrido `(escopo = 'PRESBITERIO') OR (escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId)`, CRUD de exceções pontuais e lock `SELECT ... FOR UPDATE` na verificação de `limite_vagas`.
- [x] **F4.3** Implementar `CalendarioService` (expansão `RRULE` RFC 5545 + exceções + fusão com eventos publicados e reuniões de células + gerador de feed `.ics`), `EventoService` (clonagem `evento_origem_id` resetando para `RASCUNHO`, lista de espera, integração financeira em eventos pagos e disparo de `notificationService.notificarNovoEventoGlobal` ao publicar evento `PRESBITERIO` para `ADMIN_LOCAL` e `LIDER_CELULA` das 13 igrejas) e `CheckinService` (`codigo_checkin` único, bloqueio `409` duplicado e `/checkin/sync` idempotente).
- [x] **F4.4** Criar `agenda.schemas.ts` (Zod) e expor `/api/v1/agenda/*` e rota pública `GET /api/v1/public/:slug/agenda.ics`.

### `[FRONT/PWA]` Calendário, Eventos e Check-in Offline
- [x] **F4.5** Implementar `CalendarioPage` (`Lista semanal` padrão no mobile, badges `Presbitério`, modal `RRULE`, cópia de link `.ics`) e `MuraisPage` (suporte a `TEXTO`/`IMAGEM` e expiração automática `expira_em`).
- [x] **F4.6** Implementar `EventosHubPage` (abas `Publicados`/`Rascunhos`/`Arquivados`, ação `[Duplicar]`), `EventoDetailPage` (inscrição em lote por igreja), cartão QR Code no portal do `MEMBRO` e `CheckinScannerPage` com fila offline em IndexedDB (`offline-checkin-db.ts`).

### `[TEST]` Testes de Segurança e Domínio de Agenda
- [x] **F4.7** Testar visibilidade híbrida e bloqueio `403` de mutação local em itens `PRESBITERIO`, expansão `RRULE` com exceções, controle de vagas/lista de espera, clonagem e idempotência do `/checkin/sync`.

---

## Fase 5: Ensino (`03-SDD-ENSINO.md`)

Repositório de estudos integrável às células, escolas e turmas com matrículas locais em cursos globais do Presbitério e jornadas de acompanhamento pessoal.

### `[DB]` Schema e Estudos Iniciais
- [x] **F5.1** Validar tabelas `ensino_estudo_categorias`, `ensino_estudos`, `ensino_escolas`, `ensino_turmas`, `ensino_turma_matriculas`, `ensino_acompanhamentos` e `ensino_acompanhamento_participantes`, e confirmar seed de estudos globais (`escopo = 'PRESBITERIO'`).

### `[BACK]` Repositórios, Serviços, Jobs e API de Ensino
- [x] **F5.2** Implementar `EstudoRepository`, `EscolaTurmaRepository` (agregação de matrículas por `igreja_id` no modo `PRESBITERIO`) e `AcompanhamentoRepository` (filtro por `allowedCelulaIds` para leitura do `LIDER_CELULA`).
- [x] **F5.3** Implementar `EstudoService` (`403` em mutação local de recurso global + disparo de `notificationService.notificarNovoEstudo` para `LIDER_CELULA` da igreja se `LOCAL`, ou das 13 igrejas se `PRESBITERIO`), `EscolaTurmaService` (`409` ao arquivar escola com turmas ativas ou matricular em turma `FINALIZADA`, validação cross-tenant de matrícula) e `AcompanhamentoService` + job diário (`CONCLUIDO` em `100%`, `ATRASADO` após `data_limite`).
- [x] **F5.4** Criar `ensino.schemas.ts` (Zod) e expor controllers `/api/v1/ensino/*`.

### `[FRONT/PWA]` Telas do Módulo Ensino
- [x] **F5.5** Implementar `EstudosPage` (leitor HTML responsivo + gestão de categorias), `EscolasPage` (badges `Presbitério`/`Local`) e `TurmasPage` + `TurmaDetailPage` (padronizada com paginação/exportação e matrícula de jovens da igreja).
- [x] **F5.6** Implementar `AcompanhamentosPage` (botão `+ Novo Acompanhamento`, seleção de `LIDER` e `MEMBRO`, barra de progresso e cards responsivos no mobile).

### `[TEST]` Testes de Segurança e Domínio de Ensino
- [x] **F5.7** Testar matrícula de jovem local em turma `PRESBITERIO`, bloqueio de matrícula cross-tenant, preservação de matrículas após transferência de igreja e transição automática de status em acompanhamentos.

---

## Fase 6: Financeiro (`04-SDD-FINANCEIRO.md`)

Tesouraria estritamente isolada por igreja local, caixa próprio do Presbitério, transferências atômicas em duas pernas, orçamentos em `R$` e importação OFX/CSV.

### `[DB]` Schema e Plano de Contas Padrão
- [x] **F6.1** Validar as 8 tabelas financeiras (`financeiro_contas` com `saldo_inicial`, `financeiro_categorias`, `financeiro_centros_custos`, `financeiro_contato_categorias`, `financeiro_contatos`, `financeiro_transacoes` em `NUMERIC(15,2)`, `financeiro_orcamentos`, `financeiro_orcamento_linhas`) e seed de plano de contas padrão.

### `[BACK]` Repositórios, Serviços e API Financeira
- [x] **F6.2** Implementar repositórios financeiros com segregação estrita (`escopo = 'LOCAL' AND igreja_id = :tenantIgrejaId` ou caixa `PRESBITERIO` exclusivo do `ADMIN_GLOBAL`), cálculo de saldo considerando `saldo_inicial`, apuração `CAIXA` vs. `COMPETENCIA` e agregação consolidada das 13 igrejas.
- [x] **F6.3** Implementar `TransacaoService`, `TransferenciaService` (duas pernas atômicas via `transacao_par_id` e soft delete conjunto), `OrcamentoService`, `ImportacaoService` (parser OFX/CSV com detecção de duplicidade), 15 relatórios e vinculação com `agenda_evento_inscricoes`.
- [x] **F6.4** Criar `financeiro.schemas.ts` (Zod) e expor `/api/v1/financeiro/*` bloqueando `LIDER_CELULA` e `PROFESSOR_ENSINO` (`403`) e restringindo `MEMBRO` a `/transacoes/meus-comprovantes`.

### `[FRONT/PWA]` Telas Financeiras
- [x] **F6.5** Implementar `FinanceiroOverviewPage` (6 KPIs, saldo por conta, gráficos anual/mensal, visão consolidada das 13 igrejas para `ADMIN_GLOBAL`) e `MeusComprovantesPage` (para `MEMBRO`).
- [x] **F6.6** Implementar `TransacoesPage` (drawer de filtros, cards mobile, seleção em lote, modais de Receita/Despesa/Transferência/Importação OFX/CSV), `OrcamentosPage` (100% em `R$`), cadastros auxiliares, 15 relatórios e `FinanceiroHistoricoPage` (auditoria nativa).

### `[TEST]` Testes de Segurança e Contabilidade
- [x] **F6.7** Testar isolamento total entre caixas das 13 igrejas e do Presbitério, bloqueio `403` para `LIDER_CELULA`, atomicidade de transferências, exclusão de transferências dos totais de receita/despesa, cálculo com `saldo_inicial` e regimes `CAIXA` vs. `COMPETENCIA`.

---

## Fase 7: Dashboards & Métricas (`07-SDD-DASHBOARDS-PWA.md`)

Consolidação analítica cruzando `celula_reuniao_presencas` e `agenda_evento_inscricoes` (Assiduidade %, Ranking de Mais Presentes e Radar de Evasão), além da sincronização offline de chamadas de células.

### `[BACK]` Repositórios, Serviços e API Analytics + Sync
- [ ] **F7.1** Implementar `DashboardRepository` com queries otimizadas cruzando `celula_reuniao_presencas` e `agenda_evento_inscricoes` para Assiduidade (`%`), Ranking de Mais Presentes (desempate determinístico) e Radar de Evasão (Window Functions `>= 3` faltas consecutivas).
- [ ] **F7.2** Implementar `DashboardService` (resolução de períodos `30d | 60d | 90d | custom` até 366 dias, execução paralela `Promise.all`) e `CelulaSyncService` (processamento idempotente por `offline_local_id`).
- [ ] **F7.3** Criar `dashboard.schemas.ts` (Zod) e expor `GET /api/v1/dashboard/presbiterio`, `GET /api/v1/dashboard/igreja`, `GET /api/v1/dashboard/celula/:id` e `POST /api/v1/celulas/:id/reunioes/sync`.

### `[FRONT/PWA]` Dashboards por Perfil e Fila Offline de Células
- [ ] **F7.4** Implementar `offline-celula-db.ts` (object store `celula_chamadas_pendentes` no IndexedDB, disparo automático no evento `online` e atualização otimista da UI).
- [ ] **F7.5** Implementar `DashboardPresbiterioPage` (6 KPIs, comparativo das 13 igrejas com drill-down no `TenantSwitcher`, células em risco `21+` dias e transferências recentes), `DashboardIgrejaPage` e `DashboardCelulaPage` (botão WhatsApp no radar de evasão + CTA fixo `[+ Lançar Frequência Hoje]`).

### `[TEST]` Testes Analíticos e de Sincronização Offline
- [ ] **F7.6** Testar cálculo de Assiduidade (%) incluindo divisão por zero retornando `null`, ordenação do Ranking, detecção exata de 3 e 5 faltas consecutivas, idempotência de `/reunioes/sync` e bloqueios RBAC (`403`).

---

## Fase 8: Testes & Deploy

Validação ponta a ponta do sistema completo, auditoria de qualidade PWA/Mobile-First, empacotamento para produção e publicação segura.

### `[TEST]` Suíte E2E, Segurança Multi-Tenant e Auditoria PWA
- [ ] **F8.1** Executar suíte completa de testes backend (`npm run test:backend`) e validar cobertura dos fluxos críticos de ponta a ponta (visitante pela célula -> revisão local; transferência inter-igrejas; evento global -> pagamento -> QR Code offline; fechamento financeiro vs. consolidado).
- [ ] **F8.2** Executar auditoria **Lighthouse (PWA + Mobile + Acessibilidade)** validando instalabilidade do `manifest.webmanifest`, funcionamento offline via Service Worker (`sw.js`), ausência de overflow horizontal em `< 768px` e touch targets `>= 44px`.

### `[FRONT/PWA]` & `[BACK]` Build de Produção e Hardening
- [ ] **F8.3** Configurar `Dockerfile` multi-stage para `backend/` e `frontend/` (Nginx/CDN com HTTPS obrigatório para Service Worker), headers de segurança (`helmet`, CORS restrito ao domínio oficial) e compressão Gzip/Brotli.
- [ ] **F8.4** Configurar pipeline CI/CD (execução automática de `typecheck`, lint, testes de integração multi-tenant com PostgreSQL e build de produção) e rotina de backup automatizado do PostgreSQL.
- [ ] **F8.5** Executar deploy em ambiente de homologação/produção, rodar `migrate` + `seed_core` com credenciais definitivas, validar `GET /api/v1/health` e realizar smoke test com o `ADMIN_GLOBAL` alternando entre Visão Presbitério e as 13 igrejas locais.
