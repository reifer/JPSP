import { Router } from 'express';
import { authMiddleware } from '../../shared/middlewares/auth.middleware';
import { tenantGuard } from '../../shared/middlewares/tenant-guard.middleware';
import { validateDto } from '../../shared/middlewares/validate-dto.middleware';
import { asyncHandler } from '../../shared/utils/async-handler';
import {
  changePasswordController,
  forgotPasswordController,
  loginController,
  logoutController,
  meController,
  refreshController,
  switchContextController,
} from './auth.controller';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  switchContextSchema,
} from './auth.schemas';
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
  '/change-password',
  authMiddleware,
  validateDto({ body: changePasswordSchema }),
  asyncHandler(changePasswordController)
);
authRouter.post('/refresh', asyncHandler(refreshController));
authRouter.post('/logout', authMiddleware, asyncHandler(logoutController));
authRouter.get('/me', authMiddleware, tenantGuard, asyncHandler(meController));
authRouter.post(
  '/switch-context',
  authMiddleware,
  validateDto({ body: switchContextSchema }),
  asyncHandler(switchContextController)
);
