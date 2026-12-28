import crypto from 'node:crypto';
import { pool } from '../../config/database';
import { env } from '../../config/env';
import { AppError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/middlewares/audit-log.interceptor';
import {
  findUsuarioByCredencialBiometriaId,
  findUsuarioByEmail,
  findUsuarioById,
} from './auth.repository';
import { issueSessionForUsuario } from './auth.service';
import {
  BiometriaDesafioInput,
  BiometriaRegistrarInput,
  BiometriaVerificarInput,
} from './biometria.schemas';

interface RegistroDesafio {
  desafio_id: string;
  desafio: string;
  usuario_id: string | null;
  email: string | null;
  finalidade: 'autenticacao' | 'registro';
  invalido: boolean;
}

const TTL_DESAFIO_SECONDS = 300; // 5 minutos

async function limparDesafiosExpirados(): Promise<void> {
  await pool.query(`DELETE FROM webauthn_desafios WHERE expira_em <= NOW()`).catch(() => {
    // Cleanup oportunista
  });
}

async function salvarDesafio(registro: RegistroDesafio): Promise<void> {
  await pool.query(
    `INSERT INTO webauthn_desafios (
       id, desafio, usuario_id, email, finalidade, invalido, expira_em
     ) VALUES (
       $1, $2, $3, $4, $5, $6, NOW() + ($7::int * INTERVAL '1 second')
     )`,
    [
      registro.desafio_id,
      registro.desafio,
      registro.usuario_id,
      registro.email,
      registro.finalidade,
      registro.invalido,
      TTL_DESAFIO_SECONDS,
    ]
  );
}

async function consumirDesafio(desafioId: string): Promise<RegistroDesafio> {
  const res = await pool.query<{
    id: string;
    desafio: string;
    usuario_id: string | null;
    email: string | null;
    finalidade: 'autenticacao' | 'registro';
    invalido: boolean;
  }>(
    `DELETE FROM webauthn_desafios
     WHERE id = $1 AND expira_em > NOW()
     RETURNING id, desafio, usuario_id, email, finalidade, invalido`,
    [desafioId]
  );
  const entrada = res.rows[0];
  if (!entrada) {
    throw new AppError(401, 'Desafio biométrico expirado ou inválido.', 'INVALID_CHALLENGE');
  }
  return {
    desafio_id: entrada.id,
    desafio: entrada.desafio,
    usuario_id: entrada.usuario_id,
    email: entrada.email,
    finalidade: entrada.finalidade,
    invalido: entrada.invalido,
  };
}

function sha256(data: Buffer | string): Buffer {
  return crypto.createHash('sha256').update(data).digest();
}

function parseClientDataJson(clientDataB64Url: string): {
  rawBuffer: Buffer;
  parsed: { type?: string; challenge?: string; origin?: string; crossOrigin?: boolean };
} {
  const rawBuffer = Buffer.from(clientDataB64Url, 'base64url');
  let parsed: { type?: string; challenge?: string; origin?: string; crossOrigin?: boolean };
  try {
    parsed = JSON.parse(rawBuffer.toString('utf8'));
  } catch {
    throw new AppError(400, 'client_data_json inválido.', 'INVALID_WEBAUTHN_DATA');
  }
  return { rawBuffer, parsed };
}

function extrairCredencialArmazenada(valor: string | null): {
  credencialId: string | null;
  spkiB64Url: string | null;
} {
  if (!valor) return { credencialId: null, spkiB64Url: null };
  const idx = valor.indexOf('.');
  if (idx === -1) {
    return { credencialId: valor, spkiB64Url: null };
  }
  return {
    credencialId: valor.slice(0, idx),
    spkiB64Url: valor.slice(idx + 1),
  };
}

export async function criarDesafioBiometria(
  input: BiometriaDesafioInput,
  usuarioAutenticadoId: string | null,
  ipAddress: string | null
) {
  void limparDesafiosExpirados();

  if (input.finalidade === 'registro') {
    if (!usuarioAutenticadoId) {
      throw new AppError(401, 'Autenticação obrigatória para registrar biometria.', 'UNAUTHORIZED');
    }
    const user = await findUsuarioById(usuarioAutenticadoId);
    if (!user || !user.ativo) {
      throw new AppError(404, 'Usuário não encontrado ou inativo.', 'NOT_FOUND');
    }

    const desafioId = crypto.randomUUID();
    const desafio = crypto.randomBytes(32).toString('base64url');
    await salvarDesafio({
      desafio_id: desafioId,
      desafio,
      usuario_id: user.usuario_id,
      email: user.email_login,
      finalidade: 'registro',
      invalido: false,
    });

    return {
      desafio_id: desafioId,
      desafio,
      rp_id: env.WEBAUTHN_RP_ID,
      rp_nome: env.WEBAUTHN_RP_NOME,
      origem: env.WEBAUTHN_ORIGEM,
      expira_em_segundos: TTL_DESAFIO_SECONDS,
      credencial_permitida_id: null,
      usuario: {
        id: user.usuario_id,
        nome: user.nome_completo,
        email: user.email_login,
      },
    };
  }

  const desafioId = crypto.randomUUID();
  const desafio = crypto.randomBytes(32).toString('base64url');

  if (!input.email) {
    await salvarDesafio({
      desafio_id: desafioId,
      desafio,
      usuario_id: null,
      email: null,
      finalidade: 'autenticacao',
      invalido: false,
    });

    return {
      desafio_id: desafioId,
      desafio,
      rp_id: env.WEBAUTHN_RP_ID,
      rp_nome: env.WEBAUTHN_RP_NOME,
      origem: env.WEBAUTHN_ORIGEM,
      expira_em_segundos: TTL_DESAFIO_SECONDS,
      credencial_permitida_id: null,
    };
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const user = await findUsuarioByEmail(normalizedEmail);
  const elegivel = Boolean(
    user && user.ativo && user.biometria_habilitada && user.credencial_biometria_id
  );

  if (!elegivel) {
    if (user?.usuario_id) {
      await recordAuditLog({
        usuario_id: user.usuario_id,
        entidade: 'usuarios',
        entidade_id: user.usuario_id,
        acao: 'BIOMETRIA_DESAFIO_NEGADO',
        dados_novos: { email: normalizedEmail, motivo: 'biometria_nao_habilitada' },
        ip_address: ipAddress,
      });
    }

    await salvarDesafio({
      desafio_id: desafioId,
      desafio,
      usuario_id: null,
      email: normalizedEmail,
      finalidade: 'autenticacao',
      invalido: true,
    });
  } else {
    await salvarDesafio({
      desafio_id: desafioId,
      desafio,
      usuario_id: user!.usuario_id,
      email: user!.email_login,
      finalidade: 'autenticacao',
      invalido: false,
    });
  }

  return {
    desafio_id: desafioId,
    desafio,
    rp_id: env.WEBAUTHN_RP_ID,
    rp_nome: env.WEBAUTHN_RP_NOME,
    origem: env.WEBAUTHN_ORIGEM,
    expira_em_segundos: TTL_DESAFIO_SECONDS,
    credencial_permitida_id: null,
  };
}

export async function registrarCredencialBiometria(
  input: BiometriaRegistrarInput,
  usuarioAutenticadoId: string,
  ipAddress: string | null
) {
  const desafio = await consumirDesafio(input.desafio_id);
  if (desafio.finalidade !== 'registro') {
    throw new AppError(400, 'Finalidade do desafio inválida para registro.', 'INVALID_CHALLENGE');
  }
  if (desafio.usuario_id !== usuarioAutenticadoId) {
    await recordAuditLog({
      usuario_id: usuarioAutenticadoId,
      entidade: 'usuarios',
      entidade_id: usuarioAutenticadoId,
      acao: 'BIOMETRIA_REGISTRO_NEGADO',
      dados_novos: { motivo: 'usuario_divergente' },
      ip_address: ipAddress,
    });
    throw new AppError(403, 'Desafio biométrico pertence a outro usuário.', 'FORBIDDEN');
  }

  let valorArmazenado = input.credencial_id;
  let possuiChavePublica = false;

  if (!env.MODO_BIOMETRIA_DEV_ATIVO) {
    if (!input.chave_publica_spki_b64url || !input.client_data_json) {
      throw new AppError(
        400,
        'chave_publica_spki_b64url e client_data_json são obrigatórios.',
        'INVALID_WEBAUTHN_DATA'
      );
    }

    const { parsed } = parseClientDataJson(input.client_data_json);
    if (
      parsed.type !== 'webauthn.create' ||
      parsed.challenge !== desafio.desafio ||
      parsed.origin !== env.WEBAUTHN_ORIGEM ||
      parsed.crossOrigin === true
    ) {
      throw new AppError(400, 'Dados clientDataJSON inválidos para registro WebAuthn.', 'INVALID_WEBAUTHN_DATA');
    }

    const spkiBuf = Buffer.from(input.chave_publica_spki_b64url, 'base64url');
    let publicKey: crypto.KeyObject;
    try {
      publicKey = crypto.createPublicKey({ key: spkiBuf, format: 'der', type: 'spki' });
    } catch {
      throw new AppError(400, 'Chave pública SPKI inválida.', 'INVALID_WEBAUTHN_DATA');
    }

    const details = publicKey.asymmetricKeyDetails;
    if (publicKey.asymmetricKeyType === 'ec') {
      if (!details?.namedCurve || !['prime256v1', 'secp384r1'].includes(details.namedCurve)) {
        throw new AppError(400, 'Curva EC não suportada para WebAuthn.', 'INVALID_WEBAUTHN_DATA');
      }
    } else if (publicKey.asymmetricKeyType === 'rsa') {
      if (!details?.modulusLength || details.modulusLength < 2048) {
        throw new AppError(400, 'Chave RSA deve ter ao menos 2048 bits.', 'INVALID_WEBAUTHN_DATA');
      }
    } else {
      throw new AppError(400, 'Tipo de chave pública não suportado.', 'INVALID_WEBAUTHN_DATA');
    }

    valorArmazenado = `${input.credencial_id}.${input.chave_publica_spki_b64url}`;
    if (valorArmazenado.length > 512) {
      throw new AppError(400, 'Credencial excede o tamanho máximo permitido (512).', 'INVALID_WEBAUTHN_DATA');
    }
    possuiChavePublica = true;
  }

  await pool.query(
    `UPDATE usuarios
     SET biometria_habilitada = TRUE,
         credencial_biometria_id = $2,
         biometria_sign_count = 0,
         updated_at = NOW()
     WHERE id = $1`,
    [usuarioAutenticadoId, valorArmazenado]
  );

  await recordAuditLog({
    usuario_id: usuarioAutenticadoId,
    entidade: 'usuarios',
    entidade_id: usuarioAutenticadoId,
    acao: 'BIOMETRIA_HABILITADA',
    dados_novos: { possui_chave_publica_webauthn: possuiChavePublica },
    ip_address: ipAddress,
  });

  return {
    biometria_habilitada: true,
    credencial_id: input.credencial_id,
  };
}

export async function verificarDesafioBiometria(
  input: BiometriaVerificarInput,
  ipAddress: string | null
) {
  const desafio = await consumirDesafio(input.desafio_id);
  if (desafio.finalidade !== 'autenticacao') {
    throw new AppError(401, 'Finalidade do desafio inválida.', 'INVALID_CHALLENGE');
  }
  if (desafio.invalido) {
    throw new AppError(401, 'Credenciais biométricas inválidas.', 'INVALID_CREDENTIALS');
  }

  const user = input.email
    ? await findUsuarioByEmail(input.email)
    : await findUsuarioByCredencialBiometriaId(input.credencial_id);
  if (!user || !user.ativo || !user.biometria_habilitada || !user.credencial_biometria_id) {
    throw new AppError(401, 'Credenciais biométricas inválidas.', 'INVALID_CREDENTIALS');
  }

  if (desafio.usuario_id !== null && desafio.usuario_id !== user.usuario_id) {
    await recordAuditLog({
      usuario_id: user.usuario_id,
      entidade: 'usuarios',
      entidade_id: user.usuario_id,
      acao: 'LOGIN_BIOMETRIA_FALHA',
      dados_novos: { motivo: 'desafio_usuario_divergente' },
      ip_address: ipAddress,
    });
    throw new AppError(401, 'Credenciais biométricas inválidas.', 'INVALID_CREDENTIALS');
  }

  const { credencialId, spkiB64Url } = extrairCredencialArmazenada(user.credencial_biometria_id);
  if (credencialId !== input.credencial_id) {
    await recordAuditLog({
      usuario_id: user.usuario_id,
      entidade: 'usuarios',
      entidade_id: user.usuario_id,
      acao: 'LOGIN_BIOMETRIA_FALHA',
      dados_novos: { motivo: 'credencial_divergente' },
      ip_address: ipAddress,
    });
    throw new AppError(401, 'Credencial biométrica divergente.', 'INVALID_CREDENTIALS');
  }

  const modoSimulacao = env.MODO_BIOMETRIA_DEV_ATIVO && input.modo_dispositivo === true && !spkiB64Url;

  if (!modoSimulacao) {
    if (!spkiB64Url || !input.authenticator_data || !input.client_data_json || !input.signature) {
      throw new AppError(401, 'Asserção WebAuthn incompleta.', 'INVALID_WEBAUTHN_ASSERTION');
    }

    const { rawBuffer: clientDataBuf, parsed } = parseClientDataJson(input.client_data_json);
    if (
      parsed.type !== 'webauthn.get' ||
      parsed.challenge !== desafio.desafio ||
      parsed.origin !== env.WEBAUTHN_ORIGEM ||
      parsed.crossOrigin === true
    ) {
      await recordAuditLog({
        usuario_id: user.usuario_id,
        entidade: 'usuarios',
        entidade_id: user.usuario_id,
        acao: 'LOGIN_BIOMETRIA_FALHA',
        dados_novos: { motivo: 'client_data_invalido' },
        ip_address: ipAddress,
      });
      throw new AppError(401, 'clientDataJSON inválido na autenticação WebAuthn.', 'INVALID_WEBAUTHN_ASSERTION');
    }

    const authData = Buffer.from(input.authenticator_data, 'base64url');
    if (authData.length < 37) {
      throw new AppError(401, 'authenticatorData inválido.', 'INVALID_WEBAUTHN_ASSERTION');
    }

    const expectedRpHash = sha256(env.WEBAUTHN_RP_ID);
    const actualRpHash = authData.subarray(0, 32);
    if (!crypto.timingSafeEqual(actualRpHash, expectedRpHash)) {
      throw new AppError(401, 'RP ID inválido na asserção WebAuthn.', 'INVALID_WEBAUTHN_ASSERTION');
    }

    const flags = authData[32]!;
    if ((flags & 0x05) !== 0x05) {
      throw new AppError(401, 'Verificação de usuário (UP/UV) ausente.', 'INVALID_WEBAUTHN_ASSERTION');
    }

    const signCount = authData.readUInt32BE(33);
    if (signCount > 0 && signCount <= Number(user.biometria_sign_count)) {
      await recordAuditLog({
        usuario_id: user.usuario_id,
        entidade: 'usuarios',
        entidade_id: user.usuario_id,
        acao: 'LOGIN_BIOMETRIA_FALHA',
        dados_novos: { motivo: 'sign_count_repetido', signCount },
        ip_address: ipAddress,
      });
      throw new AppError(401, 'Contador de assinatura inválido (possível clonagem).', 'INVALID_SIGN_COUNT');
    }

    const spkiKey = crypto.createPublicKey({
      key: Buffer.from(spkiB64Url, 'base64url'),
      format: 'der',
      type: 'spki',
    });
    const signedData = Buffer.concat([authData, sha256(clientDataBuf)]);
    const signatureBuf = Buffer.from(input.signature, 'base64url');
    const verified = crypto.verify('sha256', signedData, spkiKey, signatureBuf);

    if (!verified) {
      await recordAuditLog({
        usuario_id: user.usuario_id,
        entidade: 'usuarios',
        entidade_id: user.usuario_id,
        acao: 'LOGIN_BIOMETRIA_FALHA',
        dados_novos: { motivo: 'assinatura_invalida' },
        ip_address: ipAddress,
      });
      throw new AppError(401, 'Assinatura biométrica inválida.', 'INVALID_SIGNATURE');
    }

    if (signCount > 0) {
      await pool.query(
        `UPDATE usuarios SET biometria_sign_count = $2, updated_at = NOW() WHERE id = $1`,
        [user.usuario_id, signCount]
      );
    }
  }

  return issueSessionForUsuario(user, ipAddress, 'LOGIN_BIOMETRIA', {
    modo_simulacao: modoSimulacao,
  });
}

export async function revogarBiometria(usuarioAutenticadoId: string, ipAddress: string | null) {
  await pool.query(
    `UPDATE usuarios
     SET biometria_habilitada = FALSE,
         credencial_biometria_id = NULL,
         biometria_sign_count = 0,
         updated_at = NOW()
     WHERE id = $1`,
    [usuarioAutenticadoId]
  );

  await recordAuditLog({
    usuario_id: usuarioAutenticadoId,
    entidade: 'usuarios',
    entidade_id: usuarioAutenticadoId,
    acao: 'BIOMETRIA_REVOGADA',
    ip_address: ipAddress,
  });

  return { biometria_habilitada: false };
}
