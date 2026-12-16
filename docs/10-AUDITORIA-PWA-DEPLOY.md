# Auditoria Técnica PWA, Mobile-First e Segurança — Lighthouse Sistema de Gestão Ministerial

## 1. Checklist PWA (`vite-plugin-pwa` + `injectManifest`)
- **Service Worker (`frontend/src/sw.ts` -> `dist/sw.js`):** Configurado com `injectManifest`, precaching automático de assets estáticos, `NetworkOnly` explícito para rotas sensíveis (`/api/v1/auth/*`, `/api/v1/financeiro/*`, `/api/v1/pessoas/*`, `/api/v1/presbiterio/*`, `/api/v1/uploads/*`, `/api/v1/audit-logs/*`) e handlers Workbox (`NetworkFirst` para `/api/v1/celulas` e `StaleWhileRevalidate` para `/api/v1/dashboard` e `/api/v1/agenda`).
- **Web Push:** Listeners `push` e `notificationclick` integrados no Service Worker para notificações VAPID.
- **Manifesto & Ícones Dinâmicos (Android e iOS):** `GET /api/v1/public/manifest.webmanifest` e `GET /api/v1/public/icone-pwa/:variante` (`180`, `192`, `512`, `maskable-512` via `sharp` com política **Zero SSRF**, processando apenas `/uploads/logos/` locais e retornando `302` para fallback estático quando ausente), além de meta tags iOS em `frontend/index.html`.
- **Offline IndexedDB:**
  - `frontend/src/lib/offline-celula-db.ts` (`celula_chamadas_pendentes` com `local_id` UUID e auto-sync no evento `online`).
  - `frontend/src/features/agenda/offline-checkin-db.ts` (`agenda_checkins_pendentes` com sync idempotente).

## 2. Checklist Mobile-First (`< 768px`)
- **Touch Targets (`>= 44px`):** Botões, links de navegação (`BottomNav`, `Sidebar`), abas de módulo e ações em modais padronizados com `min-h-[44px]` (e CTA de chamada de célula com `min-h-[48px]`).
- **Overflow Horizontal:** Tabelas densas (Transações, Pessoas, Acompanhamentos) convertem-se em cards empilhados no mobile (`md:hidden`) e gráficos utilizam `ResponsiveContainer width="100%"`.

## 3. Hardening de Produção & Deploy sob HTTPS (`/var/www/lighthouse`)
- **Backend (`backend/src/app.ts` e `backend/src/config/env.ts`):** `trust proxy = 1`, `helmet` com `Cross-Origin-Resource-Policy: same-origin` e `Referrer-Policy: strict-origin-when-cross-origin`, CORS restrito por `CORS_ORIGIN` em `production` e limite JSON de `2mb`.
- **Travas WebAuthn / Biometria em Produção (`NODE_ENV=production`):**
  - `MODO_BIOMETRIA_DEV=false` obrigatório (o boot é abortado se `true` fora de `development`).
  - `WEBAUTHN_RP_ID=light.iprsm.com.br` (proibido `localhost`/`127.0.0.1`).
  - `WEBAUTHN_ORIGEM=https://light.iprsm.com.br` (exige `https://` válido).
- **Nginx (`frontend/nginx.conf`):** Gzip ativo, headers de segurança (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`), `no-cache` estrito para `/sw.js` e `/manifest.webmanifest`, e `immutable` para `/assets/`.
- **Validação em Dispositivos Reais:**
  - **Android Chrome:** acessar `https://light.iprsm.com.br`, instalar o WebApp, testar cadastro/desbloqueio biométrico (digital) e verificar ícone dinâmico.
  - **iOS Safari:** acessar `https://light.iprsm.com.br`, usar *Compartilhar → Adicionar à Tela de Início*, testar Face ID/Touch ID e confirmar `apple-touch-icon` (`180x180`).
