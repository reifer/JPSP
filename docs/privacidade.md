# Especificação e Plano de Execução — Stealth Gate (Tela Temporária de Privacidade em DEV/HOM)

> [!NOTE] Alinhamento Pós-Auditoria (`PR-13` — `SEC-10` / `FE-12`)
> No `PR-13`, o Stealth Gate passou a atuar também em **runtime no backend** (`STEALTH_GATE_ENABLED=true` emitindo `X-Robots-Tag: noindex, nofollow` e `/robots.txt` com `Disallow: /`), em conjunto com `VITE_STEALTH_GATE_ENABLED=true` no build do CI (injetando `<meta name="robots" content="noindex, nofollow">` em `index.html`).

## 1. Visão Geral e Objetivo

Este documento especifica a implementação de uma **tela temporária de bloqueio / pré-login (`Stealth Gate`)** destinada exclusivamente aos ambientes de **Desenvolvimento (`DEV`)** e **Homologação (`HOM`)**, com desativação imediata por *Feature Flag* e remoção limpa para **Produção (`PRD`)**.

### Princípios Obrigatórios
- **Reaproveitamento 100% das credenciais existentes:** A tela utilizará exclusivamente o login (`usuarios.email_login`) e a senha (`usuarios.senha_hash`) já cadastrados no banco PostgreSQL do sistema, passando pelo fluxo oficial `POST /api/v1/auth/login` e `POST /api/v1/auth/refresh`.
- **Zero credenciais paralelas ou hardcoded:** Não haverá cadastro público, criação de conta, senha mestra ou credencial fixa em código. Somente usuários ativos já existentes na base conseguem autenticar e ultrapassar a barreira.
- **Tela limpa e isolada:** Fundo neutro/branco, sem menus laterais, barras de navegação, rodapés, links institucionais ou exposição de módulos/rotas internas.
- **Conteúdo exato na tela:** Logo do projeto centralizada, o texto exato `Sistema Lighthouse sendo construído. Aguardem!` e um formulário mínimo de e-mail + senha + botão de entrar.
- **Pós-login normal:** Ao autenticar com sucesso, o usuário entra normalmente na aplicação com seu contexto multi-tenant (`igreja_id`) e seus papéis (`usuario_papeis`), incluindo o fluxo obrigatório `/alterar-senha-obrigatoria` caso `precisa_trocar_senha = true`.
- **Blindagem contra vazamento de identidade:** Qualquer rota acessada sem sessão válida em DEV/HOM deve cair nesta tela, sem vazar o nome oficial do sistema (`Sistema Jovens PSP`) em `<title>`, meta tags, manifest PWA ou endpoints públicos.

---

## 2. Diagnóstico da Codebase Atual (Mapa de Arquivos Inspecionados)

1. **Rotas no Frontend (`frontend/src/App.tsx`):**
   - **Rotas públicas atuais:** `/login` (`LoginPage`), `/esqueci-minha-senha` (`ForgotPasswordPage`) e `/cadastro/:slug` (`AutocadastroPublicoPage`).
   - **Rotas privadas atuais:** `/alterar-senha-obrigatoria` (`ForceChangePasswordPage`) e `/` (`AppShell` + 6 módulos) protegidas por `ProtectedRoute`.
   - **Lacuna:** Não há rota catch-all (`*`), e as rotas públicas atuais expõem o nome oficial ou permitem autocadastro sem autenticação.

2. **Fluxo de Autenticação (`frontend/src/contexts/AuthContext.tsx`, `frontend/src/lib/api-client.ts`, `backend/src/modules/auth/auth.routes.ts`):**
   - Na inicialização, `AuthProvider` executa `POST /api/v1/auth/refresh` usando cookie HttpOnly (`credentials: 'include'`).
   - `login(email_login, senha)` envia `POST /api/v1/auth/login`, recebe `access_token` (mantido apenas em memória em `api-client.ts`), `usuario`, `presbiterio`, `celulas_lideradas` e `contextos_disponiveis`, configurando `X-Context-Modo` e `X-Context-Igreja-Id`.
   - `logout()` chama `POST /api/v1/auth/logout`, limpa memória e invalida o `queryClient`.

