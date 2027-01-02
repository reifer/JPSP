# Lighthouse Sistema de Gestão Ministerial

Aplicação **Monorepo** (`Node.js + TypeScript + PostgreSQL` no backend; `React + TypeScript + Vite + vite-plugin-pwa + Tailwind CSS` no frontend) para gestão multi-tenant do **Lighthouse Sistema de Gestão Ministerial**.

## Pré-requisitos
- Node.js 20+
- Docker e Docker Compose

## Setup Local (Desenvolvimento)
1. Copie `.env.example` para `.env` e ajuste as variáveis se necessário.
2. Suba o PostgreSQL 16:
   ```bash
   npm run db:up
   ```
3. Execute as migrations e o seed inicial:
   ```bash
   npm run db:migrate
   npm run db:seed
   ```
4. Inicie backend e frontend em desenvolvimento:
   ```bash
   npm run dev:backend
   npm run dev:frontend
   ```

## Validação & Testes
```bash
npm run typecheck
npm run test:backend
NODE_ENV=test npm --workspace=frontend test -- --run
npm run build:backend
npm run build:frontend
```

## Deploy em Homologação & Produção
- **Homologação (`HOM`):** automatizada via `.github/workflows/deploy-hom.yml` na VM `lighthouse-v1` (`/var/www/jpsp`, compilação no runner CI, preservação inviolável de `/var/www/jpsp/.env` e gate contra `docs/`/`*.md` em runtime).
- **Produção (`Docker Compose`):**
1. Configure as variáveis obrigatórias (`DB_PASSWORD`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CORS_ORIGIN`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGEM`, `MODO_BIOMETRIA_DEV=false`, `STEALTH_GATE_ENABLED=false`, `VITE_STEALTH_GATE_ENABLED=false`).
2. Suba a stack completa:
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
3. Execute `migrate` e `seed_core` no container do backend e valide `GET /api/v1/health`.

## Biometria (WebAuthn/Passkeys) & PWA Android/iOS
- **Biometria:** suporta cadastro, desbloqueio e revogação via `/api/v1/auth/biometria/*` (`ES256`/`RS256`, `userVerification: 'required'`, `versao_token` no JWT e auditoria em `audit_logs`). Em `NODE_ENV=production`, exige `https://` válido e `MODO_BIOMETRIA_DEV=false`.
- **PWA Dinâmico:** `/api/v1/public/manifest.webmanifest` e `/api/v1/public/icone-pwa/:variante` (`180`, `192`, `512`, `maskable-512` via `sharp` sem SSRF) com Service Worker (`frontend/src/sw.ts`) bloqueando cache de rotas sensíveis.

## Backup e Restore do PostgreSQL
- Backup: `./scripts/backup-db.sh` (gera arquivo `.dump` comprimido em `./backups/` com retenção de 14 dias).
- Restore: consulte o comando `pg_restore` documentado no cabeçalho de `scripts/backup-db.sh`.
