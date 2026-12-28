import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import {
  consumeRateLimitBucket,
  resetRateLimitScope,
  sendRateLimitExceeded,
} from '../../shared/middlewares/rate-limit.store';

export function biometriaRateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip || 'unknown';

  void (async () => {
    try {
      const result = await consumeRateLimitBucket(
        'biometria:ip',
        ip,
        env.BIOMETRIA_RATE_LIMIT_MAX,
        env.BIOMETRIA_RATE_LIMIT_WINDOW_MS
      );

      if (result.limited) {
        sendRateLimitExceeded(
          res,
          'Muitas tentativas biométricas. Aguarde alguns minutos e tente novamente.',
          result.retryAfterSec
        );
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  })();
}

export function resetBiometriaRateLimit(): void {
  void resetRateLimitScope('biometria:');
}
