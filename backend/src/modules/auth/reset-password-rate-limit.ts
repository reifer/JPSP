import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import {
  consumeRateLimitBucket,
  resetRateLimitScope,
  sendRateLimitExceeded,
} from '../../shared/middlewares/rate-limit.store';

export function resetPasswordRateLimit(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const ip = req.ip || 'unknown';

  void (async () => {
    try {
      const result = await consumeRateLimitBucket(
        'reset_password:ip',
        ip,
        env.FORGOT_PASSWORD_RATE_LIMIT_MAX,
        env.FORGOT_PASSWORD_RATE_LIMIT_WINDOW_MS
      );

      if (result.limited) {
        sendRateLimitExceeded(
          res,
          'Muitas tentativas de redefinição de senha. Aguarde alguns minutos antes de tentar novamente.',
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

export function resetPasswordTokenRateLimit(): void {
  void resetRateLimitScope('reset_password:');
}
