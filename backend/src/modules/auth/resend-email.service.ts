import { Resend } from 'resend';
import { env } from '../../config/env';

export interface EmailService {
  sendTemporaryPasswordEmail(params: {
    to: string;
    nomeCompleto: string;
    senhaProvisoria: string;
  }): Promise<{ id?: string } | void>;
  sendFirstAccessPasswordEmail?(params: {
    to: string;
    nomeCompleto: string;
    senhaInicial: string;
  }): Promise<{ id?: string } | void>;
  sendPasswordResetTokenEmail?(params: {
    to: string;
    nomeCompleto: string;
    resetToken: string;
    resetUrl: string;
    expiresInMinutes: number;
  }): Promise<{ id?: string } | void>;
  sendFirstAccessTokenEmail?(params: {
    to: string;
    nomeCompleto: string;
    accessToken: string;
    accessUrl: string;
    expiresInMinutes: number;
  }): Promise<{ id?: string } | void>;
}

export class ResendEmailService implements EmailService {
  private readonly client: Resend;

  constructor() {
    this.client = new Resend(env.RESEND_API_KEY);
  }

  async sendTemporaryPasswordEmail(params: {
    to: string;
    nomeCompleto: string;
    senhaProvisoria: string;
  }): Promise<{ id?: string }> {
    const bodyText = [
      `Olá, ${params.nomeCompleto},`,
      '',
      'Recebemos uma solicitação de recuperação de acesso para a sua conta no Lighthouse Sistema de Gestão Ministerial.',
      '',
      'Use a senha provisória abaixo para entrar no aplicativo:',
      '',
      `Senha provisória: ${params.senhaProvisoria}`,
      '',
      'Por segurança, ao fazer login com esta senha, o sistema solicitará automaticamente que você cadastre uma nova senha pessoal.',
      '',
      `Acessar o sistema: ${env.APP_WEB_URL}/login`,
      '',
      'Se você não solicitou esta alteração, ignore este e-mail ou comunique a liderança da sua igreja.',
    ].join('\n');

    const { data, error } = await this.client.emails.send({
      from: env.RESEND_FROM_EMAIL,
      to: params.to,
      subject: 'Sua senha provisória de acesso — Lighthouse Sistema de Gestão Ministerial',
      text: bodyText,
    });

    if (error) {
      console.error('[ResendEmailService] Falha ao enviar e-mail via Resend:', {
        to: params.to,
        from: env.RESEND_FROM_EMAIL,
        name: error.name,
        message: error.message,
      });
      throw new Error(`Falha ao enviar e-mail via Resend: ${error.message}`);
    }

    return { id: data?.id };
  }

  async sendFirstAccessPasswordEmail(params: {
    to: string;
    nomeCompleto: string;
    senhaInicial: string;
  }): Promise<{ id?: string }> {
    const bodyText = [
      `Olá, ${params.nomeCompleto},`,
      '',
      'Seu acesso inicial ao Lighthouse Sistema de Gestão Ministerial foi liberado.',
      '',
      'Use a senha temporária de primeiro acesso abaixo para entrar no aplicativo:',
      '',
      `Senha inicial (temporária): ${params.senhaInicial}`,
      '',
      'Por segurança, no seu primeiro login o sistema solicitará automaticamente que você cadastre uma nova senha pessoal.',
      '',
      `Acessar o sistema: ${env.APP_WEB_URL}/login`,
      '',
      'Se você não reconhece esta liberação, comunique a liderança da sua igreja.',
    ].join('\n');

    const { data, error } = await this.client.emails.send({
      from: env.RESEND_FROM_EMAIL,
      to: params.to,
      subject: 'Seu primeiro acesso — Lighthouse Sistema de Gestão Ministerial',
      text: bodyText,
    });

    if (error) {
      console.error('[ResendEmailService] Falha ao enviar e-mail de primeiro acesso via Resend:', {
        name: error.name,
        message: error.message,
      });
      throw new Error(`Falha ao enviar e-mail via Resend: ${error.message}`);
    }

    return { id: data?.id };
  }

