# Pipeline 3 — Evolução UX: galeria vs console atual

**Data**: 2026-09-18 · **Tipo**: documentação UX (sem alteração de componentes React)  
**VM de leitura**: `lab-a` / `10.0.2.82` (só leitura de repo; **proibido** I/O labs)  
**VMs autorizadas**: nenhuma (doc-only) · **VMs proibidas**: `.80`, `.81`, `.84`, `.85`, `.86`, hardware RB5009

> Este relatório **não** fecha itens de `docs/backlog.md`. IDs `B-039+` abaixo são **propostas** para o PM incorporar (ou rejeitar) no backlog oficial.

---

## 1. Fontes de intenção de produto

| Fonte | Papel | Status |
| --- | --- | --- |
| `docs/apresentacao/netops-galeria-telas.html` (+ `.pdf`) | Galeria formal de telas (25 slides / ~23 telas de produto) | **Existe** |
| `docs/apresentacao/imagens/*.png` | Ilustrações de referência visual | **Existe** |
| `docs/apresentacao/linguagem-visual.md` | Meta explícita: app deve parecer a galeria; console atual é intermediário | **Existe** |
| `.cursor/rules/netops-ui-galeria.mdc` | Regra de agente para redesign alinhado à galeria | **Existe** |
| `docs/product/PRD-NetOps-MVP.md` | Jornadas NOC, inventário, automação, Batfish, Copiloto, saúde | Canônico |
| `specs/004-copiloto-consulta-diagnostico/ux-spec.md` | UX Copiloto (rota + drawer, envelopes) | Canônico Inc 4 |
| `docs/reports/2026-09-17-ux-jornada-leitura-routeros.md` | Proposta UX leitura RouterOS (UX-R1…R7) | Proposta aberta |
| Mobbin / refs externas no repo | Busca por `mobbin` / wireframes externos | **Gap: zero menções** |

### Gap de galeria (declarado)

Não há “lacuna de galeria formal”: o material de apresentação **é** a galeria de produto. O gap real é outro:

1. **Console atual ≠ ilustrações** — densidade utilitária (tabelas/`border-neutral-800`) vs NOC com KPI/cards/esmeralda (`linguagem-visual.md`).
2. **Telas de produto na galeria sem rota ou sem nav** — Painel, Batfish, Diff, Centro operacional; `/saude`, `/alertas`, `/usuarios` existem no código mas **não** entram no shell `OrgNav`.
3. **Telas no app ausentes da galeria** — `/destinos` (allowlist tenant) não tem slide; saúde AWX Lab é badge em `/automacao`, não slide dedicado.

Copy de produto complementar: PRD §§ inventário/perfil, automação/AWX/Batfish, Copiloto, saúde de conectores.

---

## 2. Mapa das telas atuais (escopo Pipeline 3)

Paths sob `apps/web`. Shell: `app/(org)/layout.tsx` → `OrgNav` + `CopilotoLauncher`.

### 2.1 Inventário de rotas vs galeria vs nav

| Área | Rota atual | Componente principal | Na galeria? | No `OrgNav`? | Notas |
| --- | --- | --- | --- | --- | --- |
| Dispositivos (lista) | `/dispositivos` | `dispositivos/page.tsx` → `dispositivos-painel.tsx` | Sim (layout omitido neste snapshot) | Sim | Lista + formulários + sync/reconciliação no mesmo painel |
| Perfil dispositivo | *(sem rota `/dispositivos/[id]`)* | Detalhe embutido no painel | Sim (`netops-dispositivo-perfil.png`) | — | Galeria assume perfil dedicado com inventário/interfaces/backup/ações |
| Automação lista | `/automacao` | `planos-ui` (`PlanosLista`) + `AwxSaudeBadge` | Sim (`netops-automacao-lista.png`) | Sim | Criar plano + lista; badge AWX se `automation.awx.health.read` |
| Automação detalhe | `/automacao/[id]` | `planos-ui` (`PlanoDetalhe`) | Sim (preview / aprovação / execução) | — | Preview + SoD + SC-134 + ações; **sem** tela Batfish / Diff dedicadas |
| Credenciais | `/credenciais` | `credenciais/page.tsx` + form | Sim | Sim | Metadados only; copy SR-007/008 explícita |
| Destinos | `/destinos` | `destinos/page.tsx` + tabela/form | **Não** | Sim | Allowlist tenant; B-036 UI remoção já resolvido no backlog |
| Saúde plataforma | `/saude` | `saude/page.tsx` | Sim | **Não** | Componentes + bloco conectores/dispositivos |
| Saúde AWX Lab | *(badge em `/automacao`)* | `awx-saude-badge.tsx` | Não (slide genérico de conectores) | — | Somente-leitura; sem URL/token (SR-114) |
| Copiloto | `/copiloto` + drawer | `copiloto-workspace` / `copilot-drawer` | Sim | Sim (+ launcher) | Alinhado a ux-spec §1; visual ainda console |
| Painel operacional | *(inexistente)* | — | Sim (`visão de produto`) | — | KPI cobertura/backup/jobs + timeline |
| Batfish | *(inexistente UI)* | — | Sim | — | Pré-mudança na galeria; API/fluxo parcial no backend |
| Diff config | *(inexistente UI)* | — | Sim | — | Oxidized / backup |
| Alertas / timeline | `/alertas` (existe) | — | Sim | **Não** | Fora do nav atual |
| Usuários | `/usuarios` (existe) | — | Sim | **Não** | Fora do nav atual |
| Ambientes / Conectores / Auditoria | `/ambientes`, `/conectores`, `/auditoria` | — | Sim | Sim | Fora do escopo profundo deste pipeline; listados para contexto |

