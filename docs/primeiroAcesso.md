# Plano de Implementação — Fluxo de Primeiro Acesso (`Lighthouse Sistema de Gestão Ministerial`)

> [!NOTE] Alinhamento Pós-Auditoria (`PR-07` — Migration `023` e `FE-12`)
> No hardening de segurança (`PR-07`), `POST /api/v1/auth/first-access` e `POST /api/v1/auth/forgot-password` passaram a gerar **tokens de uso único com expiração** na tabela `usuario_tokens_acesso` com envio Resend **fora** da transação SQL (sem sobrescrever senha ativa antes da confirmação do titular), `has_pending_first_access` foi removido do manifesto público (`SEC-22`) e o link `/primeiro-acesso` é exibido de forma estática na `LoginPage` sem depender de `localStorage` compartilhado (`FE-12`).

> **Status geral:** Concluído na `main` (Fases 1 a 5 + Hardening `PR-07`).
> **Regra de acompanhamento:** a cada tarefa ou fase concluída e validada, atualizar `- [ ]` para `- [x]` neste documento.

---

## 1. Contexto e Diagnóstico da Arquitetura Atual

A varredura do repositório e da documentação existente revelou os seguintes pontos reais de acoplamento para o fluxo de autenticação, provisionamento de usuários e troca obrigatória de senha:

### 1.1 Banco de Dados e Migrations
- Última migration existente: `backend/src/database/migrations/021_padronizar_email_master_gaaj.sql` (próxima será **`022_primeiro_acesso_usuarios.sql`**).
- Tabela `usuarios` definida em `backend/src/database/migrations/001_init_global_schema.sql`:
  - Já possui `id`, `pessoa_id`, `email_login`, `senha_hash`, `ativo`, `precisa_trocar_senha` (`BOOLEAN NOT NULL DEFAULT FALSE`), `ultimo_acesso`, `created_at`, `updated_at`.
  - `006_ajustes_login_resend_categorias.sql` adicionou `senha_redefinida_em TIMESTAMPTZ`.
  - `019_biometria_webauthn.sql` adicionou `biometria_habilitada`, `credencial_biometria_id`, `biometria_sign_count` e `versao_token`.
- **Lacuna identificada:** atualmente não existe uma coluna dedicada para distinguir se a conta ainda está pendente de **primeiro acesso** (`primeiro_acesso_concluido`) ou se já concluiu o onboarding inicial e apenas acionou recuperação de senha.

### 1.2 Backend (`auth`, `pessoas` e middlewares)
- **Módulo `auth` (`backend/src/modules/auth/`):**
  - `auth.routes.ts`: expõe `POST /login`, `POST /forgot-password`, `POST /change-password`, `POST /refresh`, `POST /logout`, `GET /me`, `POST /switch-context` e rotas `/biometria/*`.
  - `auth.service.ts`:
    - `forgotPassword()` usa `generateTemporaryPassword(14)` + `updatePasswordWithResetFlag()` + `getEmailService().sendTemporaryPasswordEmail(...)`, com resposta genérica `GENERIC_FORGOT_PASSWORD_MESSAGE`.
    - `changePassword()` valida `currentPassword`, gera novo hash `bcrypt` e chama `updatePasswordAndClearResetFlag()` (limpando `precisa_trocar_senha`, resetando biometria e incrementando `versao_token` quando aplicável).
    - `issueSessionForUsuario()`, `refresh()` e `getMe()` retornam o objeto `usuario` com `precisa_trocar_senha` / `mustChangePassword`.
  - `auth.repository.ts`: queries em `usuarios`, `usuario_papeis`, `papeis`, `celulas`, `celula_membros` e `igreja_designacoes`.
  - `auth.schemas.ts`: schemas Zod (`loginSchema`, `switchContextSchema`, `forgotPasswordSchema`, `changePasswordSchema` com mínimo de 8 caracteres e diferença da senha atual).
  - `forgot-password-rate-limit.ts`: rate limit em memória por IP e por e-mail para `POST /forgot-password`.
  - `resend-email.service.ts`: interface `EmailService` e implementação `ResendEmailService` com `sendTemporaryPasswordEmail`.
