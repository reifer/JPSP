# SDD-06: Dashboards Analíticos, Regras de Assiduidade e Arquitetura WebApp PWA

- **Projeto:** Lighthouse Sistema de Gestão Ministerial *(especificação fundacional originalmente redigida como `Sistema Jovens PSP`)*
- **Módulo:** `06 - Dashboards Analíticos & WebApp PWA`
- **Stack Alvo:** Node.js + TypeScript + PostgreSQL + React (Vite + `vite-plugin-pwa` + Tailwind CSS + IndexedDB)
- **Dependências Obrigatórias:** `sdd-core-arquitetura.md` (`SDD-00`), `00-DB-SCHEMA-GLOBAL.md`, `01-SDD-PESSOAS.md`, `02-SDD-GRUPOS.md`, `03-SDD-ENSINO.md`, `04-SDD-FINANCEIRO.md`, `05-SDD-AGENDA.md` e `06-UI-UX-FLUXOS.md`
- **Status:** Aprovado para Implementação

> [!NOTE] Alinhamento Vigente na `main` (Migrations `001`–`025` / Pós-`PR-15`)
> Na `main` consolidada (marca **Lighthouse Sistema de Gestão Ministerial**, até a Migration `025`), o PWA utiliza `vite-plugin-pwa` com `strategies: 'injectManifest'` (`frontend/src/sw.ts`) e `manifest: false`, aplicando **`NetworkOnly` explícito para todas as rotas autenticadas `/api/v1/*`** (eliminando cache de JSONs autenticados no `CacheStorage` e garantindo limpeza de `caches`, IndexedDB e `PushSubscription` no `logout`). O armazenamento offline unificado reside em `frontend/src/lib/offline-db.ts` (`jpsp_offline_db` `DB_VERSION = 2` com `celula_chamadas_pendentes` e `agenda_checkins_pendentes`). O manifesto dinâmico (`/api/v1/public/manifest.webmanifest?igreja=<slug>`) e os ícones PWA dinâmicos (`/api/v1/public/icone-pwa/:variante` em `180`, `192`, `512`, `maskable-512` via `sharp` com cache, rate-limit e política Zero SSRF) atendem Android Chrome e iOS Safari.

---

## 1. Arquitetura Web + WebApp PWA e Diretrizes Mobile-First

O cliente frontend opera simultaneamente como **aplicação web responsiva** no desktop (para tesouraria, secretaria e gestão consolidada) e como **Progressive Web App (PWA) instalável** em smartphones Android e iOS. Essa arquitetura atende especialmente aos líderes de célula em campo e aos jovens em eventos/acampamentos com conectividade intermitente, mantendo um único código-fonte React + TypeScript.

### 1.1. Configuração do `vite-plugin-pwa` e Estratégias Workbox

A configuração em `frontend/vite.config.ts` utiliza `vite-plugin-pwa` com estratégia `generateSW` (ou `injectManifest` caso se deseje push notifications customizadas futuramente) e registro automático de atualização (`autoUpdate` com prompt discreto ao usuário).

```typescript
// frontend/vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'icons/*.png'],
      manifest: {
        name: 'Sistema Jovens PSP',
        short_name: 'Jovens PSP',
        description: 'Gestão Integrada da Juventude do Presbitério',
        theme_color: '#1E3A8A',
        background_color: '#F8FAFC',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512x512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // Dados de células e membros da célula para chamada offline
            urlPattern: /^https?:\/\/.*\/api\/v1\/celulas(\/.*)?$/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'jpsp-celulas-cache',
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Dashboards e agenda: exibe cache rápido e revalida em segundo plano
            urlPattern: /^https?:\/\/.*\/api\/v1\/(dashboard|agenda)\/.*$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'jpsp-analytics-agenda-cache',
              expiration: { maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
});
```

### 1.2. Manifesto Dinâmico por Igreja Ativa (`igrejas_locais`)

Como cada uma das 13 igrejas locais possui identidade própria (`nome_juventude`, `logo_url` e `cor_primaria` na tabela `igrejas_locais`), o sistema adapta a experiência instalada sem quebrar o escopo multi-tenant:

1. **Manifesto Dinâmico no Backend (`GET /api/v1/public/manifest.webmanifest?igreja_slug=...`):** Opcionalmente, quando o jovem acessa via link da sua igreja (`/igreja/:slug`) antes de instalar o PWA, o `<link rel="manifest">` aponta para o endpoint dinâmico que injeta `name: igreja.nome_juventude`, `theme_color: igreja.cor_primaria` e os ícones da unidade (com fallback para os ícones padrão do Presbitério).
2. **Tema Dinâmico em Tempo de Execução (`TenantThemeContext`):** Após o login e sempre que o `ADMIN_GLOBAL` alterna unidade no `TenantSwitcher`, o frontend atualiza a meta tag `<meta name="theme-color" content="...">` e as variáveis CSS customizadas (`--color-primary`), refletindo imediatamente a cor da igreja ativa na barra de status do PWA.

### 1.3. Cache Offline para Lançamento de Frequência de Células (IndexedDB + Sync)

Para garantir que o `LIDER_CELULA` consiga realizar a chamada ao final da reunião mesmo em locais sem sinal de internet (Complementando a fila offline de check-in de eventos definida em `05-SDD-AGENDA.md`), o frontend mantém um banco local em **IndexedDB** (`jpsp_offline_db`, biblioteca `idb`) com duas *object stores* principais:

| **Object Store (IndexedDB)** | **Conteúdo Armazenado** | **Gatilho de Sincronização** |
| :--- | :--- | :--- |
| `celula_chamadas_pendentes` | `{ local_id, celula_id, igreja_id, data_reuniao, tema, qtd_visitantes, presencas: [{ pessoa_id, presente }], criado_em, status_sync }` | Evento `window.addEventListener('online')`, abertura do app ou clique manual em `[Sincronizar Agora]` chamando `POST /api/v1/celulas/:id/reunioes/sync`. |
| `agenda_checkins_pendentes` | `{ local_id, evento_id, codigo_checkin, checkin_em, dispositivo_id, status_sync }` | Envio em lote via `POST /api/v1/agenda/eventos/:id/checkin/sync` (definido em `05-SDD-AGENDA.md`). |

**Regras de Idempotência e Conflito na Frequência Offline:**
- O `local_id` (UUID v4 gerado no dispositivo) é enviado no payload de `POST /api/v1/celulas/:id/reunioes/sync` para evitar duplicação caso a rede caia durante a resposta HTTP (`409` ou retorno idempotente do registro já salvo).
- Ao salvar offline, a interface exibe um banner discreto no topo (`1 chamada aguardando conexão — salva no dispositivo`) e atualiza otimisticamente a UI do líder.
- O cache de leitura (`NetworkFirst` em `/api/v1/celulas/:id`) garante que a lista de membros ativos da célula esteja disponível no aparelho mesmo antes de o líder perder o sinal.

### 1.4. Diretrizes Mobile-First e Navegação Inferior (`BottomNav`)

Todas as telas de dashboards, listagens e formulários devem obedecer às seguintes regras de layout em viewports `< 768px`:

- **Touch Targets (`>= 44px`):** Todo elemento interativo (botões de `Presente / Ausente`, itens do menu inferior, seletores de período, cards clicáveis e chips de filtro) deve possuir área mínima de toque de **`44px × 44px`** (`min-h-[44px] min-w-[44px]` no Tailwind) e espaçamento mínimo de `8px` entre alvos adjacentes.
- **Navegação Inferior (`BottomNav`) no Mobile:** Em telas `< 768px`, a sidebar lateral dá lugar a uma barra fixa inferior (`sticky bottom-0`, respeitando `env(safe-area-inset-bottom)` no iOS) com até **4 atalhos principais + botão `[Mais]`** adaptados ao papel ativo:
  - **`ADMIN_GLOBAL`:** `Presbitério` (Dashboard), `Igrejas` (13 unidades), `Agenda`, `Financeiro`, `Mais` (Pessoas, Células, Ensino).
  - **`ADMIN_LOCAL`:** `Início` (Dashboard Igreja), `Pessoas`, `Células`, `Agenda`, `Mais` (Ensino, Financeiro).
  - **`LIDER_CELULA`:** `Minha Célula` (Dashboard + Chamada Rápida), `Membros`, `Agenda`, `Ensino`, `Mais`.
  - **`MEMBRO`:** `Início`, `Minha Célula`, `Agenda` (QR Code), `Ensino`, `Perfil`.
- **Prevenção de Overflow Horizontal:** Gráficos em dashboards mobile utilizam containers responsivos (`ResponsiveContainer` 100% width) e tabelas densas convertem-se automaticamente em cartões empilhados (`DataTableOrCards`).

