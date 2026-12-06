# Sistema Integrado de Gestão da Juventude do Presbitério (Sistema Jovens PSP)

Aplicação **Monorepo** (`Node.js + TypeScript + PostgreSQL` no backend; `React + TypeScript + Vite + vite-plugin-pwa + Tailwind CSS` no frontend) para gestão multi-tenant do **Presbitério** e das **13 Igrejas Locais**.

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
npm run build:backend
npm run build:frontend
```

## Deploy em Produção (Docker Compose)
1. Configure as variáveis obrigatórias (`DB_PASSWORD`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `CORS_ORIGIN`).
2. Suba a stack completa:
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
3. Execute `migrate` e `seed_core` no container do backend e valide `GET /api/v1/health`.

## Backup e Restore do PostgreSQL
- Backup: `./scripts/backup-db.sh` (gera arquivo `.dump` comprimido em `./backups/` com retenção de 14 dias).
- Restore: consulte o comando `pg_restore` documentado no cabeçalho de `scripts/backup-db.sh`.