- **Provisionamento em `pessoas` (`backend/src/modules/pessoas/services/pessoa.service.ts`):**
  - `provisionUserAccessForPessoa()` é chamado na criação (`linha 389`) e na edição com concessão de acesso (`linha 613`).
  - Hoje insere `usuarios` com `precisa_trocar_senha = TRUE`, `senha_redefinida_em = NOW()`, usando `generateSecureTemporaryPassword(14)` quando `senhaInicial` não é informada, e envia `sendTemporaryPasswordEmail(...)`.
- **Middlewares (`backend/src/shared/middlewares/`):**
  - `auth.middleware.ts`: valida JWT e `versao_token`.
  - `tenant-guard.middleware.ts`: bloqueia com `403 PASSWORD_CHANGE_REQUIRED` qualquer rota fora de `/api/v1/auth/me`, `/api/v1/auth/change-password` e `/api/v1/auth/logout` enquanto `precisa_trocar_senha = TRUE`.

### 1.3 Frontend
- `frontend/src/App.tsx`: rotas públicas `/login`, `/esqueci-minha-senha`, `/cadastro/:slug`, e rota protegida `/alterar-senha-obrigatoria`. `ProtectedRoute` redireciona automaticamente para `/alterar-senha-obrigatoria` quando `mustChangePassword === true`.
- `frontend/src/contexts/AuthContext.tsx` e `frontend/src/types/auth.ts`: gerenciam sessão, `usuario`, `contextoAtivo`, `mustChangePassword` e `markPasswordChanged()`.
- `frontend/src/features/auth/LoginPage.tsx`: já consulta `GET /api/v1/public/manifest` para logo/nome e exibe link para `/esqueci-minha-senha`, além de login por biometria quando suportado.
- `frontend/src/features/auth/ForgotPasswordPage.tsx`: página dedicada ao fluxo de recuperação de senha.
- `frontend/src/features/auth/ForceChangePasswordPage.tsx`: tela de troca obrigatória de senha (chama `POST /api/v1/auth/change-password`).

### 1.4 O que permanece 100% intacto em "Esqueci minha senha"
- Endpoint `POST /api/v1/auth/forgot-password` e `forgotPasswordController`.
- Middleware `forgotPasswordRateLimit`.
- Gerador `generateTemporaryPassword(14)` (senha forte aleatória de 14 caracteres).
- Método `sendTemporaryPasswordEmail` em `resend-email.service.ts`.
- Rota e componente `frontend/src/features/auth/ForgotPasswordPage.tsx` (`/esqueci-minha-senha`).
- Regras e validações de `changePasswordSchema` (mínimo 8 caracteres, confirmação igual e diferente da senha atual).

---

## 2. Decisões Técnicas e Regras de Negócio

### 2.1 Formato da senha inicial amigável e única
- **Padrão:** `<GrupoSlug><Light|House><2 dígitos>`
  - `<GrupoSlug>`: slug normalizado do grupo principal ativo da pessoa.
  - `<Light|House>`: palavra temática sorteada aleatoriamente via `crypto.randomInt(2)`.
  - `<2 dígitos>`: número aleatório de `00` a `99` via `crypto.randomInt(100)` com `padStart(2, '0')`.
  - Exemplo: `Amplie1Light48`.
- **Mapeamento explícito dos 6 grupos:**
  | Nome do grupo | Slug |
  |---|---|
  | `Amplie I` | `Amplie1` |
  | `Amplie II` | `Amplie2` |
  | `Connect I` | `Connect1` |
  | `Connect II` | `Connect2` |
  | `Connect III` | `Connect3` |
  | `Only Way` | `OnlyWay` |
- **Grupos futuros:** normalização removendo acentos, convertendo algarismos romanos finais (`I`/`II`/`III`/`IV`/`V`) se aplicável e mantendo apenas caracteres alfanuméricos em PascalCase.
- **Fallback sem grupo:** **`Equipe`**.

