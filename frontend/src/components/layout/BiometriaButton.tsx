import { useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiFetch } from '../../lib/api-client';
import { Button } from '../ui/Button';
import { ModalDialog } from '../ui/ModalDialog';
import {
  BiometriaDesafioResponse,
  clearBiometriaLocal,
  criarCredencialWebAuthn,
  formatWebAuthnError,
  getBiometriaLocal,
  isModoBiometriaDevFrontend,
  isWebAuthnSuportado,
  saveBiometriaLocal,
} from '../../lib/webauthn';

export function BiometriaButton() {
  const { usuario, setBiometriaHabilitadaState } = useAuth();
  const [open, setOpen] = useState(false);
  const [promptPosLogin, setPromptPosLogin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const habilitada = Boolean(usuario?.biometria_habilitada);
  const suportado = isWebAuthnSuportado() || isModoBiometriaDevFrontend();

  useEffect(() => {
    if (!usuario || habilitada || !suportado || getBiometriaLocal()) return;
    try {
      if (sessionStorage.getItem('jpsp_prompt_biometria_pos_login') === '1') {
        sessionStorage.removeItem('jpsp_prompt_biometria_pos_login');
        setPromptPosLogin(true);
        setOpen(true);
      }
    } catch {
      // ignore storage errors
    }
  }, [usuario, habilitada, suportado]);

  if (!usuario) return null;

  async function handleAtivar() {
    if (!usuario) return;
    setMsg(null);
    setLoading(true);
    try {
      const desafio = await apiFetch<BiometriaDesafioResponse>('/auth/biometria/desafio', {
        method: 'POST',
        body: JSON.stringify({ finalidade: 'registro' }),
      });

      const modoDev = isModoBiometriaDevFrontend() && !isWebAuthnSuportado();
      const credPayload = modoDev
        ? { credencial_id: `dispositivo-dev-${crypto.randomUUID()}` }
        : await criarCredencialWebAuthn(desafio);

      await apiFetch('/auth/biometria/registrar', {
        method: 'POST',
        body: JSON.stringify({
          desafio_id: desafio.desafio_id,
          ...credPayload,
        }),
      });

      saveBiometriaLocal({
        email: usuario.email_login,
        credencial_id: credPayload.credencial_id,
        modo_dev: modoDev || undefined,
      });
      setBiometriaHabilitadaState(true);
      setMsg({ type: 'success', text: 'Biometria ativada neste dispositivo com sucesso.' });
    } catch (err) {
      setMsg({ type: 'error', text: formatWebAuthnError(err) });
    } finally {
      setLoading(false);
    }
  }

  async function handleDesativar() {
    setMsg(null);
    setLoading(true);
    try {
      await apiFetch('/auth/biometria', { method: 'DELETE' });
      clearBiometriaLocal();
      setBiometriaHabilitadaState(false);
      setMsg({ type: 'success', text: 'Biometria desativada para sua conta.' });
    } catch (err) {
      setMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao desativar biometria.',
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setMsg(null);
          setOpen(true);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Configurar biometria"
        title="Biometria / Passkey"
        className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border ${
          habilitada
            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
            : 'border-slate-200 text-slate-600 hover:bg-slate-100'
        }`}
      >
        <Fingerprint className="h-4 w-4" aria-hidden="true" />
      </button>

      <ModalDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Acesso por Digital / Biometria"
        headerIcon={<Fingerprint className="h-5 w-5 text-primary" />}
        showCloseButton
        closeLabel="Fechar"
      >
        <p className="text-xs text-slate-600">
          {promptPosLogin && !habilitada ? (
            'Deseja habilitar a biometria neste dispositivo para os próximos acessos?'
          ) : (
            <>
              Status atual:{' '}
              <span className={`font-semibold ${habilitada ? 'text-emerald-700' : 'text-slate-700'}`}>
                {habilitada ? 'Ativada' : 'Desativada'}
              </span>
              . Ao trocar sua senha, a biometria é revogada automaticamente por segurança.
            </>
          )}
        </p>

        {msg && (
          <div
            role={msg.type === 'error' ? 'alert' : 'status'}
            className={`rounded-xl border px-3 py-2 text-xs ${
              msg.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            {msg.text}
          </div>
        )}

        {!suportado && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
            Este navegador ou dispositivo não suporta WebAuthn/Passkeys.
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {habilitada ? (
            <Button
              variant="danger-outline"
              disabled={loading}
              onClick={() => void handleDesativar()}
            >
              {loading ? 'Desativando...' : 'Desativar Biometria'}
            </Button>
          ) : (
            <>
              {promptPosLogin && (
                <Button
                  variant="secondary"
                  disabled={loading}
                  onClick={() => {
                    setPromptPosLogin(false);
                    setOpen(false);
                  }}
                >
                  Agora não
                </Button>
              )}
              <Button
                variant="primary"
                disabled={loading || !suportado}
                onClick={() => void handleAtivar()}
              >
                {loading
                  ? 'Ativando...'
                  : promptPosLogin
                    ? 'Habilitar Biometria'
                    : 'Ativar neste Dispositivo'}
              </Button>
            </>
          )}
        </div>
      </ModalDialog>
    </>
  );
}
