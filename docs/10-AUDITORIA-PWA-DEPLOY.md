# Auditoria Técnica PWA, Mobile-First e Segurança — Lighthouse Sistema de Gestão Ministerial

## 1. Checklist PWA (`vite-plugin-pwa` + `injectManifest`)
- **Service Worker (`frontend/src/sw.ts` -> `dist/sw.js`):** Configurado com `injectManifest`, precaching automático de assets estáticos e regra `NetworkOnly` explícita para **todas** as rotas autenticadas `/api/v1/*` (`PR-04`), eliminando cache de JSONs autenticados em `CacheStorage` e vazamentos cross-tenant/cross-user.
- **Web Push:** Listeners `push` (com fallback seguro para payloads não-JSON) e `notificationclick` (com validação *same-origin*) integrados no Service Worker para notificações VAPID, além de allowlist HTTPS anti-SSRF em `push_subscriptions.endpoint` e limite de concorrência/timeout no backend (`PR-09`).
- **Manifesto & Ícones Dinâmicos (Android e iOS):** `manifest: false` no `VitePWA` (`PR-13`), mantendo único `<link rel="manifest">` dinâmico (`GET /api/v1/public/manifest.webmanifest?igreja=<slug>` sem exposição de `has_pending_first_access`) e `GET /api/v1/public/icone-pwa/:variante` (`180`, `192`, `512`, `maskable-512` via `sharp` com cache, rate-limit e política **Zero SSRF**), além de meta tags iOS/Android em `frontend/index.html`.
- **Offline IndexedDB Unificado (`frontend/src/lib/offline-db.ts`):**
  - Banco único `jpsp_offline_db` (`DB_VERSION = 2`) com as object stores `celula_chamadas_pendentes` (`local_id` UUID) e `agenda_checkins_pendentes`, auto-sync idempotente no evento `online` e limpeza completa no `logout` (junto com `window.caches` e `PushSubscription`).

## 2. Checklist Mobile-First (`< 768px`) e Acessibilidade WCAG 2.1 A/AA
- **Touch Targets (`>= 44px`) e `safe-area`:** Botões, links de navegação (`BottomNav`, `Sidebar`), abas de módulo e ações em modais padronizados com `min-h-[44px]` (`safe-area-inset-bottom` aplicado sem duplicação em `html, body` nem sobreposição com barras fixas).
- **Overflow Horizontal:** Tabelas densas (Transações, Pessoas, Estudos, Acompanhamentos) convertem-se em cards empilhados no mobile (`md:hidden`) e gráficos utilizam `ResponsiveContainer width="100%"` com `corPrimaria` dinâmica e contraste WCAG >= 4.5:1 (`--color-primary-rgb` / `--color-on-primary`).
- **Primitivas WCAG 2.1 A/AA e Auditoria Automatizada:** `ModalDialog`, `DrawerDialog`, `ConfirmDeleteModal`, `Tabs`, `FormField`, `Button` e `Badge` com `role="dialog"`, `aria-modal`, *focus trap*, `Escape` e `role="alert"`; validados por suíte automatizada `vitest-axe` e matriz RBAC nos 6 perfis (`PR-12`, `PR-15`).

## 3. Hardening de Produção & Deploy Seguro (`lighthouse-v1` / `/var/www/jpsp`)
- **CI/CD Leve e Isolado (`.github/workflows/deploy-hom.yml`):** Compilação (`typecheck`, testes, `build:backend` e `build:frontend`) executada 100% no runner do GitHub Actions (preservando a VM `lighthouse-v1` com `964 MiB` RAM); deploy em `/var/www/jpsp` com gate bloqueante contra `docs/` e `*.md` na VM e preservação inviolável de `/var/www/jpsp/.env`.
- **Backend (`backend/src/app.ts` e `backend/src/config/env.ts`):** `trust proxy = 1`, `helmet`, CORS com allowlist estrita por `CORS_ORIGIN` em **todos** os ambientes (`PR-13`), limite JSON `4mb` (`8mb` em `/api/v1/uploads`), **25 migrations (`001`–`025`)** com `pg_advisory_lock`, **7 cron jobs** com `withCronAdvisoryLock` + `.stop()` no shutdown e timezone `America/Sao_Paulo`.
- **Stealth Gate em Runtime & Build:** `STEALTH_GATE_ENABLED` no backend emite `X-Robots-Tag: noindex, nofollow` e `/robots.txt` restritivo (`Disallow: /`); `VITE_STEALTH_GATE_ENABLED` no runner CI injeta `<meta name="robots" content="noindex, nofollow">`.
- **Travas WebAuthn / Biometria em Produção (`NODE_ENV=production`):**
  - `MODO_BIOMETRIA_DEV=false` obrigatório (o boot é abortado se `true` fora de `development`).
  - `WEBAUTHN_RP_ID` e `WEBAUTHN_ORIGEM` com `https://` válido (proibido `localhost`/`127.0.0.1`).
- **Nginx (`frontend/nginx.conf`):** Gzip ativo, headers de segurança (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`, `Content-Security-Policy`), proxy para `/api/`, `/uploads/` e `/robots.txt`, `no-cache` estrito para `/sw.js` e `immutable` para `/assets/`.
- **Validação em Dispositivos Reais:**
  - **Android Chrome:** acessar o domínio oficial, instalar o WebApp, testar cadastro/desbloqueio biométrico (digital) e verificar ícone dinâmico.
  - **iOS Safari:** acessar o domínio oficial, usar *Compartilhar → Adicionar à Tela de Início*, testar Face ID/Touch ID e confirmar `apple-touch-icon` (`180x180`).
