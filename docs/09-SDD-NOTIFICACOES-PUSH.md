# SDD-09: Sistema de Notificações (In-App + Web Push PWA)

- **Projeto:** Lighthouse Sistema de Gestão Ministerial *(especificação fundacional originalmente redigida como `Sistema Jovens PSP`)*
- **Módulo:** `09 - Notificações Centralizadas (Sino In-App + Web Push VAPID)`
- **Stack Alvo:** Node.js + TypeScript + PostgreSQL + `web-push` + React + Vite PWA (`injectManifest`)
- **Dependências Obrigatórias:** `00-DB-SCHEMA-GLOBAL.md`, `00-SDD-CORE-ARQUITETURA.md`, `07-SDD-DASHBOARDS-PWA.md`
- **Status:** Implementado e Hardened (`PR-09` / Migration `020`+)

> [!NOTE] Alinhamento Vigente na `main` (Migrations `001`–`025` / Pós-`PR-15`)
> Na `main` consolidada (**Lighthouse Sistema de Gestão Ministerial**), `tipo_notificacao_enum` possui **9 valores** (`NOVO_ESTUDO`, `ANIVERSARIANTE_DIA`, `RELATORIO_CELULA`, `NOVO_EVENTO_GLOBAL`, `SISTEMA`, `RELATORIO_PENDENTE`, `LEMBRETE_EVENTO`, `ALERTA_EVASAO`, `GRUPO_SEM_REUNIAO`) e o backend executa **7 cron jobs ativos** em `America/Sao_Paulo` protegidos por `withCronAdvisoryLock` (`pg_try_advisory_lock`) e encerramento via `.stop()` no shutdown gracioso (`server.ts`): `aniversariantes.cron.ts`, `celula-health.cron.ts`, `reunioes-pendentes.cron.ts`, `acompanhamento-atraso.cron.ts`, `estudos-nao-lidos.cron.ts`, `agenda-lembretes.cron.ts` e `orphan-uploads.cron.ts`. O registro de `push_subscriptions.endpoint` aplica allowlist HTTPS anti-SSRF, concorrência limitada e auto-desativação em falhas repetidas.

---

## 1. Escopo, Arquitetura e Regras de Negócio

O módulo de **Notificações** provê um barramento centralizado (`NotificationService`) que combina **persistência in-app** (ícone de sino no cabeçalho com contador de não lidas e gaveta de histórico) e **entrega nativa via Web Push (VAPID)** no navegador e no WebApp PWA instalado no celular.

### 1.1. Os 4 Gatilhos Obrigatórios do Sistema

| **#** | **Gatilho / Evento de Negócio** | **Módulo Origem** | **Condição de Disparo** | **Destinatários Alvo** |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Novo Estudo / Ensino criado** | Ensino (`03-SDD-ENSINO.md`) | Criação de estudo em `ensino_estudos` por `ADMIN_LOCAL` ou `ADMIN_GLOBAL` | Se `escopo = 'LOCAL'`: todos os `LIDER_CELULA` ativos daquela `igreja_id`. Se `escopo = 'PRESBITERIO'`: todos os `LIDER_CELULA` ativos das **13 igrejas**. |
| **2** | **Aniversariante do Dia** | Pessoas (`01-SDD-PESSOAS.md`) | Cron job diário às **08h00** (`0 8 * * *`, `America/Sao_Paulo`) identificando `pessoas` com `status = 'ATIVO'` fazendo aniversário na data corrente | Todos os `LIDER_CELULA` ativos das células onde o aniversariante participa (`celula_membros.ativo = TRUE`) **+** todos os `ADMIN_LOCAL` ativos da `pessoas.igreja_id`. |
| **3** | **Relatório de Célula preenchido** | Grupos (`02-SDD-GRUPOS.md`) | Lançamento de reunião/frequência em `celula_reunioes` (online ou via `/reunioes/sync` offline) por `LIDER_CELULA` | Todos os `ADMIN_LOCAL` ativos da `celula.igreja_id` **+** todos os `ADMIN_GLOBAL` ativos do Presbitério. |
| **4** | **Novo Evento Global na Agenda** | Agenda (`05-SDD-AGENDA.md`) | Publicação de evento em `agenda_eventos` com `escopo = 'PRESBITERIO'` e `status = 'PUBLICADO'` (na criação já publicada ou transição `RASCUNHO -> PUBLICADO`) por `ADMIN_GLOBAL` | Todos os `ADMIN_LOCAL` e `LIDER_CELULA` ativos das **13 igrejas**. |