  async sendPasswordResetTokenEmail(params: {
    to: string;
    nomeCompleto: string;
    resetToken: string;
    resetUrl: string;
    expiresInMinutes: number;
  }): Promise<{ id?: string }> {
    const bodyText = [
      `Olá, ${params.nomeCompleto},`,
      '',
      'Recebemos uma solicitação de redefinição de senha para a sua conta no Lighthouse Sistema de Gestão Ministerial.',
      '',
      'Sua senha atual permanece válida até que você confirme a alteração pelo link abaixo:',
      '',
      `${params.resetUrl}`,
      '',
      `Este link é de uso único e expira em ${params.expiresInMinutes} minutos.`,
      '',
      'Se você não solicitou esta alteração, ignore este e-mail. Sua conta continua protegida.',
    ].join('\n');

    const { data, error } = await this.client.emails.send({
      from: env.RESEND_FROM_EMAIL,
      to: params.to,
      subject: 'Redefinição de senha — Lighthouse Sistema de Gestão Ministerial',
      text: bodyText,
    });

    if (error) {
      console.error('[ResendEmailService] Falha ao enviar link de redefinição via Resend:', {
        to: params.to,
        from: env.RESEND_FROM_EMAIL,
        name: error.name,
        message: error.message,
      });
      throw new Error(`Falha ao enviar e-mail via Resend: ${error.message}`);
    }

    return { id: data?.id };
  }

  async sendFirstAccessTokenEmail(params: {
    to: string;
    nomeCompleto: string;
    accessToken: string;
    accessUrl: string;
    expiresInMinutes: number;
  }): Promise<{ id?: string }> {
    const bodyText = [
      `Olá, ${params.nomeCompleto},`,
      '',
      'Seu primeiro acesso ao Lighthouse Sistema de Gestão Ministerial foi solicitado.',
      '',
      'Clique no link abaixo para definir sua senha pessoal:',
      '',
      `${params.accessUrl}`,
      '',
      `Este link é de uso único e expira em ${params.expiresInMinutes} minutos.`,
      '',
      'Se você não reconhece esta solicitação, ignore este e-mail ou comunique a liderança da sua igreja.',
    ].join('\n');

    const { data, error } = await this.client.emails.send({
      from: env.RESEND_FROM_EMAIL,
      to: params.to,
      subject: 'Conclua seu primeiro acesso — Lighthouse Sistema de Gestão Ministerial',
      text: bodyText,
    });

    if (error) {
      console.error('[ResendEmailService] Falha ao enviar link de primeiro acesso via Resend:', {
        name: error.name,
        message: error.message,
      });
      throw new Error(`Falha ao enviar e-mail via Resend: ${error.message}`);
    }

    return { id: data?.id };
  }
}

export const resendEmailService = new ResendEmailService();

let activeEmailService: EmailService = resendEmailService;
let emailTimeoutMs = env.RESEND_TIMEOUT_MS;

export function getEmailService(): EmailService {
  return activeEmailService;
}

export function setEmailServiceForTests(mockService: EmailService): void {
  activeEmailService = mockService;
}

export function setEmailTimeoutMsForTests(ms?: number): void {
  emailTimeoutMs = typeof ms === 'number' && ms > 0 ? ms : env.RESEND_TIMEOUT_MS;
}

export function resetEmailServiceForTests(): void {
  activeEmailService = resendEmailService;
  emailTimeoutMs = env.RESEND_TIMEOUT_MS;
}

export function isEmailServiceMocked(): boolean {
  return activeEmailService !== resendEmailService;
}

async function withEmailTimeout<T>(promise: Promise<T>, timeoutMs = emailTimeoutMs): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timeout ao enviar e-mail via Resend após ${timeoutMs}ms.`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export async function sendPasswordResetEmail(params: {
  to: string;
  nomeCompleto: string;
  resetToken: string;
  resetUrl: string;
  expiresInMinutes: number;
}): Promise<{ id?: string } | void> {
  if (typeof activeEmailService.sendPasswordResetTokenEmail === 'function') {
    return withEmailTimeout(activeEmailService.sendPasswordResetTokenEmail(params));
  }
  return withEmailTimeout(
    activeEmailService.sendTemporaryPasswordEmail({
      to: params.to,
      nomeCompleto: params.nomeCompleto,
      senhaProvisoria: params.resetToken,
    })
  );
}

export async function sendFirstAccessEmail(params: {
  to: string;
  nomeCompleto: string;
  accessToken: string;
  accessUrl: string;
  expiresInMinutes: number;
}): Promise<{ id?: string } | void> {
  if (typeof activeEmailService.sendFirstAccessTokenEmail === 'function') {
    return withEmailTimeout(activeEmailService.sendFirstAccessTokenEmail(params));
  }
  if (typeof activeEmailService.sendFirstAccessPasswordEmail === 'function') {
    return withEmailTimeout(
      activeEmailService.sendFirstAccessPasswordEmail({
        to: params.to,
        nomeCompleto: params.nomeCompleto,
        senhaInicial: params.accessToken,
      })
    );
  }
  return withEmailTimeout(
    activeEmailService.sendTemporaryPasswordEmail({
      to: params.to,
      nomeCompleto: params.nomeCompleto,
      senhaProvisoria: params.accessToken,
    })
  );
}