3. **Logo e Assets (`frontend/public/`, `frontend/src/components/layout/AppShell.tsx`):**
   - `frontend/public/` contém `favicon.ico`, `apple-touch-icon.png` e `icons/icon-*.png`.
   - `AppShell.tsx` exibe `headerLogoUrl` vindo do branding dinâmico do tenant/presbitério (disponível apenas após login). Por isso, o `Stealth Gate` deve possuir componente/asset próprio e isolado para a logo.

4. **Pontos de Vazamento de Metadados / Nome Oficial:**
   - `frontend/index.html`: `<title>Sistema Jovens PSP</title>` e `<meta name="theme-color" content="#1E3A8A" />`.
   - `frontend/vite.config.ts`: `VitePWA` manifest com `name: 'Sistema Jovens PSP'`, `short_name: 'Jovens PSP'` e `description: 'Gestão Integrada da Juventude do Presbitério'`.
   - `frontend/src/contexts/TenantThemeContext.tsx`: `useEffect` que define `document.title = headerTitle` (padrão `'Sistema Jovens PSP'`) mesmo antes da autenticação.
   - `backend/src/app.ts`: `GET /api/v1/health` retorna `service: 'sistema-jovens-psp-api'`, e os routers `/api/v1/public` (`publicCoreRouter`, `publicPessoasRouter`, `publicAgendaRouter`) expõem dados públicos sem login.

5. **Configuração de Variáveis de Ambiente (`backend/src/config/env.ts`, `.env.example`, `frontend/src/vite-env.d.ts`):**
   - Backend valida variáveis via Zod em `backend/src/config/env.ts`.
   - Frontend consome `import.meta.env.VITE_*` via Vite.

---

## 3. Arquitetura da Solução

### Feature Flags (Default Seguro = `false`)
- **Frontend:** `VITE_STEALTH_GATE_ENABLED` (`true` em DEV/HOM; `false` ou ausente em PRD).
- **Backend:** `STEALTH_GATE_ENABLED` (`true` em DEV/HOM; `false` ou ausente em PRD).

### Isolamento Estrutural
- Todo o código de UI/configuração do gate no frontend fica confinado em `frontend/src/features/stealth-gate/`.
- Toda a blindagem de API pública no backend fica confinado em `backend/src/shared/middlewares/stealth-gate.middleware.ts`.

### Fluxo de Decisão
```text
Requisição no Frontend (DEV/HOM com VITE_STEALTH_GATE_ENABLED=true)
  └─> AuthProvider executa POST /api/v1/auth/refresh
        ├─ isLoading === true  ──> Tela neutra em branco (sem texto institucional)
        ├─ !isAuthenticated    ──> StealthGateWrapper intercepta ANTES de <Routes>
        │                          └─> Renderiza <StealthGatePage /> (fundo branco, logo,
        │                              "Sistema Lighthouse sendo construído. Aguardem!",
        │                              formulário mínimo -> POST /api/v1/auth/login)
        └─ isAuthenticated     ──> Libera <Routes> normalmente com contexto multi-tenant
                                   (redireciona /login -> /, mantém /alterar-senha-obrigatoria)
```

---

## 4. Fases e Tarefas Atômicas (Checklist de Implementação)

### Fase 1 — Configuração de Ambiente e Feature Flag
- [x] **T1.1 — Flag no Backend (`backend/src/config/env.ts`):**
  - Adicionar `STEALTH_GATE_ENABLED` ao schema Zod com transformação booleana segura (`'true'` -> `true`, default `false`).
- [x] **T1.2 — Flag no Frontend (`frontend/src/vite-env.d.ts`, `frontend/src/features/stealth-gate/stealthGateConfig.ts`):**
  - Tipar `readonly VITE_STEALTH_GATE_ENABLED?: string;` em `ImportMetaEnv` (`frontend/src/vite-env.d.ts`).
  - Criar `frontend/src/features/stealth-gate/stealthGateConfig.ts` exportando `isStealthGateEnabled(): boolean` (`import.meta.env.VITE_STEALTH_GATE_ENABLED === 'true'`).
