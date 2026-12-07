import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';

interface RateBucket {
  count: number;
  resetAt: number;
}

const ipBuckets = new Map<string, RateBucket>();
const emailBuckets = new Map<string, RateBucket>();

function isRateLimited(
  store: Map<string, RateBucket>,
  key: string,
  max: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const current = store.get(key);
  if (!current || current.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  if (current.count >= max) {
    return true;
  }
  current.count += 1;
  return false;
}

export function forgotPasswordRateLimit(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const ip = req.ip || 'unknown';
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';

  const ipLimited = isRateLimited(
    ipBuckets,
    ip,
    env.FORGOT_PASSWORD_RATE_LIMIT_MAX,
    env.FORGOT_PASSWORD_RATE_LIMIT_WINDOW_MS
  );

  const emailLimited = rawEmail
    ? isRateLimited(
        emailBuckets,
        rawEmail,
        env.FORGOT_PASSWORD_RATE_LIMIT_MAX,
        env.FORGOT_PASSWORD_RATE_LIMIT_WINDOW_MS
      )
    : false;

  if (ipLimited || emailLimited) {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message:
          'Muitas solicitações de recuperação de senha. Aguarde alguns minutos antes de tentar novamente.',
      },
    });
    return;
  }

  next();
}

export function resetForgotPasswordRateLimit(): void {
  ipBuckets.clear();
  emailBuckets.clear();
}