### 2.2 Segurança no armazenamento e entrega
- Apenas o hash `bcrypt` (`saltRounds = 10`) é salvo em `usuarios.senha_hash`.
- A senha inicial **nunca** é persistida em texto puro em tabelas, `audit_logs`, respostas de listagem ou logs de produção.
- A entrega ocorre exclusivamente no momento da geração/liberação (e-mail dedicado via Resend e/ou retorno único efêmero caso acionado por rotina administrativa de liberação).
- Em `POST /api/v1/auth/first-access`, a solicitação:
  - Verifica se o usuário existe, está `ativo = TRUE` e possui `primeiro_acesso_concluido = FALSE`.
  - Invalida `versao_token` (`versao_token + 1`) e reseta eventual biometria vinculada.
  - Marca `precisa_trocar_senha = TRUE`, `senha_redefinida_em = NOW()` e `primeiro_acesso_solicitado_em = NOW()`.
  - Registra `audit_logs` com `acao = 'FIRST_ACCESS_REQUESTED'` (sem a senha!).
  - Retorna sempre a mesma mensagem genérica `200 OK` mesmo quando o e-mail não existe, está inativo ou já concluiu o primeiro acesso (prevenção estrita contra enumeração de e-mails).

### 2.3 Ciclo de vida e ocultação em 3 camadas (UX mobile/PWA sem vazar e-mails)
1. **Camada Banco / Servidor (fonte da verdade):**
   - Colunas em `usuarios`:
     - `primeiro_acesso_concluido BOOLEAN NOT NULL DEFAULT FALSE`
     - `primeiro_acesso_concluido_em TIMESTAMPTZ`
     - `primeiro_acesso_solicitado_em TIMESTAMPTZ`
   - Backfill seguro na migration `022`: contas já existentes com `precisa_trocar_senha = FALSE OR ultimo_acesso IS NOT NULL` recebem `primeiro_acesso_concluido = TRUE` e `primeiro_acesso_concluido_em = COALESCE(ultimo_acesso, updated_at, NOW())`.
   - Ao concluir `POST /api/v1/auth/change-password`, `updatePasswordAndClearResetFlag()` marca `primeiro_acesso_concluido = TRUE` e `primeiro_acesso_concluido_em = COALESCE(primeiro_acesso_concluido_em, NOW())`.
   - Depois de concluído, `POST /api/v1/auth/first-access` recusa silenciosamente (sem enviar e-mail e sem alterar senha), mantendo apenas **"Esqueci minha senha"** funcional.
2. **Camada Institucional Agregada (`GET /api/v1/public/manifest`):**
   - Retorna campo booleano agregado `has_pending_first_access` calculado por `EXISTS (SELECT 1 FROM usuarios u INNER JOIN pessoas p ON p.id = u.pessoa_id WHERE u.ativo = TRUE AND u.primeiro_acesso_concluido = FALSE AND p.deleted_at IS NULL)` apoiado em índice parcial.
   - Não expõe nomes, IDs ou e-mails. Quando não houver mais contas pendentes, o link **"Primeiro acesso"** deixa de ser exibido globalmente na tela de login.
3. **Camada Dispositivo Mobile/PWA (`localStorage` não-sensível):**
   - Flag local `lighthouse_first_access_done = '1'` gravada após login com `primeiro_acesso_concluido === true` ou após conclusão da troca obrigatória em `ForceChangePasswordPage`.
   - Oculta o link **"Primeiro acesso"** naquele aparelho para quem já ativou a conta, reduzindo ruído visual no mobile/PWA sem revelar estado de outros e-mails.

---

## 3. Plano de Implementação em Fases e Tarefas

### Fase 1 — Banco de Dados e Migration (`022_primeiro_acesso_usuarios.sql`)
- [x] **T1.1:** Criar `backend/src/database/migrations/022_primeiro_acesso_usuarios.sql` (idempotente) adicionando `primeiro_acesso_concluido BOOLEAN NOT NULL DEFAULT FALSE`, `primeiro_acesso_concluido_em TIMESTAMPTZ`, `primeiro_acesso_solicitado_em TIMESTAMPTZ`, executando backfill seguro para contas existentes (`precisa_trocar_senha = FALSE OR ultimo_acesso IS NOT NULL`) e criando o índice parcial `idx_usuarios_primeiro_acesso_pendente`.
- [x] **T1.2:** Atualizar `docs/00-DB-SCHEMA-GLOBAL.md` documentando as 3 novas colunas e o índice parcial na tabela `usuarios`.
- [x] **T1.3:** Validar `npm run db:migrate` e reexecução idempotente no ambiente `dev`.

