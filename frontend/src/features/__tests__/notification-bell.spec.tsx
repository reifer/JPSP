import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NotificationBell } from '../../components/layout/NotificationBell';

const mocks = vi.hoisted(() => ({
  initPushNotificationState: vi.fn(),
  isPushSupported: vi.fn(),
  subscribePushNotifications: vi.fn(),
  unsubscribePushNotifications: vi.fn(),
  apiFetch: vi.fn(),
}));

vi.mock('../../lib/push-notifications', () => ({
  initPushNotificationState: mocks.initPushNotificationState,
  isPushSupported: mocks.isPushSupported,
  subscribePushNotifications: mocks.subscribePushNotifications,
  unsubscribePushNotifications: mocks.unsubscribePushNotifications,
}));

vi.mock('../../lib/api-client', () => ({
  apiFetch: mocks.apiFetch,
}));

function renderBell() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('NotificationBell — Habilitar / Desabilitar Notificação Web Push', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isPushSupported.mockReturnValue(true);
    mocks.apiFetch.mockResolvedValue({ data: [], total: 0, total_nao_lidas: 0 });
  });

  afterEach(() => {
    cleanup();
  });

  it('exibe "Habilitar Notificação" inicialmente e alterna para "Desabilitar Notificação" ao clicar e vice-versa', async () => {
    mocks.initPushNotificationState.mockResolvedValue('idle');
    mocks.subscribePushNotifications.mockResolvedValue(true);
    mocks.unsubscribePushNotifications.mockResolvedValue(true);

    renderBell();
    fireEvent.click(screen.getByRole('button', { name: 'Notificações' }));

    const enableBtn = await screen.findByRole('button', { name: 'Habilitar Notificação' });
    expect(enableBtn).toBeTruthy();
    expect(screen.queryByText(/no Celular/i)).toBeNull();

    fireEvent.click(enableBtn);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Desabilitar Notificação' })).toBeTruthy();
      expect(
        screen.getByText(/Notificações habilitadas com sucesso neste dispositivo/i)
      ).toBeTruthy();
    });
    expect(mocks.subscribePushNotifications).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Desabilitar Notificação' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Habilitar Notificação' })).toBeTruthy();
    });
    expect(mocks.unsubscribePushNotifications).toHaveBeenCalledTimes(1);
  });

  it('libera o botão e exibe mensagem de erro clara quando subscribePushNotifications rejeita', async () => {
    mocks.initPushNotificationState.mockResolvedValue('idle');
    mocks.subscribePushNotifications.mockRejectedValue(
      new Error('Serviço de notificações indisponível no momento.')
    );

    renderBell();
    fireEvent.click(screen.getByRole('button', { name: 'Notificações' }));

    const enableBtn = await screen.findByRole('button', { name: 'Habilitar Notificação' });
    fireEvent.click(enableBtn);

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain('Serviço de notificações indisponível no momento.');
      const btn = screen.getByRole('button', { name: 'Habilitar Notificação' }) as HTMLButtonElement;
      expect(btn.disabled).toBe(false);
    });
  });

  it('inicia mostrando "Desabilitar Notificação" quando já está ativo', async () => {
    mocks.initPushNotificationState.mockResolvedValue('active');

    renderBell();
    fireEvent.click(screen.getByRole('button', { name: 'Notificações' }));

    expect(
      await screen.findByRole('button', { name: 'Desabilitar Notificação' })
    ).toBeTruthy();
  });

  it('exibe aviso claro quando permissão está bloqueada (denied)', async () => {
    mocks.initPushNotificationState.mockResolvedValue('denied');

    renderBell();
    fireEvent.click(screen.getByRole('button', { name: 'Notificações' }));

    expect(
      await screen.findByText(/Permissão de notificação bloqueada no navegador/i)
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Habilitar Notificação' })).toBeTruthy();
  });

  it('dispara initPushNotificationState({ forceAutoPrompt: true }) no evento appinstalled', async () => {
    mocks.initPushNotificationState
      .mockResolvedValueOnce('idle')
      .mockResolvedValueOnce('active');

    renderBell();
    fireEvent.click(screen.getByRole('button', { name: 'Notificações' }));

    expect(await screen.findByRole('button', { name: 'Habilitar Notificação' })).toBeTruthy();

    window.dispatchEvent(new Event('appinstalled'));

    await waitFor(() => {
      expect(mocks.initPushNotificationState).toHaveBeenCalledWith({
        forceAutoPrompt: true,
      });
      expect(screen.getByRole('button', { name: 'Desabilitar Notificação' })).toBeTruthy();
    });
  });
});