- [x] **T1.3 — Documentação de Ambiente (`.env.example` e `.env` local de DEV):**
  - Adicionar `STEALTH_GATE_ENABLED=false` e `VITE_STEALTH_GATE_ENABLED=false` em `.env.example` com comentário explicando que deve ser `true` apenas em DEV/HOM e `false` em PRD.

### Fase 2 — Componente Visual da Tela de Bloqueio (`StealthGatePage`)
- [x] **T2.1 — Logo Isolada (`frontend/src/features/stealth-gate/LighthouseLogo.tsx`, `frontend/public/lighthouse-logo.svg`):**
  - Criar componente dedicado da logo centralizada (com suporte a asset estático em `frontend/public/` e fallback SVG minimalista limpo).
- [x] **T2.2 — Tela de Pré-Login (`frontend/src/features/stealth-gate/StealthGatePage.tsx`):**
  - Fundo branco (`bg-white`), 100% isolada do `AppShell` (sem sidebar, header, rodapé, links institucionais, "Esqueci minha senha" ou autocadastro).
  - Exibir logo centralizada e o texto exato: `Sistema Lighthouse sendo construído. Aguardem!`
  - Formulário mínimo com `E-mail` (placeholder neutro `seu@email.com`), `Senha` (com botão mostrar/ocultar senha acessível, touch target `>= 44px`) e botão `Entrar` (`>= 44px`).
  - Exibir erro genérico de autenticação sem vazar detalhes internos.

### Fase 3 — Integração com Autenticação Existente e Guard de Rotas
- [x] **T3.1 — Wrapper de Bloqueio (`frontend/src/features/stealth-gate/StealthGateWrapper.tsx`):**
  - Consumir `useAuth()`. Quando `isStealthGateEnabled()` for `true`:
    - `isLoading === true`: renderizar `<div className="min-h-screen bg-white" />`.
    - `!isAuthenticated`: renderizar `<StealthGatePage />` para **qualquer** rota acessada (`/`, `/login`, `/esqueci-minha-senha`, `/cadastro/:slug`, `/pessoas`, URLs inválidas).
    - `isAuthenticated`: renderizar `children` normalmente (redirecionando `/login` para `/` e preservando `/alterar-senha-obrigatoria` quando `mustChangePassword === true`).
- [x] **T3.2 — Integração no Roteador (`frontend/src/App.tsx`):**
  - Envolver `<Suspense><Routes>...</Routes></Suspense>` com `<StealthGateWrapper>`.
  - Adicionar `<Route path="*" element={<Navigate to="/" replace />} />` ao final das rotas.
- [x] **T3.3 — Blindagem de Rotas Públicas no Backend (`backend/src/shared/middlewares/stealth-gate.middleware.ts`, `backend/src/app.ts`):**
  - Criar middleware que retorna `404 Not Found` genérico quando `env.STEALTH_GATE_ENABLED === true`.
  - Aplicar o middleware antes de `/api/v1/public` em `backend/src/app.ts`, mantendo `/api/v1/auth/login` e `/api/v1/auth/refresh` ativos para usuários cadastrados.

### Fase 4 — Blindagem de Metadados, `<title>`, PWA Manifest e Anti-Vazamento
- [x] **T4.1 — Build e HTML Estático (`frontend/vite.config.ts`):**
  - Converter para `defineConfig(({ mode }) => ...)` com `loadEnv(mode, process.cwd(), '')`.
  - Quando `VITE_STEALTH_GATE_ENABLED === 'true'`:
    - Configurar manifest PWA (`VitePWA`) com `name: 'Lighthouse'`, `short_name: 'Lighthouse'`, `description: 'Sistema Lighthouse'`, `theme_color: '#FFFFFF'`, `background_color: '#FFFFFF'`.
    - Usar plugin `transformIndexHtml` para substituir `<title>Sistema Jovens PSP</title>` por `<title>Lighthouse</title>`, ajustar `theme-color` para `#FFFFFF` e injetar `<meta name="robots" content="noindex, nofollow" />`.
- [x] **T4.2 — Título Dinâmico Pós-Login (`frontend/src/contexts/TenantThemeContext.tsx`):**
  - Impedir que `TenantThemeProvider` sobrescreva `document.title` e `meta[name="theme-color"]` com `'Sistema Jovens PSP'` enquanto `isStealthGateEnabled() && !isAuthenticated` (mantendo `'Lighthouse'` até o login ser concluído).