---

## 2. Regras de Cálculo Analítico (Assiduidade, Ranking e Radar de Evasão)

Os indicadores de engajamento dos dashboards cruzam dados de **Células** e **Agenda & Eventos** a partir do modelo relacional unificado em `00-DB-SCHEMA-GLOBAL.md`.

> **Mapeamento Estrito com o Schema Global:** No `00-DB-SCHEMA-GLOBAL.md`, a presença em reuniões de célula é armazenada em **`celula_reuniao_presencas`** (ligada a `celula_reunioes`), enquanto a presença efetiva em eventos institucionais é registrada em **`agenda_evento_inscricoes`** (quando `checkin_em IS NOT NULL` e `status_inscricao = 'CONFIRMADA'`). Os serviços de analytics consolidam essas duas fontes sob a camada lógica de presenças do sistema.

### 2.1. Parâmetros de Janela Temporal (`periodo`)

Todas as queries analíticas operam sobre um intervalo fechado `[data_inicio, data_fim]` definido pelos filtros:
- `30d` (padrão): `CURRENT_DATE - INTERVAL '30 days'` até `CURRENT_DATE`.
- `60d`: `CURRENT_DATE - INTERVAL '60 days'` até `CURRENT_DATE`.
- `90d`: `CURRENT_DATE - INTERVAL '90 days'` até `CURRENT_DATE`.
- `custom`: `data_inicio` e `data_fim` informados pelo usuário (máximo de `366` dias por consulta para proteção de performance).

### 2.2. Regra de Cálculo: Assiduidade (%)

A **Assiduidade (%)** mede a proporção de presenças efetivas frente às oportunidades elegíveis no período selecionado, com duas visões complementares e uma visão combinada:

1. **Assiduidade em Células (`assiduidade_celula_pct`):**
   - Considera apenas reuniões registradas em `celula_reunioes` no período `[data_inicio, data_fim]` para o escopo ativo (`igreja_id` ou `celula_id`).
   - Fórmula por pessoa ou agregado do grupo:
     $$\text{Assiduidade Célula (\%)} = \left( \frac{\text{COUNT(presenças com } \texttt{presente = TRUE}\text{)}}{\text{COUNT(registros em } \texttt{celula\_reuniao\_presencas}\text{)}} \right) \times 100$$
   - Caso não haja reuniões lançadas no período (`denominador = 0`), retorna `null` (exibido na UI como `"Sem reuniões no período"`, nunca `0%` falso).

2. **Assiduidade em Eventos da Agenda (`assiduidade_agenda_pct`):**
   - Considera eventos publicados (`agenda_eventos.status = 'PUBLICADO'`) no período cujo escopo seja visível ao tenant (`PRESBITERIO` ou `LOCAL` da igreja) e nos quais o jovem realizou inscrição não cancelada (`status_inscricao IN ('CONFIRMADA', 'PENDENTE')`).
   - Fórmula:
     $$\text{Assiduidade Agenda (\%)} = \left( \frac{\text{COUNT(inscrições com } \texttt{checkin\_em IS NOT NULL}\text{)}}{\text{COUNT(inscrições válidas em eventos encerrados/iniciados no período)}} \right) \times 100$$

3. **Assiduidade Combinada (`assiduidade_geral_pct`):**
   - Combina as participações em reuniões de célula e check-ins em eventos no período:
     $$\text{Assiduidade Geral (\%)} = \left( \frac{P_{\text{célula}} + P_{\text{agenda}}}{T_{\text{célula}} + T_{\text{agenda}}} \right) \times 100$$
   - Onde $P_{\text{célula}}$ é o total de presenças em células, $P_{\text{agenda}}$ é o total de check-ins em eventos, $T_{\text{célula}}$ é o total de chamadas de célula elegíveis e $T_{\text{agenda}}$ é o total de inscrições em eventos no período. Valores são arredondados para **2 casas decimais** (`ROUND(..., 2)`).

### 2.3. Regra de Cálculo: Ranking de Mais Presentes

O **Ranking de Mais Presentes** destaca os jovens mais engajados no escopo selecionado (Top 10 por padrão, configurável até 50), respeitando estritamente o isolamento do tenant (`pessoas.igreja_id = :tenantIgrejaId` ou `celula_membros.celula_id = :celulaId`):

