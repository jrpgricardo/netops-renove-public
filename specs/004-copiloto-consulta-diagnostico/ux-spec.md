# UX Spec — NetOps Copilot (Incremento 4)

**Idioma**: pt-BR · **Base**: `apps/web` Princípio VII · **Spec**: [spec.md](./spec.md)

---

## 1. Posicionamento na shell org

### Modelo
- **Rota dedicada**: `/copiloto` em `app/(org)/copiloto/` — tela principal do assistente.
- **Painel lateral persistente** (drawer à direita, ~400px desktop / full-screen mobile): acionado por botão fixo **"Copiloto"** visível em todas as rotas `(org)/*` quando `copilot.query` permitido — **incluindo perfil Leitor** (US5). Sem `copilot.query`, o launcher permanece oculto; com a permissão, Leitor abre o drawer e consulta nos domínios que seu RBAC de leitura já autoriza.
- O painel **não substitui** o conteúdo da página atual; investigação continua nas telas de ação (`/dispositivos`, `/conectores`, etc.).
- **Cabeçalho do painel** exibe escopo ativo: `Organização · Ambiente` (somente leitura) — alinhado a `withPageScope`.
- Tecla **Esc** fecha o drawer; foco retorna ao elemento que o abriu.

### Hierarquia visual
```
┌─────────────────────────────────────────────────────────────┐
│ [skip link]  Conteúdo da rota org (dispositivos, saúde…)   │
│                                              ┌──────────────┤
│                                              │ Copiloto     │
│                                              │ escopo ativo │
│                                              │ ──────────── │
│                                              │ histórico    │
│                                              │ mensagens    │
│                                              │ input        │
└──────────────────────────────────────────────┴──────────────┘
```

---

## 2. Tipos de mensagem

| Tipo | Quem envia | Visual | Comportamento |
|------|------------|--------|---------------|
| **Usuário** | Operador | Bolha alinhada à direita, fundo `neutral-800` | Texto livre pt-BR; sem anexos no Inc 4 |
| **Assistente** | Copiloto | Bolha à esquerda; corpo markdown sanitizado | Agrupa `answer` + blocos estruturados (fatos, inferências, indisponível, recomendações, evidências) |
| **Sistema** | Plataforma | `font-mono text-sm`, sem bolha — padrão `SemEscopo` | Escopo/permissão: `[SEM PERMISSÃO PARA COPILOTO]`, `[ESCOPO ENCERRADO]`, `[CONSULTA NEGADA]` |

Mensagens de sistema **não** imitam tom conversacional; são estados operacionais explícitos.

---

## 3. Cartões de evidência (`sources[]` / `facts[]`)

Cada evidência é um cartão compacto abaixo da resposta do assistente.

| Campo UI | Origem API | Regra |
|----------|----------|-------|
| **Tipo de fonte** | `source.type` | Rótulo pt-BR: Dispositivo, Validação, Alerta, Conector, Sync, Candidato, Auditoria |
| **Link à entidade** | `source.type` + `source.id` | Navega para rota interna existente (`/dispositivos`, `/alertas`, `/conectores`, `/auditoria`) com âncora/id quando aplicável |
| **correlation_id** | `correlationId` | `font-mono text-xs`; botão **"Copiar ID"** com feedback `[COPIADO]` |
| **Frescor** | `observed_at` / `dataFreshness` | `Atualizado em DD/MM/AAAA HH:mm UTC` — mesmo formato das telas de conectores. **> 24 h**: badge `Desatualizado` (`text-amber-600`). **> 7 dias**: badge `Arquivo` (`text-neutral-500`) + cartão não serve de base para conclusão operacional |

Cartão: `border border-neutral-800 p-3`; ícone + rótulo textual do tipo (nunca só cor).

---

## 4. Distinção visual — Fato / Inferência / Indisponível

**Regra Princípio VII**: rótulo textual obrigatório; cor é reforço, não canal único.

