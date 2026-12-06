---
name: presbiterio-regras-modulos
description: Mapa de integrações e dependências entre os 5 módulos do sistema (Pessoas, Grupos/Células, Ensino, Financeiro e Agenda/Eventos) e gatilhos de notificação no contexto das 13 igrejas do Presbitério. Carregue antes de implementar regras de negócio ou alterar entidades compartilhadas para evitar que um módulo quebre o outro.
---

# Regras de Integração Entre os 5 Módulos

O sistema é composto por 5 módulos operacionais interconectados ao núcleo **Core (Presbitério, Igrejas, Usuários/RBAC)**. O módulo **Pessoas** atua como Master Data Management (MDM) central. Respeite rigorosamente as fronteiras e contratos abaixo.

## 1. Pessoas (MDM Central) ↔ Core e Transferências

- **Fonte única da verdade:** Todos os módulos (`Grupos`, `Ensino`, `Financeiro`, `Agenda`) referenciam `pessoas.id` — nunca duplique nome, CPF ou e-mail de membros como texto solto em outros módulos.
- **Qualidade de dados na entrada:**
  - Não pré-selecione `genero` como masculino por padrão (exija seleção explícita ou `NAO_INFORMADO`).
  - Normalize telefones (E.164), valide sintaxe de e-mail e CEP, e impeça inconsistências óbvias (ex: estado civil `CASADO` para menor de idade sem validação).
  - Cadastros oriundos de links públicos devem passar por fila/detecção de duplicidade (fuzzy matching por nome/telefone/e-mail) antes de efetivar na base ativa.
- **Fluxo de Transferência entre as 13 Igrejas:**
  1. Atualiza `pessoas.igreja_id` para a igreja de destino.
  2. Grava o histórico em `pessoa_transferencias` (`igreja_origem_id`, `igreja_destino_id`, `autorizado_por_usuario_id`, `motivo`).
  3. Desativa vínculos ativos em `celula_membros` na igreja de origem (`ativo = FALSE`, `data_saida = CURRENT_DATE`) preservando o histórico de presença anterior.
  4. **Preserva integralmente** o `usuarios.id`, histórico acadêmico e certificados do módulo **Ensino**, e comprovantes/inscrições anteriores.

## 2. Pessoas ↔ Grupos / Células

- **Vínculo N:N com histórico:** A participação em células ocorre via `celula_membros` com `funcao` (`LIDER`, `CO_LIDER`, `ANFITRIAO`, `MEMBRO`, `VISITANTE`), `data_entrada`, `data_saida` e `ativo`.
- **Liderança escalável:** Não crie dropdowns planos carregando 100% da tabela `pessoas` no HTML nem limite o modelo a colunas fixas (`lider_1`..`lider_4`). Use busca paginada assíncrona filtrada por `igreja_id` e registre as funções em `celula_membros`.
- **Visitantes cadastrados pela célula:** Um `LIDER_CELULA` pode cadastrar visitantes vinculados à sua `celula_id` e `igreja_id` (`status = 'VISITANTE'`), alimentando a lista de revisão/integração da igreja local.
- **Regra automática de 30 dias:** Uma célula é considerada **Ativa** se possuir reunião/frequência registrada nos últimos 30 dias (`ultima_reuniao_em`); após 30 dias sem lançamento, passa a **Inativa** (com alerta preventivo sugerido aos 21 dias e alerta de evasão após 3 ausências consecutivas do membro).
- **Relatórios cruzados:** `Pessoas sem grupos` cruza `pessoas` ativas da `igreja_id` que não possuem vínculo ativo em `celula_membros`; `Pessoas X Visitantes` distingue membros vinculados de visitantes na reunião.

## 3. Pessoas & Grupos ↔ Ensino

- **Três frentes independentes e integráveis:**
  1. **Estudos:** Repositório de materiais (séries/temporadas) que pode existir sem escolas/turmas e pode ser vinculado a reuniões de células (`Grupos`).
  2. **Escolas e Turmas:** Hierarquia `Escola -> Turma -> Matrículas` (`ALUNO` / `PROFESSOR`), com estados da turma: `PREPARANDO`, `EM_ANDAMENTO`, `PAUSADA`, `FINALIZADA`.
  3. **Acompanhamento Pessoal (Discipulado):** Distingue `LIDER` (mentor) de `MEMBRO` (acompanhado), com `progresso_percentual` (0 a 100), `data_limite` e estados `EM_ANDAMENTO`, `CONCLUIDO`, `ATRASADO`.