- **Elegibilidade:** Apenas pessoas com `pessoas.status = 'ATIVO'` e `pessoas.deleted_at IS NULL`, que possuam ao menos **1 presença** registrada no período.
- **Critérios de Ordenação (Desempate Determinístico):**
  1. `total_presencas_geral DESC` (soma de presenças em reuniões de célula + check-ins em eventos no período);
  2. `assiduidade_geral_pct DESC` (percentual de aproveitamento nas oportunidades em que participou);
  3. `presencas_celula DESC` (prioriza constância na vida de célula);
  4. `nome_completo ASC` (desempate alfabético final).

```sql
-- Query base do Ranking de Mais Presentes (Células + Agenda)
WITH freq_celula AS (
    SELECT
        crp.pessoa_id,
        COUNT(*) FILTER (WHERE crp.presente = TRUE) AS presencas_celula,
        COUNT(*) AS total_chamadas_celula
    FROM celula_reuniao_presencas crp
    INNER JOIN celula_reunioes cr ON cr.id = crp.reuniao_id
    WHERE cr.igreja_id = :tenantIgrejaId
      AND cr.data_reuniao BETWEEN :dataInicio AND :dataFim
      AND (:celulaId::uuid IS NULL OR cr.celula_id = :celulaId)
    GROUP BY crp.pessoa_id
),
freq_agenda AS (
    SELECT
        aei.pessoa_id,
        COUNT(*) FILTER (WHERE aei.checkin_em IS NOT NULL) AS presencas_agenda,
        COUNT(*) AS total_inscricoes_agenda
    FROM agenda_evento_inscricoes aei
    INNER JOIN agenda_eventos ae ON ae.id = aei.evento_id
    WHERE aei.igreja_id = :tenantIgrejaId
      AND aei.pessoa_id IS NOT NULL
      AND aei.status_inscricao <> 'CANCELADA'
      AND ae.deleted_at IS NULL
      AND ae.inicio_em::date BETWEEN :dataInicio AND :dataFim
    GROUP BY aei.pessoa_id
)
SELECT
    p.id AS pessoa_id,
    p.nome_completo,
    p.foto_url,
    COALESCE(fc.presencas_celula, 0) AS presencas_celula,
    COALESCE(fa.presencas_agenda, 0) AS presencas_agenda,
    (COALESCE(fc.presencas_celula, 0) + COALESCE(fa.presencas_agenda, 0)) AS total_presencas_geral,
    ROUND(
        ((COALESCE(fc.presencas_celula, 0) + COALESCE(fa.presencas_agenda, 0))::numeric /
        NULLIF(COALESCE(fc.total_chamadas_celula, 0) + COALESCE(fa.total_inscricoes_agenda, 0), 0)) * 100,
        2
    ) AS assiduidade_geral_pct
FROM pessoas p
LEFT JOIN freq_celula fc ON fc.pessoa_id = p.id
LEFT JOIN freq_agenda fa ON fa.pessoa_id = p.id
WHERE p.igreja_id = :tenantIgrejaId
  AND p.status = 'ATIVO'
  AND p.deleted_at IS NULL
  AND (COALESCE(fc.presencas_celula, 0) + COALESCE(fa.presencas_agenda, 0)) > 0
ORDER BY total_presencas_geral DESC, assiduidade_geral_pct DESC, presencas_celula DESC, p.nome_completo ASC
LIMIT :limit;
```

### 2.4. Regra de Cálculo: Alerta de Faltas Consecutivas (Radar de Evasão)

O **Radar de Evasão** identifica proativamente jovens com risco de afastamento para ação pastoral imediata, utilizando duas verificações combinadas:

1. **Critério Principal (Células — `>= 3` Faltas Consecutivas):**
   - Para cada membro ativo em `celula_membros` (`ativo = TRUE`), ordenam-se as reuniões da sua célula (`celula_reunioes`) da mais recente para a mais antiga (`ROW_NUMBER() OVER (PARTITION BY celula_id, pessoa_id ORDER BY cr.data_reuniao DESC)`).
   - Contam-se quantas reuniões consecutivas, a partir da mais recente, possuem `presente = FALSE` antes da ocorrência mais recente de `presente = TRUE`.
   - Se a sequência atual de ausências for **`>= 3`**, o jovem entra no Radar de Evasão com `nivel_alerta = 'CRITICO'` (se `>= 5` faltas) ou `'ATENCAO'` (`3` ou `4` faltas).
