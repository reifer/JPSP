import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import {
  consumeRateLimitBucket,
  resetRateLimitScope,
  sendRateLimitExceeded,
} from '../../shared/middlewares/rate-limit.store';

export function autocadastroRateLimit(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const ip = req.ip || 'unknown';
  const slug = String(req.params.slug || '').trim().toLowerCase();

  void (async () => {
    try {
      const [ipResult, slugResult] = await Promise.all([
        consumeRateLimitBucket(
          'autocadastro:ip',
          ip,
          env.AUTOCADASTRO_RATE_LIMIT_MAX,
          env.AUTOCADASTRO_RATE_LIMIT_WINDOW_MS
        ),
        slug
          ? consumeRateLimitBucket(
              'autocadastro:slug',
              slug,
              env.AUTOCADASTRO_SLUG_RATE_LIMIT_MAX,
              env.AUTOCADASTRO_RATE_LIMIT_WINDOW_MS
            )
          : Promise.resolve({ limited: false, count: 0, retryAfterSec: 0 }),
      ]);

      if (ipResult.limited || slugResult.limited) {
        sendRateLimitExceeded(
          res,
          'Muitas tentativas de autocadastro. Aguarde alguns minutos antes de tentar novamente.',
          Math.max(ipResult.retryAfterSec, slugResult.retryAfterSec)
        );
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  })();
}

export function resetAutocadastroRateLimit(): void {
  void resetRateLimitScope('autocadastro:');
}