### 1.2. Regras de Deduplicação, Não Auto-Notificação e Multi-Tenancy

1. **Resolução e Deduplicação de Destinatários:**
   - Um mesmo usuário pode acumular múltiplos papéis em `usuario_papeis` (ex.: ser simultaneamente `ADMIN_LOCAL` e `LIDER_CELULA` na mesma igreja, ou liderar duas células onde o aniversariante participa).
   - O `NotificationService` resolve os `usuario_id` elegíveis via query com `DISTINCT` (e `Set<string>` em memória), garantindo **exatamente 1 registro** em `notificacoes` e **1 envio push por dispositivo ativo** para cada evento.
2. **Regra de Não Auto-Notificação:**
   - Quando `atorUsuarioId` é informado (gatilhos 1, 3 e 4), o destinatário com `usuario_id === atorUsuarioId` é **excluído** da lista antes da inserção e do disparo push.
   - No gatilho 2 (cron às 08h00, `atorUsuarioId = null`), caso o próprio aniversariante possua conta vinculada (`usuarios.pessoa_id = aniversariante.id`) e exerça papel de `LIDER_CELULA` ou `ADMIN_LOCAL`, ele é excluído da notificação de aniversariante para não receber alerta sobre si mesmo.
3. **Isolamento Multi-Tenant na Leitura (`notificacoes`):**
   - O sino in-app consulta estritamente `WHERE destinatario_usuario_id = :usuarioId`.
   - Para usuários com múltiplos contextos, a listagem pode exibir todas as suas notificações ordenadas por `created_at DESC` ou filtrar pelo `igreja_id` do contexto ativo quando aplicável, nunca expondo notificações de outro usuário.
4. **Higienização Automática de Subscriptions Expiradas:**
   - Ao enviar push via `web-push`, se o Push Service (FCM/Mozilla/Apple) retornar HTTP `404 Not Found` ou `410 Gone`, o `NotificationService` marca imediatamente `push_subscriptions.ativo = FALSE` para evitar retentativas em tokens mortos.
   - Outros erros transitórios incrementam `falhas_consecutivas` e registram `ultimo_erro`.
5. **Execução Não-Bloqueante (Fire-and-Forget Seguro):**
   - A inserção em `notificacoes` ocorre de forma confiável após o commit da transação de negócio, e o despacho HTTP para os servidores de Web Push ocorre de forma assíncrona (`Promise.allSettled`), garantindo que uma falha de rede no serviço de push nunca aborte o salvamento de um estudo, relatório de célula ou evento.

---

## 2. Modelagem de Dados Específica (PostgreSQL)

Migration incremental: **`003_init_notificacoes_schema.sql`** (executada na Etapa 0.4, após `001_init_global_schema.sql` e `002_add_offline_sync_id.sql`).

### 2.1. Enum de Domínio

```sql
CREATE TYPE tipo_notificacao_enum AS ENUM (
    'NOVO_ESTUDO',
    'ANIVERSARIANTE_DIA',
    'RELATORIO_CELULA',
    'NOVO_EVENTO_GLOBAL',
    'SISTEMA'
);
```

### 2.2. Tabelas, Constraints e Índices

```sql
-- 1. Assinaturas Web Push (VAPID) por Dispositivo do Usuário
CREATE TABLE push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent VARCHAR(255),
    dispositivo_nome VARCHAR(100),
    ativo BOOLEAN NOT NULL DEFAULT TRUE,
    falhas_consecutivas SMALLINT NOT NULL DEFAULT 0,
    ultimo_erro TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_push_sub_usuario_ativo
    ON push_subscriptions(usuario_id)
    WHERE ativo = TRUE;

-- 2. Caixa de Entrada de Notificações In-App
CREATE TABLE notificacoes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    presbiterio_id UUID REFERENCES presbiterios(id) ON DELETE CASCADE,
    igreja_id UUID REFERENCES igrejas_locais(id) ON DELETE CASCADE,
    destinatario_usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    ator_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    tipo tipo_notificacao_enum NOT NULL,
    titulo VARCHAR(160) NOT NULL,
    mensagem TEXT NOT NULL,
    url_destino VARCHAR(255),
    entidade_origem VARCHAR(80),
    entidade_origem_id UUID,
    metadados JSONB NOT NULL DEFAULT '{}'::jsonb,
    lida BOOLEAN NOT NULL DEFAULT FALSE,
    lida_em TIMESTAMPTZ,
    push_enviado BOOLEAN NOT NULL DEFAULT FALSE,
    push_enviado_em TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notificacoes_destinatario
    ON notificacoes(destinatario_usuario_id, lida, created_at DESC);

CREATE INDEX idx_notificacoes_igreja_data
    ON notificacoes(igreja_id, created_at DESC);
```