2. **Critério Complementar (Agenda — Ausência em Eventos Inscritos):**
   - Sinaliza adicionalmente `faltou_ultimo_evento = TRUE` se o jovem tiver inscrição confirmada em evento nos últimos 60 dias com `checkin_em IS NULL` após o término do evento (`ae.fim_em < NOW()`).

```sql
-- Query do Radar de Evasão (Faltas Consecutivas em Células + Último Evento)
WITH chamadas_ordenadas AS (
    SELECT
        cm.celula_id,
        c.nome AS celula_nome,
        cm.pessoa_id,
        cr.data_reuniao,
        crp.presente,
        ROW_NUMBER() OVER (
            PARTITION BY cm.celula_id, cm.pessoa_id
            ORDER BY cr.data_reuniao DESC, cr.created_at DESC
        ) AS rn
    FROM celula_membros cm
    INNER JOIN celulas c ON c.id = cm.celula_id
    INNER JOIN celula_reunioes cr ON cr.celula_id = cm.celula_id
    INNER JOIN celula_reuniao_presencas crp
        ON crp.reuniao_id = cr.id AND crp.pessoa_id = cm.pessoa_id
    WHERE cm.igreja_id = :tenantIgrejaId
      AND cm.ativo = TRUE
      AND c.deleted_at IS NULL
      AND (:celulaId::uuid IS NULL OR cm.celula_id = :celulaId)
),
primeira_presenca AS (
    SELECT
        celula_id,
        pessoa_id,
        MIN(rn) FILTER (WHERE presente = TRUE) AS primeira_rn_presente,
        MAX(rn) AS total_chamadas,
        MAX(data_reuniao) FILTER (WHERE presente = TRUE) AS ultima_presenca_em
    FROM chamadas_ordenadas
    GROUP BY celula_id, pessoa_id
)
SELECT
    pp.pessoa_id,
    p.nome_completo,
    p.telefone,
    pp.celula_id,
    MAX(co.celula_nome) AS celula_nome,
    COALESCE(pp.primeira_rn_presente - 1, pp.total_chamadas) AS faltas_consecutivas,
    pp.ultima_presenca_em,
    CASE
        WHEN COALESCE(pp.primeira_rn_presente - 1, pp.total_chamadas) >= 5 THEN 'CRITICO'
        ELSE 'ATENCAO'
    END AS nivel_alerta
FROM primeira_presenca pp
INNER JOIN pessoas p ON p.id = pp.pessoa_id
INNER JOIN chamadas_ordenadas co ON co.celula_id = pp.celula_id AND co.pessoa_id = pp.pessoa_id
WHERE p.status = 'ATIVO'
  AND p.deleted_at IS NULL
  AND COALESCE(pp.primeira_rn_presente - 1, pp.total_chamadas) >= 3
GROUP BY pp.pessoa_id, p.nome_completo, p.telefone, pp.celula_id, pp.primeira_rn_presente, pp.total_chamadas, pp.ultima_presenca_em
ORDER BY faltas_consecutivas DESC, p.nome_completo ASC;
```

---

## 3. Dashboards Dedicados por Perfil (`ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA`)

Cada perfil visualiza apenas os indicadores pertinentes ao seu escopo de governança, garantindo carregamento rápido e ações diretas sem ruído informacional.

### 3.1. Dashboard do Pastor do Presbitério (`ADMIN_GLOBAL` — Modo `PRESBITERIO`)

Visão executiva consolidada das **13 igrejas locais** somada aos recursos globais (`escopo = 'PRESBITERIO'`).

| **Bloco** | **Componentes / Métricas** | **Fonte de Dados e Regra** |
| :--- | :--- | :--- |
| **KPIs Principais (6 Cards)** | 1. Total de Jovens Ativos (13 igrejas); 2. Células Ativas vs. Inativas (>30 dias); 3. Assiduidade Média do Presbitério (%); 4. Taxa de Cobertura (Jovens sem Célula); 5. Inscritos em Eventos Globais Ativos; 6. Saldo Consolidado (Caixa Presbitério vs. Média Local) | Agregação sem filtro restritivo de `igreja_id`, filtrando `deleted_at IS NULL`. Saldo monetário sempre em `R$` (`NUMERIC(15,2)`). |
| **Gráficos Analíticos (3)** | 1. **Comparativo de Assiduidade por Igreja** (Barras horizontais das 13 unidades); 2. **Evolução Mensal de Presenças e Visitantes** (Linha/Área no período); 3. **Distribuição Financeira Global vs. Local** (Receitas vs. Despesas) | Ordenado do maior para o menor engajamento; clique na barra de uma igreja aciona o `TenantSwitcher` para suporte direto naquela unidade. |
| **Listas Acionáveis (3)** | 1. **Ranking de Saúde das 13 Igrejas** (Jovens, Células Ativas, Assiduidade %); 2. **Células em Risco de Inatividade** (`21+` dias sem reunião); 3. **Transferências Recentes Inter-Igrejas** (`pessoa_transferencias`) | Botão `[Acessar Igreja]` na linha da unidade e `[Ver Detalhes]` das transferências. |