- [x] **T4.3 — Healthcheck e Headers (`backend/src/app.ts`):**
  - Quando `env.STEALTH_GATE_ENABLED === true`, mascarar `service` em `GET /api/v1/health` para `'lighthouse-api'` e enviar header `X-Robots-Tag: noindex, nofollow`.

### Fase 5 — Testes Automatizados e Validação em DEV / HOM
- [x] **T5.1 — Testes de Frontend (`frontend/src/features/stealth-gate/__tests__/stealth-gate.spec.tsx`):**
  - Gate ativo + não autenticado em `/`, `/pessoas`, `/cadastro/teste`, `/esqueci-minha-senha`: exibe logo + texto exato `Sistema Lighthouse sendo construído. Aguardem!` + formulário mínimo, sem vazar `"Sistema Jovens PSP"`.
  - Submissão chama `login(email, senha)` e libera o app após autenticação.
  - Gate desativado (`false`): fluxo padrão preservado.
  - `TenantThemeProvider` não vaza `"Sistema Jovens PSP"` em `document.title` enquanto bloqueado.
- [x] **T5.2 — Testes de Backend (`backend/tests/core/stealth-gate.spec.ts`):**
  - `STEALTH_GATE_ENABLED=true`: `/api/v1/public/*` retorna `404` neutro; `GET /api/v1/health` retorna `'lighthouse-api'`; `POST /api/v1/auth/login` continua autenticando usuários válidos normalmente.
  - `STEALTH_GATE_ENABLED=false`: comportamento padrão preservado.
- [x] **T5.3 — Validação Completa em DEV/HOM:**
  - Executar `npm run typecheck`, `npm run test:backend`, `npm --workspace=frontend run test`, `npm run build:backend` e `npm run build:frontend`.
  - Conferir HTML gerado (`dist/index.html`), `dist/manifest.webmanifest` e login ponta a ponta com `ADMIN_GLOBAL`, `ADMIN_LOCAL` e `LIDER_CELULA`.

### Fase 6 — Procedimento de Desativação e Remoção Limpa para PRD
- [x] **T6.1 — Desativação Imediata (Zero-Code no Deploy PRD):**
  - Definir `VITE_STEALTH_GATE_ENABLED=false` (ou omitir) no build do frontend de PRD e `STEALTH_GATE_ENABLED=false` no backend de PRD.
  - Validar que `<title>`, `manifest.webmanifest`, `/login`, `/cadastro/:slug` e `/api/v1/health` voltam ao padrão oficial.
- [x] **T6.2 — Remoção Definitiva do Código (Cleanup Pós-Lançamento):**
  - Deletar: `frontend/src/features/stealth-gate/`, `frontend/public/lighthouse-logo.*`, `backend/src/shared/middlewares/stealth-gate.middleware.ts` e `backend/tests/core/stealth-gate.spec.ts`.
  - Reverter alterações pontuais em: `frontend/src/App.tsx`, `frontend/src/contexts/TenantThemeContext.tsx`, `frontend/vite.config.ts`, `frontend/src/vite-env.d.ts`, `backend/src/app.ts`, `backend/src/config/env.ts` e `.env.example`.
- [x] **T6.3 — Validação Pós-Remoção:**
  - Executar `typecheck`, testes e builds e confirmar ausência de referências residuais (`STEALTH_GATE`, `StealthGate`, `Lighthouse`).

---

## 5. Critérios de Aceite Globais
1. Nenhuma rota interna ou pública da aplicação é acessível sem autenticação válida em DEV/HOM.
2. Nenhuma referência ao nome oficial (`Sistema Jovens PSP`) vaza no HTML inicial, `<title>`, manifest PWA ou endpoints públicos enquanto o gate estiver ativo.
3. Autenticação funciona exclusivamente contra `usuarios` existentes no PostgreSQL, preservando `igreja_id`, `usuario_papeis` e `precisa_trocar_senha`.
4. Desativação para PRD ocorre apenas via variável de ambiente (`false`), e a remoção definitiva é isolada e sem impacto nos módulos de negócio.
