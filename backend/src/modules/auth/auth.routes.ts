import { NextFunction, Request, Response, Router } from 'express';
import { authMiddleware } from '../../shared/middlewares/auth.middleware';
import { tenantGuard } from '../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../shared/middlewares/validate-dto.middleware';
import { asyncHandler } from '../../shared/utils/async-handler';
import {
  biometriaDesafioController,
  biometriaRegistrarController,
  biometriaRevogarController,
  biometriaVerificarController,
  changePasswordController,
  firstAccessController,
  forgotPasswordController,
  loginController,
  logoutController,
  meController,
  refreshController,
  switchContextController,
} from './auth.controller';
import {
  changePasswordSchema,
  firstAccessSchema,
  forgotPasswordSchema,
  loginSchema,
  switchContextSchema,
} from './auth.schemas';
import {
  BiometriaDesafioInput,
  biometriaDesafioSchema,
  biometriaRegistrarSchema,
  biometriaVerificarSchema,
} from './biometria.schemas';
import { biometriaRateLimit } from './biometria-rate-limit';
import { firstAccessRateLimit } from './first-access-rate-limit';
import { forgotPasswordRateLimit } from './forgot-password-rate-limit';

export const authRouter = Router();

authRouter.post('/login', validateDto({ body: loginSchema }), asyncHandler(loginController));
authRouter.post(
  '/forgot-password',
  forgotPasswordRateLimit,
  validateDto({ body: forgotPasswordSchema }),
  asyncHandler(forgotPasswordController)
);
authRouter.post(
  '/first-access',
  firstAccessRateLimit,
  validateDto({ body: firstAccessSchema }),
  asyncHandler(firstAccessController)
);
authRouter.post(
  '/change-password',
  authMiddleware,
  validateDto({ body: changePasswordSchema }),
  asyncHandler(changePasswordController)
);
async function biometriaDesafioGuard(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const body = req.body as BiometriaDesafioInput | undefined;
  if (body?.finalidade !== 'registro') {
    next();
    return;
  }

  await authMiddleware(req, res, (authErr?: unknown) => {
    if (authErr) {
      next(authErr);
      return;
    }
    void tenantGuard(req, res, next);
  });
}

authRouter.post('/refresh', asyncHandler(refreshController));
authRouter.post('/logout', authMiddleware, tenantGuard, asyncHandler(logoutController));
authRouter.get('/me', authMiddleware, tenantGuard, asyncHandler(meController));
authRouter.post(
  '/switch-context',
  authMiddleware,
  tenantGuard,
  validateDto({ body: switchContextSchema }),
  asyncHandler(switchContextController)
);

authRouter.post(
  '/biometria/desafio',
  biometriaRateLimit,
  validateDto({ body: biometriaDesafioSchema }),
  biometriaDesafioGuard,
  asyncHandler(biometriaDesafioController)
);
authRouter.post(
  '/biometria/registrar',
  authMiddleware,
  tenantGuard,
  validateDto({ body: biometriaRegistrarSchema }),
  asyncHandler(biometriaRegistrarController)
);
authRouter.post(
  '/biometria/verificar',
  biometriaRateLimit,
  validateDto({ body: biometriaVerificarSchema }),
  asyncHandler(biometriaVerificarController)
);
authRouter.delete(
  '/biometria',
  authMiddleware,
  tenantGuard,
  asyncHandler(biometriaRevogarController)
);