---

## 3. Contratos de API (REST) e Schemas Zod

Todas as rotas exigem `Authorization: Bearer <access_token>` e passam pelo `TenantGuard`.

### 3.1. Catálogo de Endpoints

| **Método** | **Rota** | **Descrição** | **Papéis Permitidos** |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/notificacoes/vapid-public-key` | Retorna a chave pública VAPID para o navegador registrar o `PushManager.subscribe()`. | Todos autenticados |
| `POST` | `/api/v1/notificacoes/push/subscribe` | Salva ou reativa (`UPSERT` por `endpoint`) a inscrição push do dispositivo atual. | Todos autenticados |
| `POST` | `/api/v1/notificacoes/push/unsubscribe` | Desativa (`ativo = FALSE`) a inscrição push do dispositivo ao fazer logout ou revogar permissão. | Todos autenticados |
| `GET` | `/api/v1/notificacoes` | Lista notificações do usuário logado (paginada, filtro `apenas_nao_lidas=true`) + `total_nao_lidas`. | Todos autenticados (apenas próprias) |
| `PATCH` | `/api/v1/notificacoes/:id/lida` | Marca uma notificação específica do usuário como lida (`lida = TRUE`, `lida_em = NOW()`). | Todos autenticados (apenas próprias) |
| `PATCH` | `/api/v1/notificacoes/marcar-todas-lidas` | Marca todas as notificações não lidas do usuário logado como lidas. | Todos autenticados (apenas próprias) |

### 3.2. Schemas de Validação (Zod / TypeScript)

```typescript
// backend/src/modules/notificacoes/schemas/notificacao.schemas.ts
import { z } from 'zod';

export const pushSubscribeSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({
    p256dh: z.string().min(10).max(500),
    auth: z.string().min(10).max(500),
  }),
  dispositivo_nome: z.string().max(100).optional(),
});

export const pushUnsubscribeSchema = z.object({
  endpoint: z.string().url().max(2000),
});

export const listarNotificacoesQuerySchema = z.object({
  apenas_nao_lidas: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(50).default(20),
});

export const notificacaoIdParamSchema = z.object({
  id: z.string().uuid(),
});
```

### 3.3. Variáveis de Ambiente Obrigatórias (`.env`)

```dotenv
VAPID_PUBLIC_KEY=<gerada_via_npx_web-push_generate-vapid-keys>
VAPID_PRIVATE_KEY=<gerada_via_npx_web-push_generate-vapid-keys>
VAPID_SUBJECT=mailto:contato@jovenspsp.org.br
```

---

## 4. Assinatura do `NotificationService` (Backend)

O `NotificationService` (`backend/src/modules/notificacoes/services/notification.service.ts`) deve expor um método genérico e métodos semânticos tipados para serem invocados pelos services de cada módulo:

```typescript
export interface DispararNotificacaoInput {
  presbiterioId?: string | null;
  igrejaId?: string | null;
  atorUsuarioId?: string | null;
  destinatarioUsuarioIds: string[];
  tipo: 'NOVO_ESTUDO' | 'ANIVERSARIANTE_DIA' | 'RELATORIO_CELULA' | 'NOVO_EVENTO_GLOBAL' | 'SISTEMA';
  titulo: string;
  mensagem: string;
  urlDestino: string;
  entidadeOrigem: string;
  entidadeOrigemId: string;
  metadados?: Record<string, unknown>;
}

export interface INotificationService {
  // Método central: aplica deduplicação, remove atorUsuarioId, persiste em batch e dispara web-push
  notificarUsuarios(input: DispararNotificacaoInput): Promise<{ criadas: number; pushesEnviados: number }>;