- **Escopo Híbrido no Presbitério:**
  - `ADMIN_GLOBAL` cria trilhas/cursos globais (`escopo = 'PRESBITERIO'`).
  - `ADMIN_LOCAL` cria cursos/turmas locais (`escopo = 'LOCAL'`) e inscreve jovens da sua igreja em cursos globais.
  - `PROFESSOR_ENSINO` gerencia aulas, chamadas e notas apenas das turmas onde está vinculado.
  - `LIDER_CELULA` possui leitura do progresso de ensino dos membros da sua célula.

## 4. Pessoas & Agenda ↔ Financeiro

- **Contatos Financeiros vs. Pessoas:**
  - Fornecedores e parceiros (PF/PJ) ficam na tabela de contatos financeiros (`financeiro_contatos`).
  - Contribuições, dízimos, ofertas ou taxas de inscrição de jovens vinculam opcionalmente `pessoa_id` -> `pessoas(id)`, permitindo que o `MEMBRO` visualize apenas seus próprios comprovantes/inscrições e o `TESOUREIRO_LOCAL` consulte `pessoas` em modo somente leitura para vincular lançamentos.
- **Eventos Pagos (Agenda ↔ Financeiro):**
  - Eventos com cobrança (`pago = TRUE`, via PIX, Cartão ou Boleto) vinculam o evento a um centro de custo financeiro e conectam cada inscrição (`agenda_evento_inscricoes`) à respectiva transação financeira (`transacao_financeira_id`).
- **Regimes e Integridade:**
  - Transações usam `status` (`PAGO` vs. `PENDENTE`), `data_competencia`, `data_vencimento` e `data_pagamento`.
  - Orçamentos anuais suportam regime `CAIXA` ou `COMPETENCIA` e versionamento (`RASCUNHO`, `APROVADO`, `ENCERRADO`, `CANCELADO`), sempre exibindo moeda local (`R$`, nunca `US$`).
  - Contas bancárias/caixas devem possuir `saldo_inicial` estruturado (evitando lançar despesas artificiais de ajuste).

## 5. Agenda & Eventos ↔ Grupos & Presbitério

- **Separação Calendário vs. Eventos:**
  - **Calendário:** Atividades rotineiras e recorrentes (suporte a `RRULE` RFC 5545), com visualização unificada de eventos publicados e reuniões de células.
  - **Eventos:** Fluxo completo com vagas (`limite_vagas`), status (`RASCUNHO`, `PUBLICADO`, `ARQUIVADO`), clonagem (`evento_origem_id` reiniciando como `RASCUNHO`), pagamentos e check-in via QR Code (`codigo_checkin` único, com suporte offline-first).
- **Visibilidade Híbrida:** Eventos criados pelo `ADMIN_GLOBAL` com `escopo = 'PRESBITERIO'` ficam visíveis automaticamente no calendário das 13 igrejas locais; eventos com `escopo = 'LOCAL'` ficam restritos à `igreja_id` criadora.

## 6. Gatilhos Obrigatórios de Notificação (`NotificationService`)

Sempre que implementar ou alterar os fluxos abaixo, invoque o `NotificationService` (`docs/09-SDD-NOTIFICACOES-PUSH.md`) de forma não-bloqueante após o commit da operação, respeitando deduplicação e não auto-notificação (`atorUsuarioId`):

1. **Ensino (`EstudoService`):** Ao criar um estudo em `ensino_estudos`, chame `notificarNovoEstudo` (notifica `LIDER_CELULA` da `igreja_id` se `LOCAL`, ou das 13 igrejas se `PRESBITERIO`).
2. **Pessoas (`AniversariantesCronJob` — `08:00`):** Diariamente às 08h00 (`America/Sao_Paulo`), chame `notificarAniversarianteDoDia` para cada membro ativo aniversariante (notifica `LIDER_CELULA` das células onde participa + `ADMIN_LOCAL` da igreja, excluindo o próprio aniversariante).
3. **Grupos (`CelulaReuniaoService`):** Ao salvar relatório/frequência de célula (online ou via `/reunioes/sync`), chame `notificarRelatorioCelulaPreenchido` (notifica `ADMIN_LOCAL` da igreja + `ADMIN_GLOBAL`).
4. **Agenda (`EventoService`):** Ao publicar (`status = 'PUBLICADO'`) um evento com `escopo = 'PRESBITERIO'`, chame `notificarNovoEventoGlobal` (notifica `ADMIN_LOCAL` e `LIDER_CELULA` das 13 igrejas). Não dispare notificações para eventos salvos como `RASCUNHO`.