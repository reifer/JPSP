# Plano de Melhorias e Auditoria Técnica — Sistema Lighthouse (`Sistema JPSP`)

**Ambiente alvo:** Local (`http://localhost:5173` + backend local)  
**Diretrizes:** Preservar isolamento multi-tenant (`igreja_id`), RBAC (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`, `MEMBRO`), auditoria (`audit_logs`) e contratos técnicos internos (`celula_id`, tabelas SQL, endpoints `/api/v1/celulas`).

---

## 1. Diagnóstico Consolidado dos 6 Pontos Auditados

### Ponto 1 — Login por Biometria (WebAuthn) sem exigir digitar o e-mail (`Parcial`)
- **Onde está:** `frontend/src/features/auth/LoginPage.tsx` (linhas 62–64), `frontend/src/lib/webauthn.ts`, `backend/src/modules/auth/biometria.schemas.ts` e `backend/src/modules/auth/biometria.service.ts`.
- **Causa raiz:**
  1. Na `LoginPage.tsx`, `podeUsarBiometria` exige `Boolean(biometriaLocal) || Boolean(email.trim())`. Se o `localStorage` estiver vazio (primeiro acesso neste navegador ou após limpeza/troca de senha), o botão **Entrar com Digital / Biometria** fica oculto até o usuário digitar o e-mail.
  2. No backend, `biometriaDesafioSchema` (`finalidade: 'autenticacao'`) e `biometriaVerificarSchema` exigem `email` obrigatório, impedindo autenticação por *Discoverable Credential* (Passkey residente).
- **Comparação de soluções:**
  - `localStorage['lighthouse_biometria_dispositivo']`: já implementado, útil como atalho no mesmo navegador, mas não funciona em outro navegador/perfil ou após limpar dados.
  - **Passkey Discoverable (`residentKey: 'required'`, `allowCredentials: []`):** o navegador/autenticador lista ou seleciona a Passkey do domínio `WEBAUTHN_RP_ID`, retorna `assertion.id` (`credencial_id`) e o backend localiza o usuário por `credencial_biometria_id` (prefixo antes do `.`). **Recomendação:** suportar *Discoverable Credentials* no backend/frontend mantendo `localStorage` como complemento.

### Ponto 2 — Botão flutuante `+ Lançar Frequência Hoje` (`Pendente`)
- **Onde está:** `frontend/src/features/dashboard/DashboardCelulaPage.tsx` (linhas 204–214 para o botão fixo no canto inferior direito e linhas 216–274 para o modal legado `chamadaOpen`).
- **Diagnóstico:** O modal legado de `DashboardCelulaPage.tsx` não possui os 14 campos obrigatórios de avaliação da reunião (migration `016`), enquanto o fluxo oficial e completo já existe em `CelulaDetailPage.tsx` → `CelulaChamadaDrawer.tsx`.
- **Ação:** Remover o botão flutuante, o modal legado e os estados/imports não utilizados em `DashboardCelulaPage.tsx`.

### Ponto 3 — Padronização de Nomenclatura: "Célula / Células" → "Grupo / Grupos" no Frontend (`Pendente`)
- **Diagnóstico:** Foram mapeadas **47 ocorrências visíveis** em **16 arquivos** de `frontend/src/`:
  - Navegação e tema: `Sidebar.tsx`, `BottomNav.tsx`, `TenantThemeContext.tsx`
  - Grupos: `CelulasLayout.tsx`, `CelulasListPage.tsx`, `CelulaFormPage.tsx`, `CelulaDetailPage.tsx`
  - Dashboards: `DashboardCelulaPage.tsx`, `DashboardIgrejaPage.tsx`, `DashboardPresbiterioPage.tsx`, `DashboardRouterPage.tsx`
  - Pessoas / Ensino / Core: `PessoaDetailPage.tsx`, `PessoaFormPage.tsx`, `TransferirCelulaModal.tsx`, `IgrejasAdminPage.tsx`, `AcompanhamentosPage.tsx`
- **Regra de segurança:** Alterar **apenas textos visíveis na UI** (menus, títulos, labels, placeholders, tooltips, mensagens vazias). **Preservar intactos** `celula_id`, `LIDER_CELULA`, rotas `/celulas`, endpoints `/api/v1/celulas` e nomes de tabelas/colunas SQL.

### Ponto 4 — RBAC e Escopo de Visibilidade de Grupos para `LIDER_CELULA` (`Pendente` — Bug Confirmado)
- **Causa raiz no Backend:** Em `backend/src/modules/grupos/services/celula.service.ts` (linha 68), `listCelulas` envia `restrictToAllowedCelulas: false` hardcoded, fazendo com que usuários apenas com `LIDER_CELULA` (sem `ADMIN_LOCAL` nem `ADMIN_GLOBAL`) visualizem todos os grupos da igreja (ex.: `Amplie I` e `Connect I`).
- **Causa raiz no Frontend:** Em `frontend/src/features/grupos/CelulasListPage.tsx` (linhas 53–56), `canCreate` inclui `LIDER_CELULA`, exibindo o botão `+ Nova Célula` indevidamente.
- **Solução:** Passar `restrictToAllowedCelulas: isLiderOnly(req)` em `listCelulas` (mantendo `ADMIN_LOCAL` vendo todos os grupos da própria igreja) e restringir criação de novos grupos na UI para `ADMIN_GLOBAL` e `ADMIN_LOCAL`.

### Ponto 5 — Limite de Caracteres dos Campos de Avaliação da Reunião (`Parcial` — Divergência Frontend/Backend)
| Campo | Banco (`016_reunioes_avaliacoes_e_observacoes.sql`) | Backend Zod (`celula.schemas.ts`) | Frontend (`CelulaChamadaDrawer.tsx`) | Status / Ajuste |
| --- | --- | --- | --- | --- |
| `Recepção`, `Quebra-gelo`, `Música`, `Mensagem`, `Comunhão` (descrições) | `TEXT` (sem limite fixo) | `string().trim().min(1).max(2000)` obrigatório | `<input>` sem `maxLength` | Adicionar `maxLength={2000}` e indicador na UI |
| `Observações` | `TEXT` (sem limite fixo) | `string().trim().min(1).max(2000)` obrigatório | `<textarea>` sem `maxLength` | Adicionar `maxLength={2000}` e indicador na UI |
| `Nota Recepção`, `Nota Quebra-gelo`, `Nota Música`, `Nota Mensagem`, `Nota Comunhão` | `SMALLINT CHECK (0..10)` | `int().min(0).max(10)` obrigatório | `type="number" min={0} max={10} step={1}` | Alinhado |
| `Avaliação do Grupo`, `Avaliação do Líder`, `Nota Geral` | `SMALLINT CHECK (0..10)` | `int().min(0).max(10)` obrigatório | `type="number" min={0} max={10} step={1}` | Alinhado |

### Ponto 6 — Diagnóstico da Funcionalidade de Notificações (`Parcial`)
- **O que já existe e funciona ponta a ponta:**
  - **Banco (`003_init_notificacoes_schema.sql`):** tabelas `push_subscriptions` e `notificacoes` com enum `tipo_notificacao_enum` (`NOVO_ESTUDO`, `ANIVERSARIANTE_DIA`, `RELATORIO_CELULA`, `NOVO_EVENTO_GLOBAL`, `SISTEMA`).
  - **Backend (`backend/src/modules/notificacoes/`):** `notification.service.ts` com deduplicação, regra de não auto-notificação, higienização automática de subscriptions expiradas (`404`/`410`), e 4 gatilhos ativos (`estudo.service.ts`, `aniversariantes.cron.ts` às 08h00, `celula-reuniao.service.ts`/`celula-sync.service.ts`, `evento.service.ts`), além de rotas `/api/v1/notificacoes/*` (VAPID public key, subscribe/unsubscribe, listar, marcar como lida).
  - **Frontend:** `NotificationBell.tsx` no header (polling a cada 60s, contador de não lidas, marcar como lida, botão **Ativar Notificações no Celular**) e listeners `push`/`notificationclick` em `frontend/src/sw.ts`.
- **O que falta implementar (aguardando definição de requisitos):**
  - Envio **manual/avulso** de comunicados pela liderança/administração (ex.: `POST /api/v1/notificacoes/enviar`).
  - Preferências de notificação por usuário (opt-in/opt-out por tipo ou canal).
  - Canal de **e-mail** integrado ao `NotificationService` via `Resend`.
  - Tela dedicada de gestão de dispositivos push / histórico completo e entrega em tempo real (SSE/WebSocket).

---

## 2. Plano de Execução (Fases e Tarefas)

### Fase 1 — RBAC e Escopo de Visibilidade de Grupos para Líderes
- [x] **T1.1:** Em `backend/src/modules/grupos/services/celula.service.ts`, alterar `listCelulas` para `restrictToAllowedCelulas: isLiderOnly(req)` (mantendo `ADMIN_LOCAL` com visão total da sua igreja).
- [x] **T1.2:** Em `frontend/src/features/grupos/CelulasListPage.tsx`, restringir `canCreate` para `ADMIN_GLOBAL` e `ADMIN_LOCAL` (ocultando `+ Nova Célula` para `LIDER_CELULA` puro).
- [x] **T1.3:** Adicionar/atualizar testes de backend garantindo que `LIDER_CELULA` lista apenas os grupos que lidera e que `ADMIN_LOCAL` continua listando todos os grupos da igreja.

### Fase 2 — Remoção do Botão Flutuante `+ Lançar Frequência Hoje`
- [x] **T2.1:** Em `frontend/src/features/dashboard/DashboardCelulaPage.tsx`, remover o botão fixo `+ Lançar Frequência Hoje`, o modal legado `chamadaOpen` e estados/handlers/imports não utilizados (`handleSalvarChamada`, `membrosQuery`, `chamadaOpen`, `tema`, `visitantes`, `presencasMap`, `Plus`).
- [x] **T2.2:** Validar `npm run typecheck` e testes do frontend.

### Fase 3 — Login por Biometria (WebAuthn) sem Exigir Digitar E-mail
- [x] **T3.1:** Em `backend/src/modules/auth/biometria.schemas.ts` e `biometria.service.ts`, tornar `email` opcional em `/desafio` (`finalidade: 'autenticacao'`) e `/verificar`, permitindo localizar o usuário por `credencial_id` (`WHERE credencial_biometria_id = $1 OR credencial_biometria_id LIKE $1 || '.%'`).
- [x] **T3.2:** Em `frontend/src/lib/webauthn.ts`, configurar `residentKey: 'preferred'`/`'required'` no `create` e `allowCredentials: []` quando `credencial_permitida_id` for `null` no `get`.
- [x] **T3.3:** Em `frontend/src/features/auth/LoginPage.tsx` e `AuthContext.tsx`, exibir o botão **Entrar com Digital / Biometria** sempre que `isWebAuthnSuportado() || isModoBiometriaDevFrontend()` (mesmo sem e-mail digitado ou `localStorage` preenchido), mantendo fallback imediato para e-mail e senha.
- [x] **T3.4:** Atualizar testes em `backend/tests/core/biometria-pwa-fase1.spec.ts` e `frontend/src/features/__tests__/ajustes-a6.spec.tsx`.

### Fase 4 — Alinhamento dos Campos de Avaliação da Reunião
- [x] **T4.1:** Em `frontend/src/features/grupos/CelulaChamadaDrawer.tsx`, adicionar `maxLength={2000}` nos 5 `<input>` de avaliação (`Recepção`, `Quebra-gelo`, `Música`, `Mensagem`, `Comunhão`) e no `<textarea>` de `Observações`, com contador discreto de caracteres (`{val.length}/2000`).
- [x] **T4.2:** Atualizar/validar testes em `frontend/src/features/__tests__/fase4-parte1-estudos.spec.tsx`.

### Fase 5 — Padronização de Nomenclatura: "Célula / Células" → "Grupo / Grupos" na UI
- [x] **T5.1:** Substituir os textos visíveis de UI nos 16 arquivos mapeados de `frontend/src/` (mantendo intactos `celula_id`, `LIDER_CELULA`, rotas `/celulas` e contratos da API).
- [x] **T5.2:** Atualizar eventuais asserções de texto nos testes de `frontend/src/features/__tests__/*.spec.tsx`.

### Fase 6 — Notificações via Web Push (Chaves VAPID)

#### Diagnóstico Técnico do Estado Atual
- **Chaves VAPID & `web-push`:** `VAPID_PUBLIC_KEY` (87 chars) e `VAPID_PRIVATE_KEY` (43 chars) já estão configuradas com chaves reais no `.env` local. `NotificationService` (`backend/src/modules/notificacoes/services/notification.service.ts`) inicializa `webpush.setVapidDetails(...)` e desativa `push_subscriptions` quando recebe HTTP `404`/`410`. *(Nota: linha 110 tem guarda `!this.vapidConfigured && this.pushSender === undefined` que nunca é verdadeira porque `this.pushSender` tem fallback padrão).*
- **Frontend & Service Worker:** `frontend/src/lib/push-notifications.ts`, `NotificationBell.tsx` e `frontend/src/sw.ts` (listeners `push` e `notificationclick` com `/icons/icon-192x192.png`) já estão funcionais.
- **Lacunas identificadas:**
  1. **Ensino (10h–13h BRT + leitura):** não existe tabela `ensino_estudo_leituras`, nem endpoint/botão "Marcar como lido", nem cron diário na janela `10:00`–`13:00` (`America/Sao_Paulo`) direcionado aos líderes dos grupos vinculados em `ensino_estudo_grupos`.
  2. **Reunião finalizada → `ADMIN_GLOBAL`:** `atualizarReuniao` (`PATCH`, usado ao finalizar reuniões preparadas por estudos) não dispara notificação; `notificarRelatorioCelulaPreenchido` envia `dataReuniao` em `YYYY-MM-DD` sem formatar `DD/MM/YYYY` e usa texto legado `"Célula"`; falta `relatorio_notificado_em` para disparo único na finalização.
  3. **Reunião pendente → líder:** inexistente (falta `RELATORIO_PENDENTE` no enum, cron anti-spam e consulta de reuniões ocorridas sem fechamento).
  4. **Aniversariante do dia:** `aniversariantes.cron.ts` já roda às `08:00` BRT, mas extrai `dia`/`mes` pelo fuso do processo em vez de `America/Sao_Paulo` explícito e não tem trava de idempotência diária.
  5. **Extensões (Agenda & Cuidado Pastoral):** `evento.service.ts` notifica apenas criação de evento global (sem alteração/lembrete próximo) e `celula-health.cron.ts` já calcula `alerta21Dias` e `evasao3Faltas`, mas não dispara notificações.

#### Subfase 6.1 — Base, Migration `020` e Hardening do `NotificationService`
- [x] **T6.1.1:** Criar migration `backend/src/database/migrations/020_notificacoes_estudos_leitura_e_reunioes.sql` adicionando `RELATORIO_PENDENTE`, `LEMBRETE_EVENTO`, `ALERTA_EVASAO` e `GRUPO_SEM_REUNIAO` ao `tipo_notificacao_enum`; criar tabela `ensino_estudo_leituras (id, estudo_id, usuario_id, lido_em, ultimo_lembrete_em, UNIQUE (estudo_id, usuario_id))`; adicionar `relatorio_notificado_em TIMESTAMPTZ` e `ultimo_lembrete_pendente_em TIMESTAMPTZ` em `celula_reunioes`.
- [x] **T6.1.2:** Corrigir guarda de `vapidConfigured` em `notification.service.ts`, padronizar textos para "Grupo" e adicionar helpers puros para data atual em `America/Sao_Paulo` e formatação `YYYY-MM-DD` → `DD/MM/YYYY` (sem deslocamento D-1).

#### Subfase 6.2 — Ensino: Notificação Diária (10h–13h BRT) até Marcar como Lido
- [x] **T6.2.1:** Em `estudo.service.ts` e `notificacao.repository.ts`, direcionar notificação de novo estudo prioritariamente aos líderes dos grupos vinculados em `ensino_estudo_grupos` (com fallback para o escopo quando sem grupos específicos).
- [x] **T6.2.2:** Criar endpoint `POST /api/v1/ensino/estudos/:id/marcar-lido` e retornar `lido_pelo_usuario: boolean` na listagem/detalhe de estudos (`estudo.repository.ts`, `ensino.routes.ts`).
- [x] **T6.2.3:** Criar cron job `backend/src/modules/ensino/jobs/estudos-nao-lidos.cron.ts` (janela `10:00`–`13:00` `America/Sao_Paulo`, máx. 1 push/dia por `(estudo_id, usuario_id)` enquanto `lido_em IS NULL`) e registrar em `backend/src/server.ts`.
- [x] **T6.2.4:** Em `frontend/src/features/ensino/EstudosPage.tsx`, adicionar botão **"Marcar como lido"** / badge **"Lido"** no modal de visualização do estudo.

#### Subfase 6.3 — Reuniões: Relatório Finalizado (`ADMIN_GLOBAL`) e Relatório Pendente (Líder)
- [x] **T6.3.1:** Em `celula-reuniao.service.ts`, disparar notificação ao `ADMIN_GLOBAL` (e `ADMIN_LOCAL`) tanto em `criarReuniao` quanto em `atualizarReuniao` quando o relatório for finalizado (`nota_geral IS NOT NULL` e `relatorio_notificado_em IS NULL`), com mensagem `"O grupo <nome> enviou o relatório da reunião do dia DD/MM/YYYY."` e gravação atômica de `relatorio_notificado_em = NOW()`.
- [x] **T6.3.2:** Criar cron job `backend/src/modules/grupos/jobs/reunioes-pendentes.cron.ts` (diário às `11:00` `America/Sao_Paulo`) identificando reuniões com `data_reuniao <= hoje_brt` e `nota_geral IS NULL`, notificando os líderes do grupo com deduplicação diária (`ultimo_lembrete_pendente_em`), e registrar em `backend/src/server.ts`.

#### Subfase 6.4 — Pessoas: Aniversariantes do Dia (`America/Sao_Paulo`)
- [x] **T6.4.1:** Ajustar `backend/src/modules/pessoas/jobs/aniversariantes.cron.ts` para extrair `dia`/`mes` explicitamente no fuso `America/Sao_Paulo` e garantir idempotência diária (sem duplicar envio no mesmo dia).

#### Subfase 6.5 *(Opcional / Extensão)* — Agenda & Cuidado Pastoral
- [x] **T6.5.1:** Em `evento.service.ts` + novo cron `agenda-lembretes.cron.ts`, notificar alterações relevantes de evento (data/local/status) e lembrete na véspera/dia do evento.
- [x] **T6.5.2:** Em `celula-health.cron.ts`, disparar notificações semanais deduplicadas para `alerta21Dias` (grupo sem reunião) e `evasao3Faltas` (radar de evasão) aos líderes e `ADMIN_LOCAL`.

#### Subfase 6.6 — Testes Automatizados e Validação Prática Local
- [x] **T6.6.1:** Criar suíte backend (`backend/tests/notificacoes/fase6-webpush.spec.ts`) validando janela 10h–13h + marcação de lido, relatório finalizado (`POST` e `PATCH`, sem D-1), relatório pendente anti-spam e aniversariante em `America/Sao_Paulo`.
- [x] **T6.6.2:** Rodar `npm run typecheck`, `npm run test:backend`, `npm --workspace=frontend run test`, `npm run build:backend`, `npm run build:frontend` e validar Web Push localmente em `http://localhost:5173`.

---

## 3. Critérios de Validação
Ao final de cada fase:
1. `npm run typecheck` (`0` erros)
2. `npm run test:backend` (`100%` aprovado)
3. `npm --workspace=frontend run test` (`100%` aprovado)
4. `npm run build:frontend` (`0` erros)
5. Conferência visual em `http://localhost:5173`.