  // Gatilho 1 — Ensino
  notificarNovoEstudo(params: {
    estudoId: string;
    tituloEstudo: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterioId: string;
    igrejaId?: string | null;
    atorUsuarioId: string;
  }): Promise<void>;

  // Gatilho 2 — Pessoas (Cron 08h00)
  notificarAniversarianteDoDia(params: {
    pessoaId: string;
    nomePessoa: string;
    igrejaId: string;
    presbiterioId: string;
    celulaIds: string[];
    usuarioProprioId?: string | null;
  }): Promise<void>;

  // Gatilho 3 — Grupos / Células
  notificarRelatorioCelulaPreenchido(params: {
    reuniaoId: string;
    celulaId: string;
    nomeCelula: string;
    dataReuniao: string;
    igrejaId: string;
    presbiterioId: string;
    atorUsuarioId: string;
  }): Promise<void>;

  // Gatilho 4 — Agenda Global
  notificarNovoEventoGlobal(params: {
    eventoId: string;
    tituloEvento: string;
    inicioEm: string;
    presbiterioId: string;
    atorUsuarioId: string;
  }): Promise<void>;
}
```

---

## 5. Integração Frontend + Service Worker PWA (`injectManifest`)

Para que o navegador exiba notificações nativas mesmo com o aplicativo fechado, o `vite-plugin-pwa` em `frontend/vite.config.ts` deve migrar da estratégia `generateSW` para **`injectManifest`**, mantendo as mesmas regras Workbox de cache offline e adicionando os listeners de Web Push em `frontend/src/sw.ts`.

### 5.1. `frontend/vite.config.ts` (Ajuste para `injectManifest`)

```typescript
VitePWA({
  strategies: 'injectManifest',
  srcDir: 'src',
  filename: 'sw.ts',
  registerType: 'prompt',
  // ... mantém manifest e includeAssets idênticos ao 07-SDD-DASHBOARDS-PWA.md
})
```

### 5.2. `frontend/src/sw.ts` (Service Worker Customizado)

```typescript
/// <reference lib="webworker" />
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { createHandlerBoundToURL } from 'workbox-precaching';

declare let self: ServiceWorkerGlobalScope;

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// Fallback SPA ignorando /api/
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//],
  })
);

// Cache offline de células (NetworkFirst)
registerRoute(
  ({ url }) => /^\/api\/v1\/celulas(\/.*)?$/.test(url.pathname),
  new NetworkFirst({
    cacheName: 'jpsp-celulas-cache',
    networkTimeoutSeconds: 4,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 7 }),
    ],
  })
);

// Cache de dashboards e agenda (StaleWhileRevalidate)
registerRoute(
  ({ url }) => /^\/api\/v1\/(dashboard|agenda)\/.*$/.test(url.pathname),
  new StaleWhileRevalidate({
    cacheName: 'jpsp-analytics-agenda-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 }),
    ],
  })
);

// Listener Web Push Nativo
self.addEventListener('push', (event) => {
  if (!event.data) return;
  const payload = event.data.json() as {
    title: string;
    body: string;
    url?: string;
    icon?: string;
    tag?: string;
  };

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon ?? '/icons/icon-192x192.png',
      badge: '/icons/icon-192x192.png',
      tag: payload.tag,
      data: { url: payload.url ?? '/' },
    })
  );
});

// Clique na notificação abre ou foca a rota destino no PWA
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data?.url as string) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsArr) => {
      for (const client of clientsArr) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client) {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
```

### 5.3. Componente de Sino (`NotificationBell.tsx`) e Permissão Push

- **Sino no Header (`AppShell.tsx`):** Exibe badge numérico com `total_nao_lidas` (polling suave a cada 60s via React Query + refetch no `window` focus), abrindo dropdown (desktop) ou drawer/bottom-sheet (mobile `< 768px`, touch targets `>= 44px`).
- **Botão `[Ativar Notificações no Celular]`:** Solicita `Notification.requestPermission()` apenas por interação explícita do usuário (exigência do iOS Safari PWA e boas práticas do Chrome), obtém o `PushSubscription` via `navigator.serviceWorker.ready` + `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })` e envia para `POST /api/v1/notificacoes/push/subscribe`.