### 2.2 Resumo do estado UX por superfície

**Dispositivos** — Funcional para cadastro/validação/identidade/sync; densidade de tabela; sem shell NOC; perfil não é página própria; jornada READ RouterOS ainda proposta (`UX-R1…R7`).

**Automação (`planos-ui`)** — Jornada intenção → preview → submissão → 4 olhos → executar com playbook/janela; `sod_policy` read-only; banner SC-134 para RouterOS VLAN; badge AWX no listagem. Falta polimento de conflito (ver **B-028**), painéis Batfish/Diff, e layout “galeria”.

**Credenciais** — Intenção de produto já correta (sem valor de segredo); visual ainda tabela mínima.

**Destinos** — Necessário operacionalmente; fora da galeria de apresentação.

**Saúde AWX** — Badge coerente com linguagem-visual parcial (`#141416` / teal); não unificado com `/saude`.

**Copiloto** — Rota + drawer presentes; envelopes/fatos no código; o layout de referência foi omitido neste snapshot público.

---

## 3. Diferenças UI atual vs intenção (galeria + PRD)

| Tema | Intenção (galeria / PRD / specs) | Atual | Severidade |
| --- | --- | --- | --- |
| Linguagem visual | Escuro operacional, cards `#141416`, acento `#5eead4`, densidade NOC | Console utilitário: `border-neutral-800`, poucas cards | P0 visual |
| Shell / navegação | Nav superior + escopo + atalhos de operação | Nav parcial; faltam Saúde/Alertas/Usuários; sem Painel | P0 IA |
| Painel | Cobertura, backup, mudanças, jobs, timeline | Rota inexistente | P0 produto |
| Perfil dispositivo | Página dedicada: inventário, interfaces, backup, ações (coletar/diff/plano/Copiloto) | Tudo no painel monolítico | P1 |
| Automação preview | Impacto estruturado, Batfish, sem config bruta | Preview textual + conflitos; sem Batfish UI | P0/P1 |
| Aprovação / execução | Painéis distintos (galeria slides 18–19) | Mesma página com blocos condicionais | P1 |
| Diff / Oxidized | Diff mascarado, categorias | Sem UI | P1/P2 |
| Credenciais | Só metadados, rotação/revogação | Já alinhado em regra; visual pobre | P2 visual |
| Destinos | (não ilustrado) | Existe e é crítico para allowlist | Gap galeria |
| Copiloto | Workspace rico + evidências | Funcional; layout “caixa com borda” | P1 |
| Saúde unificada | Plataforma + conectores + ações sugeridas | `/saude` ok; fora do nav; AWX separado | P1 |

Itens de backlog **já existentes** relevantes (referência, **não fechar**):

- **B-027** — ocultar `intent_text` para `leitor` (W7-CorteB / T947)
- **B-028** — E2E reprovar/cancelar + feedback conflito (próximo pacote UX / T948)
- **B-036** — UI destinos remoção (**RESOLVIDO**)
- Proposta RouterOS: `docs/reports/2026-09-17-ux-jornada-leitura-routeros.md` (UX-R1…R7)

---

## 4. Notas fail-closed (invariantes de UI — não negociáveis)

Estas regras **permanecem** em qualquer evolução visual. Bug óbvio de doc: nenhum encontrado que exija patch de código nesta wave.