### Fase 2 — Gerador de Senha Inicial, Serviço de E-mail e Provisionamento
- [x] **T2.1:** Criar `backend/src/modules/auth/first-access-password.ts` com `resolveGroupSlug(groupName)` (mapeamento exato dos 6 grupos, normalização segura para grupos futuros e fallback `Equipe`) e `generateFirstAccessPassword(groupName)` usando `crypto.randomInt`.
- [x] **T2.2:** Adicionar `sendFirstAccessPasswordEmail(...)` em `backend/src/modules/auth/resend-email.service.ts` com copy e assunto específicos de Primeiro Acesso, mantendo `sendTemporaryPasswordEmail` 100% intacto para recuperação de senha.
- [x] **T2.3:** Atualizar `provisionUserAccessForPessoa()` em `backend/src/modules/pessoas/services/pessoa.service.ts` para:
  - Gravar `primeiro_acesso_concluido = FALSE` em novos acessos.
  - Resolver o grupo principal da pessoa (via `celulaId` quando informado, senão fallback `Equipe`).
  - Gerar senha inicial amigável via `generateFirstAccessPassword` quando `senhaInicial` não for fornecida, persistindo apenas o hash `bcrypt` e enviando `sendFirstAccessPasswordEmail`.

### Fase 3 — Backend Auth: Endpoint Dedicado, Conclusão e Manifesto
- [x] **T3.1:** Criar `backend/src/modules/auth/first-access-rate-limit.ts` isolado (por IP e por e-mail), sem alterar `forgot-password-rate-limit.ts`.
- [x] **T3.2:** Adicionar `firstAccessSchema`, `updatePasswordForFirstAccess()`, `firstAccess()` (`audit_logs` com `FIRST_ACCESS_REQUESTED`, rollback em falha do Resend, resposta genérica `200 OK` anti-enumeração), `firstAccessController` e rota `POST /api/v1/auth/first-access` em `auth.schemas.ts`, `auth.repository.ts`, `auth.service.ts`, `auth.controller.ts` e `auth.routes.ts`.
- [x] **T3.3:** Atualizar `updatePasswordAndClearResetFlag()` em `auth.repository.ts` para marcar `primeiro_acesso_concluido = TRUE` e `primeiro_acesso_concluido_em = COALESCE(primeiro_acesso_concluido_em, NOW())`, e expor `primeiro_acesso_concluido` no objeto `usuario` retornado em `/login`, `/refresh` e `/me`.
- [x] **T3.4:** Atualizar o handler público `GET /api/v1/public/manifest` para retornar `has_pending_first_access: boolean` usando consulta agregada `EXISTS` (sem expor dados pessoais).

### Fase 4 — Frontend: Primeiro Acesso, Login Mobile/PWA e Troca Obrigatória
- [x] **T4.1:** Criar `frontend/src/features/auth/PrimeiroAcessoPage.tsx` e registrar a rota pública `/primeiro-acesso` em `frontend/src/App.tsx`.
- [x] **T4.2:** Atualizar `frontend/src/types/auth.ts` e `frontend/src/contexts/AuthContext.tsx` para propagar `primeiro_acesso_concluido` e gravar a flag local não-sensível `lighthouse_first_access_done = '1'` ao concluir login de conta já ativada ou ao concluir a troca obrigatória em `markPasswordChanged()`.
- [x] **T4.3:** Atualizar `frontend/src/features/auth/LoginPage.tsx` para exibir o link **"Primeiro acesso"** (`/primeiro-acesso`) apenas quando `manifest?.has_pending_first_access !== false` e a flag local do dispositivo não estiver ativa, preservando **"Esqueci minha senha"** (`/esqueci-minha-senha`) intacto e acessível em mobile/PWA.
- [x] **T4.4:** Ajustar `frontend/src/features/auth/ForceChangePasswordPage.tsx` para exibir copy contextual quando `usuario?.primeiro_acesso_concluido === false` vs. recuperação de senha, mantendo o envio para `POST /api/v1/auth/change-password`.