| Classe | Rótulo | Ícone sugerido | Cor de acento | Conteúdo |
|--------|--------|----------------|---------------|----------|
| **Fato** | `[FATO]` | ● sólido | `emerald-600` borda esquerda | Dado citado com referência à fonte |
| **Inferência** | `[INFERÊNCIA]` | ◐ meio | `amber-600` borda esquerda | Hipótese; exibe `confidence`: Alta / Média / Baixa |
| **Indisponível** | `[INDISPONÍVEL]` | ○ vazio | `neutral-600` borda tracejada | Motivo: permissão, não encontrado, fora de escopo, política, **`stale_data` (> 7 dias)** para conclusões operacionais |

Blocos empilhados na ordem: **Fatos → Inferências → Indisponível → Recomendações**.

---

## 5. Recomendações — checklist humano-no-circuito

- Renderizar `recommendations[]` como **lista `<ul>` com checkboxes desabilitados** (apenas visual de checklist).
- **Proibido**: botões "Executar", "Sincronizar", "Validar", links `POST`, ou deep-links que disparem mutação.
- Copy introdutório fixo: *"Próximos passos sugeridos — execute manualmente nas telas correspondentes:"*
- Itens numerados em linguagem operacional (imperativo suave): "Verificar estado do conector Nautobot em Conectores".
- **Dados desatualizados (> 24 h, ≤ 7 dias)**: copy introdutório alterna para *"Diagnóstico cauteloso — dados possivelmente desatualizados; confirme frescor antes de agir:"*; itens limitados a verificação e coleta (sem prescrição operacional forte).
- **Dados > 7 dias**: `recommendations[]` vazio ou omitido; conclusões operacionais só via bloco `[INDISPONÍVEL]` (`stale_data`).

---

## 6. Estados da interface

### Vazio — sem conversas
```
[COPILOTO PRONTO]
Pergunte sobre dispositivos, validações, alertas, conectores ou reconciliação neste ambiente.
Ex.: "Por que o roteador core está inválido?"
```

### Carregando
- `role="status"` + `aria-live="polite"`: `[CONSULTANDO…]`
- Input e envio desabilitados; indicador na última bolha do assistente (skeleton 2–3 linhas).

### Dados desatualizados — > 24 h e ≤ 7 dias (`dataFreshness.staleWarning`)
- Banner acima da resposta: `[DADOS DESATUALIZADOS]` + `oldestObservedAt` + domínios afetados em `stale_domains[]`.
- Cartões de evidência exibem badge textual **Desatualizado** (não só cor).
- Inferências: confiança máxima **Média**; sufixo *(limitado por frescor dos dados)*; proibido renderizar `alta` quando qualquer fonte citada estiver stale.
- Recomendações: somente checklist de **diagnóstico cauteloso** (§5); sem causalidade forte nem próximos passos prescritivos.

### Dados arquivados — > 7 dias (`unavailable[]` / `stale_data`)
- Domínios com `observed_at` > 7 dias entram em `unavailable[]` com `reason: stale_data` para **conclusões operacionais** — UI renderiza bloco `[INDISPONÍVEL]`: *"Dados com mais de 7 dias — insuficientes para conclusão operacional."*
- Fatos históricos ainda podem aparecer com rótulo **Arquivo** e data explícita; não alimentam inferência causal nem recomendações.
- Sem inferências de alta confiança nem checklist prescritivo derivado dessas fontes.

### Permissão negada
- Mensagem sistema: `[SEM PERMISSÃO PARA COPILOTO]` ou domínio específico em `unavailable[]`: *"Saída bruta de validação indisponível para seu perfil."*
- Sem sugerir existência de dado em outro tenant.

### Falha de auditoria (fail-closed)
- `[CONSULTA NÃO REGISTRADA]` — resposta não exibida; orientar retry ou suporte.