| Invariante | Onde vive hoje | Regra para backlog UX |
| --- | --- | --- |
| **Sem segredos na UI** | Credenciais (SR-007/008); preview automação (“credenciais não são exibidas”); AWX badge sem URL/token (SR-114); Copiloto sem escrita | Proibido campo de senha mascarada “para mostrar”; proibido toast/log com valor; copy sempre “rotação, não leitura” |
| **`sod_policy` read-only** | `planos-ui` `data-testid="sod-policy"`; ADR-0039 C; trigger D-5-07 | UI **exibe** `lab_rbac` \| `strict`; **nunca** input/select no create/update; copy explica lab vs strict |
| **Banner SC-134** | `PainelSc134Operacional` (`data-testid="sc134-operacional-banner"`) em preview VLAN e ao selecionar playbook RouterOS | Manter banner âmbar + checklist; não sugerir abrir firewall nem cadastrar WRITE; distinguir SC-134-R (leitura) de SC-134 (escrita) no copy se evoluir |
| Auditoria fail-closed | Fora da UI visual, mas recusas RBAC usam estados `[SEM PERMISSÃO…]` | Negativas explícitas, sem stack trace / oráculo |

---

## 5. Backlog priorizado (propostas)

### P0 — bloquear percepção de produto / jornada crítica

| ID proposto | Título | Escopo | Ref |
| --- | --- | --- | --- |
| **B-039** | Shell NOC: incluir Saúde, Alertas e Usuários no `OrgNav` (RBAC já existe) | IA / discoverability | Galeria slides 11–13, 23; `layout.tsx` |
| **B-040** | Rota `/` ou `/painel` operacional (KPIs + atalhos; sem inventar métricas sem contrato) | Produto | Galeria slide 06; PRD cobertura/jobs |
| **B-041** | Pacote visual fase 1: tokens da galeria no shell + páginas P0 (dispositivos, automação, copiloto) **sem** mudar contratos | Visual | `linguagem-visual.md` |
| **B-042** | Automação: fechar feedback de conflito / submissão bloqueada + E2E (implementar o que **B-028** já descreve) | UX+teste | **B-028** / T948 |
| **B-043** | Banner SC-134 + copy W4-C: estados READ vs WRITE claros no detalhe do plano (só copy/layout; sem liberar escrita) | Piloto | SC-134 / 0045; banner já existe |

### P1 — fechar gaps de jornada da galeria

| ID proposto | Título | Escopo | Ref |
| --- | --- | --- | --- |
| **B-044** | Perfil de dispositivo em rota dedicada `/dispositivos/[id]` (extrair do painel) | IA | Galeria slide 09; PRD perfil |
| **B-045** | Painéis distintos Preview / Aprovação / Execução (tabs ou seções com âncora; mesmo `[id]`) | Automação | Galeria 16–19 |
| **B-046** | Superfície Batfish (read-only) quando resultado existir na API | Automação | Galeria 17; PRD §6 |
| **B-047** | Copiloto: layout workspace alinhado à galeria + cartões de evidência (ux-spec §§3–5) | Assistência | Galeria 24; ux-spec |
| **B-048** | Unificar percepção de saúde: link `/saude` ↔ badge AWX; “dado velho marcado como velho” | Operação | Galeria 11–12 |
| **B-049** | Jornada visual READ RouterOS (adotar UX-R1…R7 após aprovação PM) | Dispositivos | Relatório 2026-09-17 |
| **B-050** | Ocultar `intent_text` para leitor na UI (espelhar **B-027**) | RBAC UX | **B-027** / T947 |

### P2 — polish e gaps secundários

| ID proposto | Título | Escopo | Ref |
| --- | --- | --- | --- |
| **B-051** | Slide/galeria para `/destinos` (doc apresentação) | Galeria | Gap §1 |
| **B-052** | Diff de configuração (Oxidized) mascarado | Backup | Galeria 20; PRD |
| **B-053** | Centro operacional / timeline unificada (alertas + automação + coleta) | Operação | Galeria 14 |
| **B-054** | Credenciais / Destinos: cards + densidade NOC (regra de segredo intacta) | Visual | Galeria 22 |
| **B-055** | Avaliar Mobbin ou refs externas **só** se PM quiser benchmark; hoje zero no repo | Pesquisa | Gap Mobbin |

---

## 6. Wireframes ASCII / seções de layout

### 6.1 Shell alvo (após B-039 / B-041)

```
┌──────────────────────────────────────────────────────────────────────────┐
│ NetOps   Ambientes  Dispositivos  Credenciais  Destinos  Conectores     │
│          Automação  Saúde  Alertas  Auditoria  Usuários  Copiloto       │
│                                          Org · Ambiente   [Sair]         │
├──────────────────────────────────────────────────────────────────────────┤
│  [conteúdo da rota]                                      ┌─ drawer ─┐   │
│                                                          │ Copiloto │   │
│                                                          └──────────┘   │
└──────────────────────────────────────────────────────────────────────────┘
```

