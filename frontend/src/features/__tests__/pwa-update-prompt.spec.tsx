import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { PwaUpdatePrompt, UPDATE_CHECK_THROTTLE_MS } from '../../components/pwa/PwaUpdatePrompt';

let capturedCallbacks: {
  onNeedRefresh?: () => void;
  onRegisteredSW?: (swUrl: string, registration: ServiceWorkerRegistration | undefined) => void;
} = {};

const mockUpdateSW = vi.fn().mockResolvedValue(undefined);

vi.mock('virtual:pwa-register', () => ({
  registerSW: (opts: {
    onNeedRefresh?: () => void;
    onRegisteredSW?: (swUrl: string, registration: ServiceWorkerRegistration | undefined) => void;
  }) => {
    capturedCallbacks = opts;
    return mockUpdateSW;
  },
}));

describe('PwaUpdatePrompt', () => {
  let controllerListeners: Array<() => void> = [];
  let mockController: object | null = null;
  let mockReload: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    capturedCallbacks = {};
    controllerListeners = [];
    mockController = null;
    mockReload = vi.fn();

    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, reload: mockReload },
    });

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      get: () => ({
        get controller() {
          return mockController;
        },
        addEventListener: (_type: string, cb: () => void) => {
          controllerListeners.push(cb);
        },
        removeEventListener: (_type: string, cb: () => void) => {
          controllerListeners = controllerListeners.filter((item) => item !== cb);
        },
      }),
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('exibe banner em onNeedRefresh e dispara updateSW(true) ao clicar em Atualizar', () => {
    render(<PwaUpdatePrompt />);

    expect(screen.queryByText('Nova versão disponível')).toBeNull();

    act(() => {
      capturedCallbacks.onNeedRefresh?.();
    });

    expect(screen.getByText('Nova versão disponível')).toBeTruthy();
    const updateBtn = screen.getByRole('button', { name: 'Atualizar' });
    fireEvent.click(updateBtn);

    expect(mockUpdateSW).toHaveBeenCalledWith(true);
  });

  it('aplica throttle em visibilitychange e pageshow (BFCache)', () => {
    vi.useFakeTimers();
    const mockUpdate = vi.fn().mockResolvedValue(undefined);

    render(<PwaUpdatePrompt />);

    act(() => {
      capturedCallbacks.onRegisteredSW?.('/sw.js', {
        update: mockUpdate,
      } as unknown as ServiceWorkerRegistration);
    });

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });

    // Dentro dos 60s iniciais não deve chamar update()
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    expect(mockUpdate).not.toHaveBeenCalled();

    // Após > 60s, visibilitychange deve chamar update() uma vez
    vi.advanceTimersByTime(UPDATE_CHECK_THROTTLE_MS + 100);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(mockUpdate).toHaveBeenCalledTimes(1);

    // Imediatamente depois, pageshow é bloqueado pelo throttle
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    expect(mockUpdate).toHaveBeenCalledTimes(1);

    // Após mais 60s, pageshow (persisted: true) chama update()
    vi.advanceTimersByTime(UPDATE_CHECK_THROTTLE_MS + 100);
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    expect(mockUpdate).toHaveBeenCalledTimes(2);
  });

  it('guarda anti-loop: não recarrega no primeiro install e recarrega no máximo 1x em controllerchange', () => {
    // Primeiro install: controller === null
    mockController = null;
    render(<PwaUpdatePrompt />);

    act(() => {
      controllerListeners.forEach((cb) => cb());
    });
    expect(mockReload).not.toHaveBeenCalled();

    cleanup();

    // Sessão com controlador já ativo
    mockController = {};
    render(<PwaUpdatePrompt />);

    act(() => {
      controllerListeners.forEach((cb) => cb());
      controllerListeners.forEach((cb) => cb());
    });
    expect(mockReload).toHaveBeenCalledTimes(1);
  });
});
