import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import {
  clearRateLimitBucket,
  consumeRateLimitBucket,
  peekRateLimitBucket,
  resetRateLimitScope,
  sendRateLimitExceeded,
} from '../../shared/middlewares/rate-limit.store';

export function loginRateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip || 'unknown';
  const rawEmail =
    typeof req.body?.email_login === 'string' ? req.body.email_login.trim().toLowerCase() : '';
  const accountKey = `${ip}:${rawEmail || '_empty'}`;

  void (async () => {
    try {
      const [ipFailResult, accountResult] = await Promise.all([
        peekRateLimitBucket('login:ip_fail', ip, env.LOGIN_IP_RATE_LIMIT_MAX),
        consumeRateLimitBucket(
          'login:ip_email',
          accountKey,
          env.LOGIN_RATE_LIMIT_MAX,
          env.LOGIN_RATE_LIMIT_WINDOW_MS
        ),
      ]);

      if (ipFailResult.limited || accountResult.limited) {
        sendRateLimitExceeded(
          res,
          'Muitas tentativas de login. Aguarde alguns minutos antes de tentar novamente.',
          Math.max(ipFailResult.retryAfterSec, accountResult.retryAfterSec)
        );
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  })();
}

export async function recordLoginFailureForRateLimit(ip: string): Promise<void> {
  await consumeRateLimitBucket(
    'login:ip_fail',
    ip || 'unknown',
    env.LOGIN_IP_RATE_LIMIT_MAX,
    env.LOGIN_RATE_LIMIT_WINDOW_MS
  );
}

export async function recordLoginSuccessForRateLimit(ip: string, email: string): Promise<void> {
  const accountKey = `${ip || 'unknown'}:${email.trim().toLowerCase() || '_empty'}`;
  await clearRateLimitBucket('login:ip_email', accountKey);
}

export function resetLoginRateLimit(): void {
  void resetRateLimitScope('login:');
}