### 6.2 `/painel` (proposta B-040)

```
┌─ Painel operacional ─────────────────────────────────────────────────────┐
│  [Cobertura]  [Backup fresco]  [Mudanças 24h]  [Jobs AWX]                 │
│  ┌─ Linha do tempo ──────────────┐  ┌─ Saúde rápida ──────────────────┐ │
│  │ alerta · diff · sync · plano  │  │ Plataforma [OK]  AWX Lab […]    │ │
│  └───────────────────────────────┘  │ Conectores [DEGRADADO] + ação   │ │
│  Atalhos: Dispositivos s/ validação · Planos aguardando · Destinos     │ │
└──────────────────────────────────────────────────────────────────────────┘
```

### 6.3 `/dispositivos` → detalhe (B-044)

```
Lista                         Perfil /dispositivos/{id}
┌──────────────┐              ┌─ Cabeçalho: nome · vendor · [VALIDADO] ─┐
│ filtros      │              │ Inventário | Interfaces | Backup | Ações │
│ tabela       │  ────────►   │ Identidade (FP) · SC-134-R hint          │
│ + cadastrar  │              │ [Validar] [Copiloto] [Criar plano*]      │
└──────────────┘              │ *plano só se WRITE autorizado            │
                              └──────────────────────────────────────────┘
```

### 6.4 `/automacao/[id]` (B-045 + B-043)

```
┌─ Plano {id}  [Aguardando aprovação] ──────────────────────────────┐
│ sod_policy: strict | lab_rbac          (somente leitura)           │
│ ── Preview ── Aprovação ── Execução ── (Batfish se houver) ─────── │
│ Preview: impacto · steps · conflitos · SEM config bruta            │
│ Se RouterOS VLAN:                                                  │
│   ┌─ SC-134 banner (âmbar) ─────────────────────────────────────┐ │
│   │ Gate processual · checklist · sem WRITE pela UI             │ │
│   └─────────────────────────────────────────────────────────────┘ │
│ Aprovação: justificativa · Aprovar / Reprovar (SoD)                │
│ Execução: playbook · janela · Executar · Cancelar · Rollback       │
│ Conflito bloqueante: banner vermelho “submissão bloqueada” (B-028) │
└────────────────────────────────────────────────────────────────────┘
```

### 6.5 `/credenciais` e `/destinos` (P2 visual)

```
Credenciais                         Destinos
┌─ KPI: N ativas ─┐                 ┌─ KPI: N entradas ─┐
│ form cadastro   │                 │ form host         │
│ tabela meta     │                 │ tabela + remover  │
│ NUNCA valor     │                 │ (não é nftables)  │
└─────────────────┘                 └───────────────────┘
```

### 6.6 Saúde AWX + `/saude` (B-048)

```
/automacao                          /saude
┌─ AWX Lab — Saudável  vX  ↺ ─┐    ┌─ Agregado [OK|DEGRADADO] ────────┐
│ (sem URL/token)              │    │ Banco · Trilha · Cofre · Worker   │
└──────── link “Ver /saude” ───┘    │ Conectores (se connector.read)    │
                                    │ Dispositivos (resumo estados)     │
                                    └───────────────────────────────────┘
```

### 6.7 `/copiloto` (B-047)

```
┌─ Copiloto · Org · Ambiente ─────────────────────────────────────────┐
│ Histórico conversas │  Mensagens (fato/inferência/indisponível)     │
│                     │  Cartões evidência + frescor                  │
│                     │  Checklist recomendações (sem Executar)       │
│                     │  [ input consulta ]                           │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 7. Ordem sugerida de execução (após aprovação PM)

1. **B-039** (nav) — baixo risco, alto impacto de discoverability.  
2. **B-042** / **B-028** — fecha pacote UX automação já classificado MVP.  
3. **B-041** tokens shell — desbloqueia percepção “galeria”.  
4. **B-040** painel — só com definição mínima de métricas (contrato ou read-only de APIs existentes).  
5. **B-043** copy SC-134 — acompanha piloto WRITE quando autorizado; UI já tem banner.

Não avançar implementação visual que altere RBAC, contratos, segredos ou gates SC-134 sem parada obrigatória (`CLAUDE.md`).

---

## 8. Entrega desta wave

| Artefato | Path |
| --- | --- |
| Este relatório | `docs/reports/2026-09-18-ux-backlog-galeria-vs-atual.md` |
| Galeria formal | `docs/apresentacao/netops-galeria-telas.html` |
| Linguagem visual | `docs/apresentacao/linguagem-visual.md` |

**Alterações de código UI**: nenhuma.  
**Commit**: não solicitado / não realizado.  
**I/O labs**: não executado.
