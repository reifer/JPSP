import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import {
  consumeRateLimitBucket,
  resetRateLimitScope,
  sendRateLimitExceeded,
} from '../../shared/middlewares/rate-limit.store';

export function firstAccessRateLimit(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const ip = req.ip || 'unknown';
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';

  void (async () => {
    try {
      const [ipResult, emailResult] = await Promise.all([
        consumeRateLimitBucket(
          'first_access:ip',
          ip,
          env.FORGOT_PASSWORD_RATE_LIMIT_MAX,
          env.FORGOT_PASSWORD_RATE_LIMIT_WINDOW_MS
        ),
        rawEmail
          ? consumeRateLimitBucket(
              'first_access:email',
              rawEmail,
              env.FORGOT_PASSWORD_RATE_LIMIT_MAX,
              env.FORGOT_PASSWORD_RATE_LIMIT_WINDOW_MS
            )
          : Promise.resolve({ limited: false, count: 0, retryAfterSec: 0 }),
      ]);

      if (ipResult.limited || emailResult.limited) {
        sendRateLimitExceeded(
          res,
          'Muitas solicitações de primeiro acesso. Aguarde alguns minutos antes de tentar novamente.',
          Math.max(ipResult.retryAfterSec, emailResult.retryAfterSec)
        );
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  })();
}

export function resetFirstAccessRateLimit(): void {
  void resetRateLimitScope('first_access:');
}