### Fase 5 — Testes Automatizados, Validação e Documentação
- [x] **T5.1:** Criar `backend/tests/core/primeiro-acesso.spec.ts` cobrindo:
  - Mapeamento dos 6 grupos (`Amplie1`, `Amplie2`, `Connect1`, `Connect2`, `Connect3`, `OnlyWay`) e fallback `Equipe`.
  - Formato `<Slug><Light|House><2 dígitos>` e ausência de senha em texto puro no banco/`audit_logs`.
  - `POST /api/v1/auth/first-access`: conta pendente (`200` + e-mail disparado + hash atualizado + `FIRST_ACCESS_REQUESTED`), conta já concluída (`200` genérico sem alterar senha nem enviar e-mail), e-mail inexistente (`200` genérico) e rate limit `429`.
  - Conclusão via `POST /api/v1/auth/change-password` gravando `primeiro_acesso_concluido = TRUE` e bloqueando novo uso de `/first-access`.
  - Integridade total de `POST /api/v1/auth/forgot-password` e isolamento multi-tenant (`igreja_id`).
- [x] **T5.2:** Criar `frontend/src/features/__tests__/primeiro-acesso.spec.tsx` cobrindo exibição/ocultação de **"Primeiro acesso"** em `LoginPage`, submissão de `PrimeiroAcessoPage` e copy contextual em `ForceChangePasswordPage`.
- [x] **T5.3:** Executar `npm run typecheck`, `npm run test:backend`, `NODE_ENV=test npm --workspace=frontend test -- --run`, builds de backend e frontend, atualizar `docs/00-SDD-CORE-ARQUITETURA.md` e marcar todos os itens `- [x]` em `docs/primeiroAcesso.md`.

---

## 4. Riscos, Trade-offs e Critérios de Aceite

### 4.1 Riscos e Mitigações
- **Enumeração de e-mails:** mitigada com resposta idêntica (`200 OK` + mensagem genérica) em `POST /api/v1/auth/first-access` para e-mail inexistente, usuário inativo ou conta com primeiro acesso já concluído, além de rate limit isolado.
- **Colisão semântica com "Esqueci minha senha":** endpoints, rate limiters, geradores de senha, templates de e-mail e páginas permanecem totalmente separados.
- **Entropia menor da senha amigável:** aceitável exclusivamente por ser **provisória de uso único**, com `precisa_trocar_senha = TRUE` imposto pelo `tenantGuard` (`403 PASSWORD_CHANGE_REQUIRED`), forçando troca imediata para senha pessoal de mínimo 8 caracteres.
- **Cache PWA / Service Worker em `/api/v1/public/manifest`:** a opção pode demorar um ciclo de revalidação caso algum cliente mantenha resposta antiga; a checagem real continua sendo sempre no backend (`primeiro_acesso_concluido`).
- **Backfill de contas antigas:** contas já ativas com `precisa_trocar_senha = FALSE OR ultimo_acesso IS NOT NULL` são marcadas como `primeiro_acesso_concluido = TRUE` para não reabrir o fluxo indevidamente.

### 4.2 Critérios de Aceite
- Contas recém-provisionadas nascem com `primeiro_acesso_concluido = FALSE` e `precisa_trocar_senha = TRUE`.
- A senha inicial gerada segue `<GrupoSlug><Light|House><00..99>` usando o mapeamento dos 6 grupos e fallback `Equipe`, armazenada apenas como hash `bcrypt`.
- Após concluir a troca obrigatória em `/alterar-senha-obrigatoria`, `primeiro_acesso_concluido` passa a `TRUE`, impedindo novo uso de `POST /api/v1/auth/first-access`.
- A tela de login oculta **"Primeiro acesso"** quando o dispositivo já concluiu o acesso ou quando `has_pending_first_access === false`, mantendo **"Esqueci minha senha"** 100% funcional e inalterado.
- `npm run typecheck`, suíte backend, suíte frontend e builds de backend/frontend passam com 0 erros.