### Sessão / escopo
- Reutilizar padrões `SemEscopo`: `[SESSÃO ENCERRADA]`, `[SEM ACESSO NESTE ESCOPO]`.

---

## 7. Acessibilidade (axe)

### Gate e2e (alinhar `hardening.spec.ts` / `reconciliacao.spec.ts`)
```typescript
new AxeBuilder({ page })
  .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
  .analyze();
// violations.length === 0
```

### Requisitos funcionais
- `lang="pt-BR"` (layout raiz) — pronúncia correta em leitores de tela.
- Skip link existente permanece; drawer recebe `role="complementary"` + `aria-label="Copiloto NetOps"`.
- Área de mensagens: `role="log"` + `aria-live="polite"` (não `assertive` — evita interrupção).
- Input: `<label>` visível ou `aria-label="Pergunta ao Copiloto"`; envio por Enter; foco visível (`focus:ring-2`).
- Cartões evidência: links com texto descritivo ("Abrir dispositivo sw-core-01"), não "clique aqui".
- Fato/Inferência/Indisponível: `aria-describedby` ligando rótulo ao conteúdo.
- Contraste mínimo 4.5:1 (texto `neutral-100` / `neutral-400` sobre `neutral-950`).
- Checklist recomendações: checkboxes `aria-disabled="true"` + texto do item como label.
- Botão copiar correlation_id: `aria-label="Copiar identificador de correlação"` + anúncio `[COPIADO]`.
- Teclado: Tab order lógico; Esc fecha drawer; trap de foco **somente** com drawer aberto.
- Motion: respeitar `prefers-reduced-motion` (sem animação de slide obrigatória).

---

## 8. Fluxos de usuário

### F1 — Consulta rápida no turno
1. Operador em `/dispositivos` abre drawer Copiloto.
2. Digita pergunta sobre dispositivo visível na lista.
3. Assistente responde com fatos (estado validação, origem Nautobot) + link ao registro.
4. Operador copia `correlation_id` para ticket; fecha drawer e age na tela de dispositivos.

### F2 — Diagnóstico com lacunas
1. Engenheiro abre `/copiloto`.
2. Pergunta causa de falha com conector indisponível.
3. UI mostra fatos parciais + `[INDISPONÍVEL]` por domínio + inferências rotuladas com confiança média.
4. Checklist recomenda: verificar conector, revisar credencial (sem executar).
5. Banner de frescor se sync > limiar.

### F3 — Negativa RBAC
1. Analista sem `device.raw_output.read` pede saída SSH.
2. Resposta declara `[INDISPONÍVEL]` por permissão — sem vazar output.
3. Evento auditado; mensagem sistema opcional se `copilot.query` negado globalmente.

### F4 — Correlação alertas
1. Gestor pergunta alertas críticos 24h.
2. Assistente lista fatos de alerta com links; correlaciona dispositivo quando ID resolvível.
3. Evidências separadas por fonte (alerta vs dispositivo).

### F5 — Histórico de conversa
1. Usuário retorna a `/copiloto`; lista conversas do escopo (metadados sanitizados).
2. Seleciona conversa anterior; mensagens re-renderizadas sem prompt bruto.

### F6 — Leitor com escopo limitado (US5)
1. **Leitor** com `copilot.query` em `/dispositivos` abre drawer Copiloto (mesmo launcher dos demais perfis).
2. Pergunta sobre dispositivo no escopo ativo; recebe fatos permitidos por `device.read`.
3. Domínio sem permissão (ex.: conector sem `connector.read`) aparece em `[INDISPONÍVEL]` por permissão — sem vazamento.
4. Sem `copilot.query`, launcher oculto; rota `/copiloto` exibe `[SEM PERMISSÃO PARA COPILOTO]`.

---

## 9. Lista de componentes UI

