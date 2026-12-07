import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { PoolClient } from 'pg';
import { pool, withTransaction } from '../../config/database';
import { env } from '../../config/env';
import { resendEmailService } from '../../modules/auth/resend-email.service';

function generateSecureTempPassword(length = 16): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[crypto.randomInt(upper.length)]!,
    lower[crypto.randomInt(lower.length)]!,
    digits[crypto.randomInt(digits.length)]!,
    symbols[crypto.randomInt(symbols.length)]!,
  ];

  for (let i = chars.length; i < length; i++) {
    chars.push(all[crypto.randomInt(all.length)]!);
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }

  return chars.join('');
}

const PAPEIS_PADRAO = [
  {
    codigo: 'ADMIN_GLOBAL',
    nome: 'Pastor / Admin do Presbitério',
    nivel_escopo: 'PRESBITERIO',
    descricao:
      'Acesso irrestrito às 13 igrejas, métricas consolidadas, caixa do presbitério, eventos/cursos globais e transferências inter-igrejas.',
  },
  {
    codigo: 'DIRETORIA_PRESBITERIO',
    nome: 'Diretoria do Presbitério',
    nivel_escopo: 'PRESBITERIO',
    descricao:
      'Apoio administrativo global (secretaria, agenda e relatórios do presbitério) sem alterar configurações críticas de tenant.',
  },
  {
    codigo: 'ADMIN_LOCAL',
    nome: 'Líder Geral da Juventude Local',
    nivel_escopo: 'IGREJA',
    descricao:
      'Controle total (CRUD) sobre Pessoas, Células, Ensino Local, Financeiro Local e Agenda Local da sua igreja_id, além de inscrever jovens em recursos globais.',
  },
  {
    codigo: 'TESOUREIRO_LOCAL',
    nome: 'Tesoureiro da Juventude Local',
    nivel_escopo: 'IGREJA',
    descricao:
      'Acesso total ao módulo Financeiro da sua igreja_id e leitura básica de Pessoas/Agenda (para vincular contribuições e inscrições).',
  },
  {
    codigo: 'LIDER_CELULA',
    nome: 'Líder / Co-Líder de Célula',
    nivel_escopo: 'CELULA',
    descricao:
      'Gerencia membros, visitantes e frequência estritamente das celula_id vinculadas; lê progresso de ensino da célula e agenda local/global.',
  },
  {
    codigo: 'PROFESSOR_ENSINO',
    nome: 'Professor / Instrutor',
    nivel_escopo: 'IGREJA',
    descricao:
      'Gerencia aulas, chamadas e avaliações apenas das turmas de Ensino onde atua como instrutor.',
  },
  {
    codigo: 'MEMBRO',
    nome: 'Jovem / Membro',
    nivel_escopo: 'PROPRIO',
    descricao:
      'Edita seus próprios dados de contato, visualiza sua célula, agenda local/global, faz check-in em eventos, acessa aulas/certificados e lê seus comprovantes.',
  },
] as const;

