# F1 — ciclo noturno de desenvolvimento (2026-09-20 / 2026-09-21)

| Campo | Valor |
|-------|--------|
| tip_inicial | `54e95f5` (`docs(f1): registrar converge clean 0046/0047 na reconciliação`) |
| ancestor_nao_tip | `76a5335` — E2E anterior; **não** é tip |
| tip_final | `6bd2cd0` (`test(f1): re-coverage pós-integração noturna`) |
| ahead_origin | 106 (local) |
| push | **não** |
| converge | **clean** (0046 e 0047; `tasks.md` intactos) |

> Sem senhas, tokens, JWT, PEM, `.env`, dumps, FP completo ou IP sensível além do inventário oficial.

---

## 1. Tip

`76a5335` é ancestral de `54e95f5`. Histórico **não** reescrito. Documentação que citava `76a5335` como tip foi corrigida em `e545d65`.

## 2. Subagentes, branches e commits integrados

Trabalho de código em worktrees isolados; VMs pesadas só `.80` (coverage) e `.81` (E2E), serializadas. `.83`/`.84` não receberam clone nem gate neste ciclo (B/C rodaram em worktree no host de desenvolvimento).

| Agente | Branch | Commit de entrega | Integração em `main` | Gate da fatia |
|--------|--------|-------------------|----------------------|---------------|
| A higiene | `feature/f1-main-hygiene` | `e545d65` / `667ea77` | `e545d65` | typecheck, lint, unit, contract, trace, gitleaks no tip `54e95f5` |
| B CML | `feature/cml-f1-simulator-hardening` | `e08227a` | `36dd151` | worker: 352 passed, cov 93.52% (pré-merge da fatia) |
| C Forti | `feature/fortios-f1-simulator-hardening` | `ba07d59` | `9b55814` | worker: 353 passed, cov 93.67% (pré-merge da fatia) |
| D UX | `feature/f1-ux-readiness-hardening` | `97a5c12` | `aeb063c` | unit/contract F1 + E2E `.81` 3 passed |
| E preflight | `feature/f1-ro-preflight-automation` | `9f87787` | `7ba2a3c` | dry-run sintético fail-closed |
| F IOS-XE | `feature/cml-iosxe-readiness-plan` | `e555b40` + `2de56c2` | `e4839c3` | pytest iosxe + ruff na fatia |
| G segurança | somente leitura | — | parecer: 0 bloqueador/alto/médio | — |
| Integrador | `main` | `e0e9d7e` (O1/O2 UX) · `06ec6d3` (typecheck E2E) | já em `main` | unit F1 15; typecheck 0 |

## 3. Gates completos

| VM | O que rodou | Resultado |
|----|-------------|-----------|
| `.82` | gates base no tip `54e95f5`; worker pós-merge (`./gates.sh` + venv) | typecheck/lint/unit/contract/trace/gitleaks **pass**; worker **367 passed**, 1 skipped, cov **93.68%**, pisos connectors/devices ok |
| `.83` | não usada neste ciclo | — |
| `.80` | `coverage:gate` em `7ba2a3c`, depois reexecução em `aeb063c` | ambos **pass** (`EXIT:0`). Reexecução: 209 files / 2035 tests, stmts ~79.76%. Evidência `f1-coverage-gate-pos-integracao-20260921.md` |
| `.81` | Playwright `tests/e2e/f1-readiness.spec.ts` | **3 passed** (~21s). Primeira tentativa falhou por strict mode (3 painéis IOS-XE do prepare); locator escopado ao device do teste |

`.80` e `.81` **não** rodaram em paralelo.

## 4. Melhorias

- **CML:** fixtures e testes de público pronto, readiness parcial, JWT ausente/inválido/sem escopo, 401/403/404/timeout, payload malformado, sanitização, zero mutação, controller ≠ payload lookalike IOS-XE.
- **Forti:** 401/403, TLS, fingerprint pending/untrusted, timeout, monitor parcial, VDOM ausente/presente, parser sem inventar campos, ausência estática de write CMDB/policy/NAT; simulador 405 em verbos mutadores.
- **UX:** estados de readiness, RBAC na matriz, painel distinto CML/IOS-XE/Forti, `discovery.partial` no toast e no painel (não truthiness de `limitacaoColeta`), E2E/axe e DOM sem Authorization.
- **Preflight:** `scripts/f1/f1-ro-preflight.sh` dry-run fail-closed. Nesta noite: SC-CML-R e SC-FTG-R com fixtures `pending-auth-*` → `verdict=PENDING_AUTH`, `firewall_touched=false`.
- **IOS-XE:** design `docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md` (sem F2, sem connector de escrita). Anti-TOFU: sem pin SSH não autentica.

## 5. Segurança

Parecer: nenhum achado médio, alto ou bloqueador. Correções aplicadas antes da integração final: pin SSH antes de autenticar; `success` + discovery parcial ≠ leitura completa; toast alinhado à flag `partial`. Lacuna operacional (não CWE): IOS-XE não observa fingerprint in-band no primeiro validate — já coberta por T1320 / backlog B-038.

## 6. Aliases e sessões RO

Aliases `cml-controller-ro`, `cml-iosxe-lab-ro`, `fortigate-lab-ro`: **ausentes**. SC-CML-R e SC-FTG-R: **PENDING_AUTH**. Sessões live **não** executadas. Sem autenticação em `.85`/`.86`.

## 7. B-037-E3

**PENDING_OFFLINE**. Não reaberto. WRITE RouterOS não recriada.

## 8. Tags, allowlists, sessões temporárias

Nenhuma tag criada. Dry-run não tocou iptables/nftables. Nenhuma regra temporária F1 residual registrada por este ciclo. Sem apply de allowlist.

## 9. Pendências

- Cadastrar aliases RO reais (fora do chat) antes de SC-CML-R e, em série, SC-FTG-R.
- T1320: observação SSH read-only do pin IOS-XE, ou procedimento offline.
- F2 continua fora.
- Push não feito.

## 10. Confirmação

- sem push;
- sem produção, Internet ou CIDR amplo;
- sem escrita em RB5009, CML, IOS-XE ou FortiGate;
- sem segredo, token, backup, PEM ou IP sensível neste artefato;
- sem regra temporária residual deste ciclo.