| Componente | Responsabilidade |
|------------|------------------|
| `CopilotoLauncher` | Botão fixo abrir drawer; visível para qualquer perfil com `copilot.query` (incl. Leitor); oculto caso contrário |
| `CopilotoDrawer` | Shell do painel lateral; escopo, fechar, trap foco |
| `CopilotoPage` | Rota full-page com histórico + chat |
| `ConversaLista` | Metadados conversas do escopo ativo |
| `ChatLog` | `role="log"` — thread de mensagens |
| `MensagemUsuario` | Bolha direita |
| `MensagemAssistente` | Markdown + blocos estruturados |
| `MensagemSistema` | Rótulos mono `[ESTADO]` |
| `BlocoFato` | `[FATO]` + conteúdo + ref fonte |
| `BlocoInferencia` | `[INFERÊNCIA]` + confiança + `based_on` |
| `BlocoIndisponivel` | `[INDISPONÍVEL]` + motivo pt-BR |
| `CartaoEvidencia` | tipo, link entidade, frescor |
| `CorrelationIdCopy` | mono + copiar + feedback |
| `BannerFrescor` | aviso `> 24 h` (desatualizado) vs bloco indisponível `> 7 d` |
| `ChecklistRecomendacoes` | itens não executáveis |
| `ChatInput` | textarea + enviar; estados loading/disabled |
| `EstadoVazioCopiloto` | onboarding + exemplos |
| `SemPermissaoCopiloto` | variante de `SemEscopo` |

### Tokens (reutilizar `dispositivos-painel` / `conectores`)
- Fundo: `bg-neutral-950`, texto `text-neutral-100`, secundário `text-neutral-400`
- Borda: `border-neutral-800`
- Foco: `focus:ring-2 focus:ring-emerald-400`
- Mono estados: `font-mono text-sm`

---

## 10. Diretrizes de copy (pt-BR)

### Tom
- Operacional, direto, sem marketing. Frases completas.
- Termos técnicos do domínio preservados: Nautobot, sync, veredito, candidato, correlation_id.

### Padrões de rótulo mono (estados)
| Situação | Copy |
|----------|------|
| Sem permissão global | `[SEM PERMISSÃO PARA COPILOTO]` |
| Carregando | `[CONSULTANDO…]` |
| Vazio | `[COPILOTO PRONTO]` |
| Stale (> 24 h, ≤ 7 d) | `[DADOS DESATUALIZADOS]` |
| Stale (> 7 d) | `[INDISPONÍVEL]` — *"Dados com mais de 7 dias — insuficientes para conclusão operacional."* |
| Falha auditoria | `[CONSULTA NÃO REGISTRADA]` |
| Copiado | `[COPIADO]` |

### Classes de conteúdo
- **Fato**: voz declarativa — "Última validação em 01/09/2026 retornou veredito Credenciais inválidas."
- **Inferência**: marcar incerteza — "É provável que a credencial precise de rotação." + badge confiança.
- **Indisponível**: explicar regra, nunca valor — "Saída bruta não disponível para seu perfil." / "Dados com mais de 7 dias — insuficientes para conclusão operacional."
- **Recomendação**: imperativo suave — "Revisar último sync do conector em Conectores." Em contexto stale (> 24 h): apenas diagnóstico cauteloso (§5).

### Proibido
- Segredos, tokens, senhas, dumps de configuração integral.
- "Clique para executar", "Posso sincronizar agora".
- Causalidade como fato sem evidência citada.

---

## 11. Rastreabilidade

| Requisito | Seção UX |
|-----------|----------|
| FR-017, FR-018 | §1, §4, §10 |
| FR-014, FR-015, FR-016 | §4, §5, §6, §10 |
| FR-006 | §5 |
| US5 Leitor | §1, F6, `CopilotoLauncher` |
| FR-002, FR-003 | §3 |
| FR-005 | §4, §6 |
| US5 negativa domínio | §2, §6, F3 |
| Princípio VII | §4, §7, §9 |
| PRD §8 evidências | §3, F1 |