### 3.2. Dashboard do Líder da Juventude Local (`ADMIN_LOCAL` — Modo `LOCAL`)

Visão tática isolada para a `igreja_id` ativa, focada em retenção, integração de visitantes e acompanhamento de células e finanças locais.

| **Bloco** | **Componentes / Métricas** | **Fonte de Dados e Regra** |
| :--- | :--- | :--- |
| **KPIs Principais (6 Cards)** | 1. Jovens Ativos e Visitantes Pendentes de Revisão; 2. Células Ativas / Inativas da Igreja; 3. Assiduidade Geral da Igreja (%); 4. Jovens sem Célula (Oportunidades de Encaixe); 5. Alunos em Turmas / Acompanhamentos Ativos; 6. Saldo Atual do Caixa Local (`R$`) | Estritamente filtrado por `igreja_id = req.tenantIgrejaId`. (`TESOUREIRO_LOCAL` visualiza apenas KPIs financeiros e contagens básicas). |
| **Gráficos Analíticos (3)** | 1. **Assiduidade por Célula da Igreja** (Barras comparativas); 2. **Membros vs. Visitantes nas Reuniões** (Série temporal); 3. **Fluxo Financeiro Mensal Local** (Receitas vs. Despesas em `R$`) | Permite alternar janela (`30d`, `60d`, `90d`, `custom`). |
| **Listas Acionáveis (4)** | 1. **Radar de Evasão da Igreja** (`>= 3` faltas consecutivas); 2. **Ranking Top 10 Mais Presentes**; 3. **Fila de Visitantes e Autocadastros Pendentes** (`PENDENTE_REVISAO`); 4. **Aniversariantes dos Próximos 7 Dias** | Botão direto para `[Aprovar/Vincular a Célula]`, `[Contatar via WhatsApp]` no radar de evasão e `[Lançar Evento]`. |

### 3.3. Dashboard do Líder de Célula (`LIDER_CELULA`)

Visão operacional **Mobile-First**, desenhada para ser consultada e operada em uma tela de celular antes e depois do encontro semanal da célula.

| **Bloco** | **Componentes / Métricas** | **Fonte de Dados e Regra** |
| :--- | :--- | :--- |
| **KPIs Principais (4 Cards)** | 1. Status da Célula (`ATIVO` / `INATIVO` + dias desde última reunião); 2. Assiduidade da Célula no Período (%); 3. Membros Ativos + Visitantes no Período; 4. Membros no Radar de Evasão (`>= 3` faltas) | Restrito estritamente a `celula_id IN req.allowedCelulaIds`. Se liderar mais de uma célula, exibe seletor rápido de célula no topo. |
| **Gráfico Principal (1)** | **Histórico de Presença por Reunião** (Barras empilhadas: Membros Presentes + Visitantes nas últimas reuniões) | Visualização limpa com largura total no mobile. |
| **Listas Acionáveis (3)** | 1. **Radar de Evasão da Célula** (Lista com foto, `faltas_consecutivas` e botão `[WhatsApp]` com alvo >= 44px); 2. **Ranking de Mais Presentes da Célula**; 3. **Próximos Eventos (Presbitério + Local) e Aniversariantes da Célula** | CTA fixo no rodapé (sticky button >= 48px): **`[+ Lançar Frequência Hoje]`** com suporte offline em IndexedDB. |

---

## 4. Contratos de API Analytics (REST + Zod + SQL Otimizado)

Todas as rotas exigem `Authorization: Bearer <access_token>` e passam pelo `TenantGuard` e `RoleGuard`.

### 4.1. Catálogo de Endpoints

