import * as webpush from 'web-push';
import type { PushSubscription } from 'web-push';
import { env } from '../../../config/env';
import * as repo from '../repositories/notificacao.repository';

export interface DispararNotificacaoInput {
  presbiterioId?: string | null;
  igrejaId?: string | null;
  atorUsuarioId?: string | null;
  destinatarioUsuarioIds: string[];
  tipo: repo.TipoNotificacao;
  titulo: string;
  mensagem: string;
  urlDestino: string;
  entidadeOrigem: string;
  entidadeOrigemId: string;
  metadados?: Record<string, unknown>;
}

export interface INotificationService {
  notificarUsuarios(
    input: DispararNotificacaoInput
  ): Promise<{ criadas: number; pushesEnviados: number }>;

  notificarNovoEstudo(params: {
    estudoId: string;
    tituloEstudo: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string;
    igrejaId?: string | null;
    atorUsuarioId: string;
  }): Promise<void>;

  notificarAniversarianteDoDia(params: {
    pessoaId: string;
    nomePessoa: string;
    igrejaId: string;
    presbiterioId: string;
    celulaIds: string[];
    usuarioProprioId?: string | null;
  }): Promise<void>;

  notificarRelatorioCelulaPreenchido(params: {
    reuniaoId: string;
    celulaId: string;
    nomeCelula: string;
    dataReuniao: string;
    igrejaId: string;
    presbiterioId: string;
    atorUsuarioId: string;
  }): Promise<void>;

  notificarNovoEventoGlobal(params: {
    eventoId: string;
    tituloEvento: string;
    inicioEm: string;
    presbiterioId: string;
    atorUsuarioId: string;
  }): Promise<void>;
}

export type PushSender = (
  subscription: PushSubscription,
  payload: string
) => Promise<unknown>;

export class NotificationService implements INotificationService {
  private readonly vapidConfigured: boolean;
  private readonly pushSender: PushSender;

  constructor(customPushSender?: PushSender) {
    this.vapidConfigured = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
    if (this.vapidConfigured) {
      webpush.setVapidDetails(
        env.VAPID_SUBJECT,
        env.VAPID_PUBLIC_KEY,
        env.VAPID_PRIVATE_KEY
      );
    }
    this.pushSender =
      customPushSender ??
      ((sub, payload) => webpush.sendNotification(sub, payload));
  }

  public async notificarUsuarios(
    input: DispararNotificacaoInput
  ): Promise<{ criadas: number; pushesEnviados: number }> {
    const destinatariosUnicos = Array.from(new Set(input.destinatarioUsuarioIds)).filter(
      (id) => Boolean(id) && id !== input.atorUsuarioId
    );

    if (destinatariosUnicos.length === 0) {
      return { criadas: 0, pushesEnviados: 0 };
    }

    const insertedIds = await repo.insertNotificacoesBatch({
      presbiterioId: input.presbiterioId ?? null,
      igrejaId: input.igrejaId ?? null,
      atorUsuarioId: input.atorUsuarioId ?? null,
      destinatarioUsuarioIds: destinatariosUnicos,
      tipo: input.tipo,
      titulo: input.titulo,
      mensagem: input.mensagem,
      urlDestino: input.urlDestino,
      entidadeOrigem: input.entidadeOrigem,
      entidadeOrigemId: input.entidadeOrigemId,
      metadados: input.metadados ?? {},
    });

    if (!this.vapidConfigured && this.pushSender === undefined) {
      return { criadas: insertedIds.length, pushesEnviados: 0 };
    }

    const subscriptions = await repo.listActiveSubscriptionsByUsuarioIds(destinatariosUnicos);
    if (subscriptions.length === 0) {
      return { criadas: insertedIds.length, pushesEnviados: 0 };
    }

    const payload = JSON.stringify({
      title: input.titulo,
      body: input.mensagem,
      url: input.urlDestino,
      tag: `${input.tipo}:${input.entidadeOrigemId}`,
    });

    const results = await Promise.allSettled(
      subscriptions.map(async (sub) => {
        try {
          await this.pushSender(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload
          );
          return true;
        } catch (err) {
          const statusCode = (err as { statusCode?: number })?.statusCode;
          const message = err instanceof Error ? err.message : 'Push error';
          if (statusCode === 404 || statusCode === 410) {
            await repo.deactivatePushSubscriptionById(sub.id, `HTTP ${statusCode}`);
          } else {
            await repo.recordPushSubscriptionFailure(sub.id, message);
          }
          return false;
        }
      })
    );

    const pushesEnviados = results.filter(
      (r) => r.status === 'fulfilled' && r.value === true
    ).length;

    if (pushesEnviados > 0) {
      await repo.markPushEnviado(insertedIds);
    }

    return { criadas: insertedIds.length, pushesEnviados };
  }

