import { z } from 'zod';

export const loginSchema = z.object({
  email_login: z.string().trim().email('E-mail inválido').max(255),
  senha: z.string().min(6, 'Senha deve ter ao menos 6 caracteres'),
});

export const switchContextSchema = z
  .object({
    modo: z.enum(['PRESBITERIO', 'LOCAL']),
    igreja_id: z.string().uuid().nullable().optional(),
    papel_codigo: z
      .enum(['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO'])
      .optional(),
  })
  .refine((data) => data.modo !== 'LOCAL' || Boolean(data.igreja_id), {
    message: 'igreja_id é obrigatório quando modo for LOCAL.',
    path: ['igreja_id'],
  });

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('E-mail inválido').max(255),
});

export const firstAccessSchema = z.object({
  email: z.string().trim().email('E-mail inválido').max(255),
});

export const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(16, 'Token inválido ou ausente.'),
    newPassword: z.string().min(8, 'A nova senha deve ter no mínimo 8 caracteres'),
    confirmNewPassword: z.string().min(1, 'Confirmação da nova senha é obrigatória'),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'A confirmação da nova senha não confere.',
    path: ['confirmNewPassword'],
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Senha atual é obrigatória'),
    newPassword: z.string().min(8, 'A nova senha deve ter no mínimo 8 caracteres'),
    confirmNewPassword: z.string().min(1, 'Confirmação da nova senha é obrigatória'),
  })
  .refine((data) => data.newPassword === data.confirmNewPassword, {
    message: 'A confirmação da nova senha não confere.',
    path: ['confirmNewPassword'],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: 'A nova senha deve ser diferente da senha atual.',
    path: ['newPassword'],
  });

export type LoginInput = z.infer<typeof loginSchema>;
export type SwitchContextInput = z.infer<typeof switchContextSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type FirstAccessInput = z.infer<typeof firstAccessSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
