export const BIOMETRIA_STORAGE_KEY = 'lighthouse_biometria_dispositivo';

export interface BiometriaDispositivoLocal {
  email?: string;
  credencial_id: string;
  modo_dev?: boolean;
}

export interface BiometriaDesafioResponse {
  desafio_id: string;
  desafio: string;
  rp_id: string;
  rp_nome: string;
  origem: string;
  expira_em_segundos: number;
  credencial_permitida_id: string | null;
  usuario?: {
    id: string;
    nome: string;
    email: string;
  };
}

export function isModoBiometriaDevFrontend(): boolean {
  return Boolean(import.meta.env.DEV && import.meta.env.VITE_MODO_BIOMETRIA_DEV === 'true');
}

export function isWebAuthnSuportado(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    Boolean(navigator.credentials)
  );
}

export function getBiometriaLocal(): BiometriaDispositivoLocal | null {
  try {
    const raw = window.localStorage.getItem(BIOMETRIA_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BiometriaDispositivoLocal>;
    if (typeof parsed.credencial_id === 'string' && parsed.credencial_id.length > 0) {
      return {
        email:
          typeof parsed.email === 'string' && parsed.email.trim().length > 0
            ? parsed.email.trim()
            : undefined,
        credencial_id: parsed.credencial_id,
        modo_dev: Boolean(parsed.modo_dev),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveBiometriaLocal(data: BiometriaDispositivoLocal): void {
  try {
    const opaquePayload: { credencial_id: string; modo_dev?: boolean } = {
      credencial_id: data.credencial_id,
      ...(data.modo_dev ? { modo_dev: true } : {}),
    };
    window.localStorage.setItem(BIOMETRIA_STORAGE_KEY, JSON.stringify(opaquePayload));
  } catch {
    // ignore storage quota/privacy errors
  }
}

export function clearBiometriaLocal(): void {
  try {
    window.localStorage.removeItem(BIOMETRIA_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((base64Url.length + 3) % 4);
  const binary = window.atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function criarCredencialWebAuthn(desafio: BiometriaDesafioResponse): Promise<{
  credencial_id: string;
  chave_publica_spki_b64url: string;
  client_data_json: string;
}> {
  if (!isWebAuthnSuportado()) {
    throw new Error('Este navegador ou dispositivo não suporta autenticação biométrica (WebAuthn).');
  }

  const userIdBytes = new TextEncoder().encode(desafio.usuario?.id ?? 'usuario');
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: base64UrlToUint8Array(desafio.desafio) as unknown as BufferSource,
      rp: {
        id: desafio.rp_id,
        name: desafio.rp_nome,
      },
      user: {
        id: userIdBytes as unknown as BufferSource,
        name: desafio.usuario?.email ?? 'usuario@lighthouse',
        displayName: desafio.usuario?.nome ?? 'Usuário Lighthouse',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'required',
        requireResidentKey: true,
        userVerification: 'required',
      },
      attestation: 'none',
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Cadastro biométrico cancelado.');
  }

  const response = credential.response as AuthenticatorAttestationResponse;
  const spkiBuffer = response.getPublicKey?.();
  if (!spkiBuffer) {
    throw new Error('O navegador não retornou a chave pública da credencial.');
  }

  return {
    credencial_id: credential.id,
    chave_publica_spki_b64url: arrayBufferToBase64Url(spkiBuffer),
    client_data_json: arrayBufferToBase64Url(response.clientDataJSON),
  };
}

export async function assinarDesafioWebAuthn(desafio: BiometriaDesafioResponse): Promise<{
  credencial_id: string;
  authenticator_data: string;
  client_data_json: string;
  signature: string;
}> {
  if (!isWebAuthnSuportado()) {
    throw new Error('Este navegador ou dispositivo não suporta autenticação biométrica (WebAuthn).');
  }

  const allowCredentials: PublicKeyCredentialDescriptor[] =
    desafio.credencial_permitida_id
      ? [
          {
            type: 'public-key',
            id: base64UrlToUint8Array(desafio.credencial_permitida_id) as unknown as BufferSource,
          },
        ]
      : [];

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: base64UrlToUint8Array(desafio.desafio) as unknown as BufferSource,
      rpId: desafio.rp_id,
      userVerification: 'required',
      allowCredentials,
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error('Autenticação biométrica cancelada.');
  }

  const response = assertion.response as AuthenticatorAssertionResponse;
  return {
    credencial_id: assertion.id,
    authenticator_data: arrayBufferToBase64Url(response.authenticatorData),
    client_data_json: arrayBufferToBase64Url(response.clientDataJSON),
    signature: arrayBufferToBase64Url(response.signature),
  };
}

export function formatWebAuthnError(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name: string }).name);
    if (name === 'NotAllowedError' || name === 'AbortError') {
      return 'Leitura biométrica cancelada ou tempo esgotado. Você pode entrar com e-mail e senha.';
    }
    if (name === 'InvalidStateError') {
      return 'Este dispositivo já possui uma credencial biométrica vinculada.';
    }
    if (name === 'SecurityError') {
      return 'Biometria requer conexão segura (HTTPS) e domínio válido.';
    }
  }
  return err instanceof Error ? err.message : 'Falha na autenticação biométrica.';
}