  public async notificarNovoEstudo(params: {
    estudoId: string;
    tituloEstudo: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string;
    igrejaId?: string | null;
    atorUsuarioId: string;
  }): Promise<void> {
    const destinatarios = await repo.findLideresCelulaUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.escopo === 'LOCAL' ? params.igrejaId : null,
    });

    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.escopo === 'LOCAL' ? (params.igrejaId ?? null) : null,
      atorUsuarioId: params.atorUsuarioId,
      destinatarioUsuarioIds: destinatarios,
      tipo: 'NOVO_ESTUDO',
      titulo: 'Novo Estudo Disponível',
      mensagem: `O estudo "${params.tituloEstudo}" foi publicado.`,
      urlDestino: '/ensino',
      entidadeOrigem: 'ensino_estudos',
      entidadeOrigemId: params.estudoId,
    });
  }

  public async notificarAniversarianteDoDia(params: {
    pessoaId: string;
    nomePessoa: string;
    igrejaId: string;
    presbiterioId: string;
    celulaIds: string[];
    usuarioProprioId?: string | null;
  }): Promise<void> {
    const destinatarios = await repo.findAniversarianteDestinatarios({
      igrejaId: params.igrejaId,
      celulaIds: params.celulaIds,
    });

    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.igrejaId,
      atorUsuarioId: params.usuarioProprioId ?? null,
      destinatarioUsuarioIds: destinatarios,
      tipo: 'ANIVERSARIANTE_DIA',
      titulo: 'Aniversariante do Dia',
      mensagem: `${params.nomePessoa} faz aniversário hoje!`,
      urlDestino: '/pessoas',
      entidadeOrigem: 'pessoas',
      entidadeOrigemId: params.pessoaId,
    });
  }

  public async notificarRelatorioCelulaPreenchido(params: {
    reuniaoId: string;
    celulaId: string;
    nomeCelula: string;
    dataReuniao: string;
    igrejaId: string;
    presbiterioId: string;
    atorUsuarioId: string;
  }): Promise<void> {
    const destinatarios = await repo.findRelatorioCelulaDestinatarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.igrejaId,
    });

    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: params.igrejaId,
      atorUsuarioId: params.atorUsuarioId,
      destinatarioUsuarioIds: destinatarios,
      tipo: 'RELATORIO_CELULA',
      titulo: 'Relatório de Célula Preenchido',
      mensagem: `A célula ${params.nomeCelula} registrou a reunião de ${params.dataReuniao}.`,
      urlDestino: '/celulas',
      entidadeOrigem: 'celula_reunioes',
      entidadeOrigemId: params.reuniaoId,
      metadados: { celula_id: params.celulaId },
    });
  }

  public async notificarNovoEventoGlobal(params: {
    eventoId: string;
    tituloEvento: string;
    inicioEm: string;
    presbiterioId: string;
    atorUsuarioId: string;
  }): Promise<void> {
    const destinatarios = await repo.findEventoGlobalDestinatarios({
      presbiterioId: params.presbiterioId,
    });

    await this.notificarUsuarios({
      presbiterioId: params.presbiterioId,
      igrejaId: null,
      atorUsuarioId: params.atorUsuarioId,
      destinatarioUsuarioIds: destinatarios,
      tipo: 'NOVO_EVENTO_GLOBAL',
      titulo: 'Novo Evento do Presbitério',
      mensagem: `${params.tituloEvento} (${params.inicioEm}) foi publicado na agenda.`,
      urlDestino: '/agenda',
      entidadeOrigem: 'agenda_eventos',
      entidadeOrigemId: params.eventoId,
    });
  }
}

export const notificationService = new NotificationService();