| **Método** | **Rota** | **Descrição** | **Papéis Permitidos** |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/dashboard/presbiterio` | Retorna KPIs consolidados das 13 igrejas, comparativo por unidade, células em risco e transferências recentes. | `ADMIN_GLOBAL`, `DIRETORIA_PRESBITERIO` |
| `GET` | `/api/v1/dashboard/igreja` | Retorna KPIs, gráficos, ranking de mais presentes, radar de evasão e filas acionáveis da `igreja_id` ativa. | `ADMIN_GLOBAL` (com `X-Context-Igreja-Id`), `ADMIN_LOCAL`, `TESOUREIRO_LOCAL` (subconjunto financeiro) |
| `GET` | `/api/v1/dashboard/celula/:id` | Retorna KPIs, histórico de reuniões, ranking e radar de evasão de uma célula específica. | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA` (apenas se `:id` estiver em `req.allowedCelulaIds`) |
| `POST` | `/api/v1/celulas/:id/reunioes/sync` | Sincroniza em lote lançamentos de frequência gravados offline no PWA (IndexedDB) de forma idempotente. | `ADMIN_GLOBAL`, `ADMIN_LOCAL`, `LIDER_CELULA` (se em `req.allowedCelulaIds`) |

### 4.2. Schemas de Validação (Zod / TypeScript)

```typescript
// backend/src/modules/dashboard/schemas/dashboard.schemas.ts
import { z } from 'zod';

export const dashboardPeriodoQuerySchema = z.object({
  periodo: z.enum(['30d', '60d', '90d', 'custom']).default('30d'),
  data_inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  data_fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  ranking_limit: z.coerce.number().int().min(1).max(50).default(10),
}).refine(
  (data) => {
    if (data.periodo === 'custom') {
      return Boolean(data.data_inicio && data.data_fim && data.data_fim >= data.data_inicio);
    }
    return true;
  },
  { message: 'Para periodo=custom, informe data_inicio e data_fim válidas (data_fim >= data_inicio).' }
);

export const celulaReuniaoSyncSchema = z.object({
  reunioes: z.array(
    z.object({
      local_id: z.string().uuid(),
      data_reuniao: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      tema: z.string().max(200).optional().nullable(),
      qtd_visitantes: z.number().int().min(0).default(0),
      presencas: z.array(
        z.object({
          pessoa_id: z.string().uuid(),
          presente: z.boolean(),
        })
      ),
      criado_em: z.string().datetime(),
    })
  ).min(1).max(50),
});
```

### 4.3. Estrutura de Resposta JSON (Exemplos)

**`GET /api/v1/dashboard/igreja?periodo=30d`** (`200 OK`):

```json
{
  "periodo": {
    "tipo": "30d",
    "data_inicio": "2026-11-06",
    "data_fim": "2026-12-06"
  },
  "kpis": {
    "jovens_ativos": 133,
    "visitantes_pendentes_revisao": 4,
    "celulas_ativas": 7,
    "celulas_inativas": 1,
    "assiduidade_celula_pct": 78.45,
    "assiduidade_agenda_pct": 84.00,
    "assiduidade_geral_pct": 79.80,
    "pessoas_sem_celula": 18,
    "alunos_ensino_ativos": 24,
    "saldo_atual_centavos_ou_decimal": "2331.45"
  },
  "graficos": {
    "assiduidade_por_celula": [
      { "celula_id": "uuid-1", "nome": "Lighthouse Connect I", "assiduidade_pct": 86.50, "total_reunioes": 4 }
    ],
    "serie_presencas_visitantes": [
      { "semana": "2026-11-16", "membros_presentes": 92, "visitantes": 11 }
    ]
  },
  "ranking_mais_presentes": [
    {
      "pessoa_id": "uuid-p1",
      "nome_completo": "Abigail dos Santos Neves Reis",
      "foto_url": null,
      "presencas_celula": 4,
      "presencas_agenda": 2,
      "total_presencas_geral": 6,
      "assiduidade_geral_pct": 100.0
    }
  ],
  "radar_evasao": [
    {
      "pessoa_id": "uuid-p9",
      "nome_completo": "Lucas Almeida",
      "telefone": "+5511999990000",
      "celula_id": "uuid-1",
      "celula_nome": "Lighthouse Connect I",
      "faltas_consecutivas": 4,
      "ultima_presenca_em": "2026-11-03",
      "nivel_alerta": "ATENCAO"
    }
  ]
}
```

