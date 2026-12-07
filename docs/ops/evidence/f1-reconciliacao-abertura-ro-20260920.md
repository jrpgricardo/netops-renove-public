# F1 — relatório final · reconciliação operacional e abertura RO (2026-09-20)

| Campo | Valor |
|-------|--------|
| tip_main | `54e95f5` |
| ahead_origin | 86 (local; tip docs pós-E2E) |
| push | **não** |
| working_tree | limpa no fechamento deste artefato (exceto se converge appender tasks) |

> Sem senhas, tokens, JWT, PEM, `.env`, dumps, FP completo ou IP sensível além do inventário oficial.
>
> **Nota tip:** `76a5335` (`test(f1): revalidar E2E axe no tip integrado`) é **ANCESTOR**, não tip. Tip real = `54e95f5` (`docs(f1): registrar converge clean 0046/0047 na reconciliação`), após `6b6c0c5` (relatório final RO).

---

## 1. Tip, commits e working tree

**Tip:** `54e95f5` — `docs(f1): registrar converge clean 0046/0047 na reconciliação`  
**Ancestor E2E (não tip):** `76a5335` — `test(f1): revalidar E2E axe no tip integrado`

### Commits deste ciclo de reconciliação (amostra)

| Hash | Mensagem |
|------|----------|
| `11d29be` | docs(f1): consolidar relatório operacional do ciclo CML/Forti |
| `b3671e4` | docs(ops): confirmar SSH BatchMode .80/.81 pós-reboot |
| `c8bed46` | docs(f1): revalidar 0050 e health pós-reboot |
| `0f59b6e` | docs(f1): status preflight aliases RO sem valores |
| `53bb08f` | docs(b037): reconciliar estado offline da conta WRITE |
| `adbd896` | test(f1): revalidar coverage no tip integrado |
| `c470767` | docs(f1): notar tip drift docs-only pós-coverage |
| `76a5335` | test(f1): revalidar E2E axe no tip integrado *(ancestor; não tip)* |
| `6b6c0c5` | docs(f1): relatório final reconciliação e abertura RO |
| `54e95f5` | docs(f1): registrar converge clean 0046/0047 na reconciliação |

Merges remotos / push: **nenhum**.

---

## 2. Revalidação 0050 pós-reboot

| Item | Resultado |
|------|-----------|
| Estado | **confirmada presente** |
| Evidência | `docs/ops/evidence/f1-revalidacao-pos-reboot-20260920.md` |
| Commit | `c8bed46` |
| `schema_migrations` | 50; inclui `0050_catalogo_platform_cml.sql` |
| `platform.id=cml` | cisco / controller / A / 443 |
| Health | Compose healthy; `/api/health` → `vivo` |
| Reaplicação | **não necessária** |

---

## 3. Gates no tip

| Gate | VM | Tip testado | Resultado |
|------|-----|-------------|-----------|
| SSH BatchMode | `.80`/`.81` | — | **OK** (`b3671e4`) |
| `trace:check` | `.82` | com `c8bed46` | **pass** (exit 0) |
| gitleaks global | `.82` | com `c8bed46` | **pass** (no leaks) |
| `coverage:gate` | `.80` | `b3671e4` | **pass** EXIT 0 · 209 files / 2025 tests (`adbd896`) |
| E2E/axe F1 | `.81` | `c470767` | **pass** EXIT 0 · 1 passed (`76a5335`) |
| `test:integration` isolado | `.80` | — | **não executado** (coberto por coverage) |
| Typecheck/lint suite completa tip final | `.82` | `76a5335` *(ancestor)* | **não reexecutado** neste fechamento; revalidação tip `54e95f5` → `f1-gates-tip-integrado-20260920.md` |

Evidências: `f1-coverage-gate-tip-atual-20260920.md`, `f1-e2e-axe-tip-atual-20260920.md`, `f1-ssh-batchmode-status-20260920.md`, `f1-gates-tip-integrado-20260920.md` (tip `54e95f5`).

---

## 4. B-037-E3 factual

| Campo | Valor |
|-------|--------|
| Estado | **`PENDING_OFFLINE`** |
| Commit | `53bb08f` |
| Justificativa | O `pass` documental (`93959ff`) foi **retratado**: revoke OpenBao/PG **não** prova remoção da conta WRITE no equipamento; sem console Winbox nesta sessão; pendência offline humana inequívoca |
| Não é | `PASS` · não forçado a `UNKNOWN` |

---

## 5. Aliases RO

| Alias | Estado |
|-------|--------|
| `cml-controller-ro` | **ausente** → PENDING_AUTH |
| `cml-iosxe-lab-ro` | **ausente** → PENDING_AUTH |
| `fortigate-lab-ro` | **ausente** → PENDING_AUTH |
| WRITE F1 | **nenhum** |

Evidência: `docs/ops/evidence/f1-ro-preflight-status-20260920.md` (`0f59b6e`).  
Segredo **não** disponível no chat → **nenhum** cadastro UI neste ciclo.

---

## 6. SC-CML-R

| Campo | Valor |
|-------|--------|
| Resultado | **`PENDING_AUTH` / BLOCKED** |
| Motivo | alias RO ausente |
| Preflight live / validate / discovery / allowlist | **não executados** |
| Cleanup | N/A (sem sessão) |
| Stub | `sc-cml-r-leitura-PENDING.md` |

---

## 7. SC-FTG-R

| Campo | Valor |
|-------|--------|
| Resultado | **`PENDING_AUTH` / BLOCKED** |
| Motivo | alias `fortigate-lab-ro` ausente |
| Mutação policy/NAT/rota/VDOM/interface/usuário/cert | **não ocorreu** |
| Stub | `sc-ftg-r-leitura-PENDING.md` |

---

## 8. Tags, allowlists, sessões, cleanup

| Item | Estado |
|------|--------|
| Allowlist F1 temporária | **não aplicada** |
| Sessão SC-CML-R / SC-FTG-R | **não criada** |
| Tags residuais F1 | **nenhuma** (sem apply) |
| WRITE RouterOS plataforma | permanece **revogada** (metadata) |

---

## 9. Revisão de segurança

Parecer [Agente 9](somente-leitura): **sem bloqueador/alto** no código F1 RO; médio residual (CML `success` com endpoint público pós-pin; SSH Forti alternativo). Liberar I/O autenticado **somente** após aliases + auth D-CML-02/D-F-02.

`/speckit.converge` (0046 + 0047): **converged/clean** — `tasks.md` inalterados; gaps RO (`PENDING_AUTH`) e B-037-E3 já taskados / fora de escopo. Sem Phase Convergence append.

---

## 10. Próximos passos reais (sem F2)

1. Operador: disponibilizar segredos RO no cofre (fora do chat/Git) e cadastrar aliases via UI.  
2. Reseed OpenBao inmem se necessário para RO RouterOS (`b5009-lab-ro`).  
3. Executar B-037-E3 offline no box (console) → só então `PASS`.  
4. Sessões serializadas: SC-CML-R → cleanup → SC-FTG-R.  
5. F2 write: **apenas planejamento** — não iniciar.

---

## 11. Confirmações

- Sem push  
- Sem produção / Internet / CIDR amplo  
- Sem escrita em RB5009, CML, IOS-XE ou FortiGate  
- Sem segredo, token, backup, PEM ou IP sensível em Git  
- Nenhuma regra temporária residual F1  
