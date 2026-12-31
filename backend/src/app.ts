import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { getAllowedCorsOrigins, isStealthGateEnabled } from './config/env';
import { checkDatabaseConnection } from './config/database';
import { AppError, errorHandler } from './shared/errors/AppError';
import { authRouter } from './modules/auth/auth.routes';
import {
  auditLogsRouter,
  igrejasRouter,
  presbiterioRouter,
  publicCoreRouter,
} from './modules/core/core.routes';
import { notificacoesRouter } from './modules/notificacoes/notificacao.routes';
import { pessoasRouter, publicPessoasRouter } from './modules/pessoas/pessoas.routes';
import { celulaCategoriasRouter, celulasRouter } from './modules/grupos/grupos.routes';
import { agendaRouter, publicAgendaRouter } from './modules/agenda/agenda.routes';
import { ensinoRouter } from './modules/ensino/ensino.routes';
import { financeiroRouter } from './modules/financeiro/routes/financeiro.routes';
import { dashboardRouter } from './modules/dashboard/routes/dashboard.routes';
import {
  getUploadsRootDir,
  UPLOAD_JSON_BODY_LIMIT,
  uploadsRouter,
} from './modules/uploads/uploads.routes';

export const app = express();

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);
app.use((_req, res, next) => {
  if (isStealthGateEnabled()) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
  next();
});
app.use(
  cors({
    origin: (origin, callback) => {
      const allowedOrigins = getAllowedCorsOrigins();
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new AppError(403, 'Origem não permitida pelo CORS.', 'CORS_FORBIDDEN'));
    },
    credentials: true,
  })
);
app.use(cookieParser());
app.use('/api/v1/uploads', uploadsRouter);
app.use('/api/v1/presbiterio/branding/logo', express.json({ limit: UPLOAD_JSON_BODY_LIMIT }));
app.use(express.json({ limit: '2mb' }));

app.get('/robots.txt', (_req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  const body = isStealthGateEnabled()
    ? 'User-agent: *\nDisallow: /\n'
    : 'User-agent: *\nDisallow: /api/\n';
  res.status(200).send(body);
});

app.get('/api/v1/health', async (_req, res) => {
  try {
    const timestamp = await checkDatabaseConnection();
    res.status(200).json({
      status: 'ok',
      service: 'lighthouse-sistema-gestao-ministerial-api',
      database: 'connected',
      timestamp,
    });
  } catch (error) {
    console.error('[Healthcheck] Database connection failed:', error);
    res.status(503).json({
      status: 'error',
      service: 'lighthouse-sistema-gestao-ministerial-api',
      database: 'disconnected',
      message: 'Serviço temporariamente indisponível.',
    });
  }
});

const uploadsRoot = getUploadsRootDir();
fs.mkdirSync(uploadsRoot, { recursive: true });
app.use(
  '/uploads',
  (_req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    next();
  },
  express.static(uploadsRoot, { maxAge: '7d' })
);

app.use('/api/v1/public', publicCoreRouter);
app.use('/api/v1/public', publicPessoasRouter);
app.use('/api/v1/public', publicAgendaRouter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/igrejas', igrejasRouter);
app.use('/api/v1/presbiterio', presbiterioRouter);
app.use('/api/v1/audit-logs', auditLogsRouter);
app.use('/api/v1/notificacoes', notificacoesRouter);
app.use('/api/v1/pessoas', pessoasRouter);
app.use('/api/v1/celulas', celulasRouter);
app.use('/api/v1/celula-categorias', celulaCategoriasRouter);
app.use('/api/v1/agenda', agendaRouter);
app.use('/api/v1/ensino', ensinoRouter);
app.use('/api/v1/financeiro', financeiroRouter);
app.use('/api/v1/dashboard', dashboardRouter);

app.use((_req, res) => {
  res.status(404).json({
    error: 'NOT_FOUND',
    message: 'Rota não encontrada.',
  });
});

app.use(errorHandler);
