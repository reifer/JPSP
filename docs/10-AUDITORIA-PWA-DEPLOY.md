# Auditoria Técnica PWA, Mobile-First e Segurança — Sistema Jovens PSP

## 1. Checklist PWA (`vite-plugin-pwa` + `injectManifest`)
- **Service Worker (`frontend/src/sw.ts` -> `dist/sw.js`):** Configurado com `injectManifest`, precaching automático de assets estáticos e handlers Workbox (`NetworkFirst` para `/api/v1/celulas` e `StaleWhileRevalidate` para `/api/v1/dashboard` e `/api/v1/agenda`).
- **Web Push:** Listeners `push` e `notificationclick` integrados no Service Worker para notificações VAPID.
- **Manifesto:** `dist/manifest.webmanifest` gerado no build + endpoint dinâmico `/api/v1/public/manifest.webmanifest` para personalização por igreja.
- **Offline IndexedDB:**
  - `frontend/src/lib/offline-celula-db.ts` (`celula_chamadas_pendentes` com `local_id` UUID e auto-sync no evento `online`).
  - `frontend/src/features/agenda/offline-checkin-db.ts` (`agenda_checkins_pendentes` com sync idempotente).

## 2. Checklist Mobile-First (`< 768px`)
- **Touch Targets (`>= 44px`):** Botões, links de navegação (`BottomNav`, `Sidebar`), abas de módulo e ações em modais padronizados com `min-h-[44px]` (e CTA de chamada de célula com `min-h-[48px]`).
- **Overflow Horizontal:** Tabelas densas (Transações, Pessoas, Acompanhamentos) convertem-se em cards empilhados no mobile (`md:hidden`) e gráficos utilizam `ResponsiveContainer width="100%"`.

## 3. Hardening de Produção
- **Backend (`backend/src/app.ts`):** `trust proxy = 1`, `helmet` com `Cross-Origin-Resource-Policy: same-origin` e `Referrer-Policy: strict-origin-when-cross-origin`, CORS restrito por `CORS_ORIGIN` em `production` e limite JSON de `2mb`.
- **Nginx (`frontend/nginx.conf`):** Gzip ativo, headers de segurança (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`), `no-cache` estrito para `/sw.js` e `/manifest.webmanifest`, e `immutable` para `/assets/`.
