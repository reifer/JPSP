import { app } from './app';
import { env } from './config/env';
import { pool } from './config/database';
import { startAniversariantesCronJob } from './modules/pessoas/jobs/aniversariantes.cron';
import { startCelulaHealthCronJob } from './modules/grupos/jobs/celula-health.cron';
import { startAcompanhamentosCronJob } from './modules/ensino/jobs/acompanhamento-atraso.cron';

const server = app.listen(env.PORT, () => {
  console.log(`[JPSP API] Servidor rodando na porta ${env.PORT} (${env.NODE_ENV})`);
  startAniversariantesCronJob();
  startCelulaHealthCronJob();
  startAcompanhamentosCronJob();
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
