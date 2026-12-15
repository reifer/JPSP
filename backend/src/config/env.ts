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
    STEALTH_GATE_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((val) => val === 'true'),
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
  STEALTH_GATE_ENABLED: parsed.data.NODE_ENV === 'test' ? false : parsed.data.STEALTH_GATE_ENABLED,
};