### 4.4. Otimização de Performance e Códigos de Erro

- **Índices Cobertos:** As queries de analytics utilizam os índices já definidos em `00-DB-SCHEMA-GLOBAL.md` (`idx_celula_reunioes_igreja_data`, `idx_presencas_pessoa`, `idx_agenda_inscricoes_evento`, `idx_pessoas_status`) evitando *sequential scans* mesmo ao consolidar as 13 igrejas.
- **Execução Paralela no Service:** O `DashboardService` dispara as consultas independentes (KPIs, Ranking, Radar de Evasão, Séries Temporais) em `Promise.all(...)` reutilizando conexões do pool PostgreSQL.
- **Erros Padronizados:**
  - `400 Bad Request`: `periodo=custom` sem datas válidas ou intervalo superior a 366 dias.
  - `403 Forbidden`: Usuário local tentando acessar `GET /api/v1/dashboard/presbiterio`, `LIDER_CELULA` tentando acessar `GET /api/v1/dashboard/igreja` ou `celula/:id` fora de `req.allowedCelulaIds`.
  - `404 Not Found`: `celula/:id` inexistente ou pertencente a outro tenant.

---

## 5. Checklist de Tarefas Atômicas (Sprint 6 — Execução na IDE)

Execute as tarefas abaixo sequencialmente após concluir as Sprints 0 a 5, validando tipagem e testes antes de avançar.

### Fase 1: Database & Índices Analíticos

1. **Task 01 — Revisão de Índices e Tabela de Idempotência Offline:** Verificar a presença dos índices de `celula_reunioes`, `celula_reuniao_presencas` e `agenda_evento_inscricoes` e adicionar coluna opcional `offline_local_id UUID UNIQUE` em `celula_reunioes` (via migration incremental `007_add_offline_sync_id.sql`) para garantir idempotência na sincronização PWA.

### Fase 2: Repository & Service (Analytics + Sync)

2. **Task 02 — `DashboardRepository` (`src/modules/dashboard/repositories/dashboard.repository.ts`):** Implementar queries SQL otimizadas para KPIs consolidados do Presbitério, KPIs da Igreja Local, KPIs da Célula, Assiduidade (%), Ranking de Mais Presentes e Radar de Evasão (`>= 3` faltas consecutivas com Window Functions).
3. **Task 03 — `DashboardService` e `CelulaSyncService`:** Implementar resolução de janela temporal (`30d`, `60d`, `90d`, `custom` com teto de 366 dias), execução paralela via `Promise.all`, validação de acesso por `allowedCelulaIds` e processamento idempotente em lote de chamadas offline (`offline_local_id`).

### Fase 3: Controller, Schemas Zod & Testes

4. **Task 04 — `dashboard.schemas.ts` e `DashboardController`:** Expor `GET /api/v1/dashboard/presbiterio`, `GET /api/v1/dashboard/igreja`, `GET /api/v1/dashboard/celula/:id` e `POST /api/v1/celulas/:id/reunioes/sync` protegidos por `TenantGuard` e `RoleGuard`.
5. **Task 05 — Testes de Cálculo Analítico e Segurança Cross-Tenant:** Testar cálculo exato de Assiduidade (%) com divisões por zero retornando `null`, ordenação/desempate do Ranking, detecção exata de 3 e 5 faltas consecutivas no Radar de Evasão, idempotência do sync offline e bloqueio `403` para acessos fora do escopo.

### Fase 4: Frontend PWA, Dashboards & Mobile-First

6. **Task 06 — Configuração PWA e Manifesto Dinâmico:** Configurar `vite-plugin-pwa` com Workbox (`NetworkFirst` para células, `StaleWhileRevalidate` para dashboards/agenda), endpoint de manifesto dinâmico por igreja e atualização dinâmica de `theme-color`.
7. **Task 07 — Motor IndexedDB de Chamada Offline (`offline-celula-db.ts`):** Implementar persistência local de chamadas em `celula_chamadas_pendentes`, banner de pendências e sincronização automática ao recuperar conexão.
8. **Task 08 — Telas de Dashboard (`Presbiterio`, `Igreja`, `Celula`) e `BottomNav`:** Implementar os 3 dashboards responsivos com filtro de período (`30d | 60d | 90d | custom`), gráficos responsivos, Ranking, Radar de Evasão com ação rápida WhatsApp e `BottomNav` mobile com touch targets `>= 44px`.
