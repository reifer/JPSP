import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

export function normalizeVapidSubject(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return 'mailto:contato@jovenspsp.org.br';
  }
  if (/^(mailto:|https?:\/\/)/i.test(trimmed)) {
    return trimmed;
  }
  if (z.string().email().safeParse(trimmed).success) {
    return `mailto:${trimmed}`;
  }
  return trimmed;
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3001),
    DB_HOST: z.string().min(1),
    DB_PORT: z.coerce.number().int().positive().default(5432),
    DB_USER: z.string().min(1),
    DB_PASSWORD: z.string().min(1),
    DB_NAME: z.string().min(1),
    DATABASE_URL: z.string().min(1),
    DB_POOL_MAX: z.coerce.number().int().positive().default(20),
    DB_IDLE_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
    DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
    DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
    WEB_PUSH_CONCURRENCY: z.coerce.number().int().positive().default(15),
    WEB_PUSH_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
    WEB_PUSH_MAX_FAILURES: z.coerce.number().int().positive().default(5),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
    JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    VAPID_PUBLIC_KEY: z.string().default(''),
    VAPID_PRIVATE_KEY: z.string().default(''),
    VAPID_SUBJECT: z
      .string()
      .default('mailto:contato@jovenspsp.org.br')
      .transform(normalizeVapidSubject),
    RESEND_API_KEY: z.string().optional(),
    RESEND_FROM_EMAIL: z.string().optional(),
    APP_WEB_URL: z.string().optional(),
    SEED_ADMIN_EMAIL: z.string().trim().email('SEED_ADMIN_EMAIL deve ser um e-mail válido.').optional(),
    FORGOT_PASSWORD_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
    FORGOT_PASSWORD_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
    LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    LOGIN_IP_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
    LOGIN_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
    REFRESH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
    REFRESH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
    AUTOCADASTRO_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
    AUTOCADASTRO_SLUG_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
    AUTOCADASTRO_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
    RESET_PASSWORD_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(30),
    FIRST_ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(60),
    RESEND_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
    WEBAUTHN_RP_ID: z.string().trim().min(1).default('localhost'),
    WEBAUTHN_RP_NOME: z.string().trim().min(1).default('Sistema Lighthouse'),
    WEBAUTHN_ORIGEM: z.string().trim().url().default('http://localhost:5173'),
    MODO_BIOMETRIA_DEV: z.enum(['true', 'false']).default('false'),
    BIOMETRIA_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(15),
    BIOMETRIA_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
    STEALTH_GATE_ENABLED: z.string().optional().default('false'),
    PWA_ICON_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
    PWA_ICON_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== 'test') {
      if (!data.RESEND_API_KEY || data.RESEND_API_KEY.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['RESEND_API_KEY'],
          message: 'RESEND_API_KEY é obrigatória fora do ambiente de teste.',
        });
      }
      if (!data.RESEND_FROM_EMAIL || data.RESEND_FROM_EMAIL.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['RESEND_FROM_EMAIL'],
          message: 'RESEND_FROM_EMAIL é obrigatória fora do ambiente de teste.',
        });
      }
      if (!data.APP_WEB_URL || !z.string().url().safeParse(data.APP_WEB_URL).success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['APP_WEB_URL'],
          message: 'APP_WEB_URL válida é obrigatória fora do ambiente de teste.',
        });
      }
      if (!data.SEED_ADMIN_EMAIL || data.SEED_ADMIN_EMAIL.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SEED_ADMIN_EMAIL'],
          message: 'SEED_ADMIN_EMAIL é obrigatória fora do ambiente de teste.',
        });
      }
    }

    if (data.MODO_BIOMETRIA_DEV === 'true' && data.NODE_ENV !== 'development') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MODO_BIOMETRIA_DEV'],
        message: 'MODO_BIOMETRIA_DEV=true é proibido fora de NODE_ENV=development.',
      });
    }

    if (data.NODE_ENV === 'production') {
      const rpIdLower = data.WEBAUTHN_RP_ID.trim().toLowerCase();
      if (!rpIdLower || ['localhost', '127.0.0.1', '::1'].includes(rpIdLower)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WEBAUTHN_RP_ID'],
          message: 'WEBAUTHN_RP_ID em produção não pode ser vazio nem localhost.',
        });
      }
      try {
        const origemUrl = new URL(data.WEBAUTHN_ORIGEM);
        const hostLower = origemUrl.hostname.toLowerCase();
        if (
          origemUrl.protocol !== 'https:' ||
          ['localhost', '127.0.0.1', '::1'].includes(hostLower)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['WEBAUTHN_ORIGEM'],
            message: 'WEBAUTHN_ORIGEM em produção deve usar https:// e domínio não-localhost.',
          });
        }
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WEBAUTHN_ORIGEM'],
          message: 'WEBAUTHN_ORIGEM inválida em produção.',
        });
      }
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Variáveis de ambiente inválidas:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  RESEND_API_KEY: parsed.data.RESEND_API_KEY || 're_test_mock_key',
  RESEND_FROM_EMAIL:
    parsed.data.RESEND_FROM_EMAIL || 'Lighthouse Sistema de Gestão Ministerial <no-reply@jovenspsp.org.br>',
  APP_WEB_URL: parsed.data.APP_WEB_URL || 'http://localhost:5173',
  SEED_ADMIN_EMAIL: parsed.data.SEED_ADMIN_EMAIL || 'admin.test@jovenspsp.org.br',
  MODO_BIOMETRIA_DEV_ATIVO:
    parsed.data.NODE_ENV === 'development' && parsed.data.MODO_BIOMETRIA_DEV === 'true',
};

export function isStealthGateEnabled(): boolean {
  const raw = process.env.STEALTH_GATE_ENABLED ?? env.STEALTH_GATE_ENABLED ?? 'false';
  return ['true', '1'].includes(String(raw).trim().toLowerCase());
}

export function getAllowedCorsOrigins(): string[] {
  const raw = process.env.CORS_ORIGIN ?? env.CORS_ORIGIN;
  return raw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}
