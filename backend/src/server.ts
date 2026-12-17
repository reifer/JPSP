import { app } from './app';
import { env } from './config/env';
import { pool } from './config/database';
import { startAniversariantesCronJob } from './modules/pessoas/jobs/aniversariantes.cron';
import { startCelulaHealthCronJob } from './modules/grupos/jobs/celula-health.cron';
import { startReunioesPendentesCronJob } from './modules/grupos/jobs/reunioes-pendentes.cron';
import { startAcompanhamentosCronJob } from './modules/ensino/jobs/acompanhamento-atraso.cron';
import { startEstudosNaoLidosCronJob } from './modules/ensino/jobs/estudos-nao-lidos.cron';
import { startAgendaLembretesCronJob } from './modules/agenda/jobs/agenda-lembretes.cron';

const server = app.listen(env.PORT, () => {
  console.log(`[JPSP API] Servidor rodando na porta ${env.PORT} (${env.NODE_ENV})`);
  startAniversariantesCronJob();
  startCelulaHealthCronJob();
  startReunioesPendentesCronJob();
  startAcompanhamentosCronJob();
  startEstudosNaoLidosCronJob();
  startAgendaLembretesCronJob();
});

async function shutdown(signal: string): Promise<void> {
  console.log(`[JPSP API] Encerrando (${signal})...`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