async function ensurePresbiterio(client: PoolClient): Promise<string> {
  const existing = await client.query<{ id: string }>(
    `SELECT id FROM presbiterios WHERE sigla = 'PSP' LIMIT 1`
  );
  if (existing.rows[0]) {
    return existing.rows[0].id;
  }

  const inserted = await client.query<{ id: string }>(
    `INSERT INTO presbiterios (nome, sigla, cidade_sede, uf)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    ['Presbitério de São Paulo', 'PSP', 'São Paulo', 'SP']
  );
  return inserted.rows[0]!.id;
}

async function seedCore(): Promise<void> {
  await withTransaction(async (client) => {
    const presbiterioId = await ensurePresbiterio(client);

    // 1. Papéis RBAC (7 papéis padrão)
    for (const papel of PAPEIS_PADRAO) {
      await client.query(
        `INSERT INTO papeis (codigo, nome, nivel_escopo, permissoes, descricao)
         VALUES ($1, $2, $3::escopo_nivel_enum, '{}'::jsonb, $4)
         ON CONFLICT (codigo) DO NOTHING`,
        [papel.codigo, papel.nome, papel.nivel_escopo, papel.descricao]
      );
    }

    // 2. Usuário ADMIN_GLOBAL (1:1 pessoa + usuario + usuario_papeis, igreja_id = NULL)
    const adminEmail = env.SEED_ADMIN_EMAIL;
    let usuarioId: string;

    const existingUser = await client.query<{ id: string }>(
      `SELECT id FROM usuarios WHERE LOWER(email_login) = LOWER($1) LIMIT 1`,
      [adminEmail]
    );

    if (existingUser.rows[0]) {
      usuarioId = existingUser.rows[0].id;
    } else {
      const nomeAdmin = 'Administrador do Presbitério';
      const pessoaRes = await client.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
         VALUES (NULL, $1, $2, 'NAO_INFORMADO', 'ATIVO', TRUE)
         RETURNING id`,
        [nomeAdmin, adminEmail]
      );
      const pessoaId = pessoaRes.rows[0]!.id;

      if (env.NODE_ENV === 'test') {
        const senhaHash = await bcrypt.hash('TestSeed@2026!', 10);
        const userRes = await client.query<{ id: string }>(
          `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
           VALUES ($1, $2, $3, TRUE, FALSE)
           RETURNING id`,
          [pessoaId, adminEmail, senhaHash]
        );
        usuarioId = userRes.rows[0]!.id;
      } else {
        const tempPassword = generateSecureTempPassword(16);
        const senhaHash = await bcrypt.hash(tempPassword, 10);
        const userRes = await client.query<{ id: string }>(
          `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, senha_redefinida_em)
           VALUES ($1, $2, $3, TRUE, TRUE, NOW())
           RETURNING id`,
          [pessoaId, adminEmail, senhaHash]
        );
        usuarioId = userRes.rows[0]!.id;

        const sendResult = await resendEmailService.sendTemporaryPasswordEmail({
          to: adminEmail,
          nomeCompleto: nomeAdmin,
          senhaProvisoria: tempPassword,
        });
        console.info('[seed_core] E-mail com senha temporária enviado via Resend:', {
          email: adminEmail,
          messageId: sendResult.id ?? null,
        });
      }
    }

    const adminPapelRes = await client.query<{ id: string }>(
      `SELECT id FROM papeis WHERE codigo = 'ADMIN_GLOBAL' LIMIT 1`
    );
    const adminPapelId = adminPapelRes.rows[0]!.id;

    const existingRoleLink = await client.query<{ id: string }>(
      `SELECT id FROM usuario_papeis
       WHERE usuario_id = $1 AND papel_id = $2 AND presbiterio_id = $3 AND ativo = TRUE
       LIMIT 1`,
      [usuarioId, adminPapelId, presbiterioId]
    );

    if (!existingRoleLink.rows[0]) {
      await client.query(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, celula_id, ativo)
         VALUES ($1, $2, $3, NULL, NULL, TRUE)`,
        [usuarioId, adminPapelId, presbiterioId]
      );
    }

    // 4. Categorias nativas de células (is_sistema = TRUE)
    const celulaCategoriasNativas = [
      'Famílias',
      'Casais',
      'Adultos',
      'Jovens',
      'Adolescentes',
      'Crianças',
    ];
    for (const nome of celulaCategoriasNativas) {
      const exists = await client.query(
        `SELECT 1 FROM celula_categorias WHERE nome = $1 AND is_sistema = TRUE AND deleted_at IS NULL LIMIT 1`,
        [nome]
      );
      if (exists.rowCount === 0) {
        await client.query(
          `INSERT INTO celula_categorias (presbiterio_id, igreja_id, nome, is_sistema)
           VALUES (NULL, NULL, $1, TRUE)`,
          [nome]
        );
      }
    }

    // 5. Taxonomias globais de Pessoas (escopo = 'PRESBITERIO' — exatamente 4 categorias)
    for (const nome of ['Pastor', 'Líder', 'Membro', 'Tesoureiro']) {
      const exists = await client.query(
        `SELECT 1 FROM pessoa_categorias
         WHERE escopo = 'PRESBITERIO' AND presbiterio_id = $1 AND nome = $2 AND deleted_at IS NULL
         LIMIT 1`,
        [presbiterioId, nome]
      );
      if (exists.rowCount === 0) {
        await client.query(
          `INSERT INTO pessoa_categorias (escopo, presbiterio_id, igreja_id, nome)
           VALUES ('PRESBITERIO', $1, NULL, $2)`,
          [presbiterioId, nome]
        );
      }
    }

    for (const nome of ['Pastor', 'Líder de Juventude', 'Líder de Célula', 'Tesoureiro', 'Professor']) {
      const exists = await client.query(
        `SELECT 1 FROM pessoa_cargos
         WHERE escopo = 'PRESBITERIO' AND presbiterio_id = $1 AND nome = $2 AND deleted_at IS NULL
         LIMIT 1`,
        [presbiterioId, nome]
      );
      if (exists.rowCount === 0) {
        await client.query(
          `INSERT INTO pessoa_cargos (escopo, presbiterio_id, igreja_id, nome)
           VALUES ('PRESBITERIO', $1, NULL, $2)`,
          [presbiterioId, nome]
        );
      }
    }

    // 6. Categorias globais de Agenda (escopo = 'PRESBITERIO')
    const agendaCategorias = [
      { nome: 'Culto', cor_hex: '#1E3A8A' },
      { nome: 'Evento', cor_hex: '#7C3AED' },
      { nome: 'Célula', cor_hex: '#059669' },
      { nome: 'Reunião de Liderança', cor_hex: '#D97706' },
    ];
    for (const cat of agendaCategorias) {
      await client.query(
        `INSERT INTO agenda_categorias (escopo, presbiterio_id, igreja_id, nome, cor_hex)
         VALUES ('PRESBITERIO', $1, NULL, $2, $3)
         ON CONFLICT (presbiterio_id, nome) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL DO NOTHING`,
        [presbiterioId, cat.nome, cat.cor_hex]
      );
    }

    // 7. Categorias globais de Ensino (escopo = 'PRESBITERIO')
    for (const nome of ['Discipulado', 'Liderança', 'Vida Cristã']) {
      await client.query(
        `INSERT INTO ensino_estudo_categorias (escopo, presbiterio_id, igreja_id, nome)
         VALUES ('PRESBITERIO', $1, NULL, $2)
         ON CONFLICT (presbiterio_id, nome) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL DO NOTHING`,
        [presbiterioId, nome]
      );
    }

    // 8. Seed Inicial Financeiro (PRESBITERIO + 13 igrejas_locais)
    const finCategoriasReceita = ['Dízimos', 'Ofertas', 'Inscrições de Eventos', 'Repasses'];
    const finCategoriasDespesa = [
      'Eventos e Congressos',
      'Material de Ensino',
      'Alimentação',
      'Infraestrutura e Som',
      'Ação Social',
    ];
    const finCentrosCustos = ['Geral', 'Eventos', 'Células', 'Ensino'];

    for (const nome of finCategoriasReceita) {
      await client.query(
        `INSERT INTO financeiro_categorias (escopo, presbiterio_id, igreja_id, nome, tipo)
         VALUES ('PRESBITERIO', $1, NULL, $2, 'RECEITA')
         ON CONFLICT (presbiterio_id, tipo, nome) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL DO NOTHING`,
        [presbiterioId, nome]
      );
    }
    for (const nome of finCategoriasDespesa) {
      await client.query(
        `INSERT INTO financeiro_categorias (escopo, presbiterio_id, igreja_id, nome, tipo)
         VALUES ('PRESBITERIO', $1, NULL, $2, 'DESPESA')
         ON CONFLICT (presbiterio_id, tipo, nome) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL DO NOTHING`,
        [presbiterioId, nome]
      );
    }
    for (const nome of finCentrosCustos) {
      await client.query(
        `INSERT INTO financeiro_centros_custos (escopo, presbiterio_id, igreja_id, nome)
         VALUES ('PRESBITERIO', $1, NULL, $2)
         ON CONFLICT (presbiterio_id, nome) WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL DO NOTHING`,
        [presbiterioId, nome]
      );
    }
    const presbContaExists = await client.query(
      `SELECT 1 FROM financeiro_contas WHERE escopo = 'PRESBITERIO' AND presbiterio_id = $1 AND deleted_at IS NULL LIMIT 1`,
      [presbiterioId]
    );
    if (presbContaExists.rowCount === 0) {
      await client.query(
        `INSERT INTO financeiro_contas (escopo, presbiterio_id, igreja_id, nome, descricao, saldo_inicial)
         VALUES ('PRESBITERIO', $1, NULL, 'Caixa Principal', 'Caixa principal do Presbitério', 0.00)`,
        [presbiterioId]
      );
    }
  });
}

seedCore()
  .then(() => {
    console.log('[seed_core] Seed executado com sucesso.');
  })
  .catch((error) => {
    console.error('[seed_core] Erro ao executar seed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
