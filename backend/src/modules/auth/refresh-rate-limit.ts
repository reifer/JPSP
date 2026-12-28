import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import {
  consumeRateLimitBucket,
  resetRateLimitScope,
  sendRateLimitExceeded,
} from '../../shared/middlewares/rate-limit.store';

const REFRESH_COOKIE_NAME = 'jpsp_refresh_token';

export function refreshRateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip || 'unknown';
  const rawToken =
    typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string'
      ? (req.cookies[REFRESH_COOKIE_NAME] as string)
      : '';
  const tokenKey = rawToken
    ? crypto.createHash('sha256').update(rawToken).digest('hex').slice(0, 32)
    : '';

  void (async () => {
    try {
      const [ipResult, tokenResult] = await Promise.all([
        consumeRateLimitBucket(
          'refresh:ip',
          ip,
          env.REFRESH_RATE_LIMIT_MAX,
          env.REFRESH_RATE_LIMIT_WINDOW_MS
        ),
        tokenKey
          ? consumeRateLimitBucket(
              'refresh:token',
              tokenKey,
              Math.min(15, env.REFRESH_RATE_LIMIT_MAX),
              env.REFRESH_RATE_LIMIT_WINDOW_MS
            )
          : Promise.resolve({ limited: false, count: 0, retryAfterSec: 0 }),
      ]);

      if (ipResult.limited || tokenResult.limited) {
        sendRateLimitExceeded(
          res,
          'Muitas tentativas de renovação de sessão. Aguarde alguns minutos e tente novamente.',
          Math.max(ipResult.retryAfterSec, tokenResult.retryAfterSec)
        );
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  })();
}

export function resetRefreshRateLimit(): void {
  void resetRateLimitScope('refresh:');
}
