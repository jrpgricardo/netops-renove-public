# F2 FortiGate readiness campaign — SC-FTG-W (2026-09-25)

**Veredito campanha:** `CHECKPOINT_AGUARDANDO_EXTERNO` · **NO_GO_REAL_SESSION**  
**Tip:** `f3da8bb` · main ahead ~266 · **sem push** · **sem segredo em Git**  
**Reassess 12:00Z:** `f2-fortigate-sc-ftg-w-reassess-window-20260925.md` — janela **aberta**; RO/SoD **permanecem**; **T1422_PASS** (`b677f24`/`ff0eee6`).  
**Matriz tip:** `campanha-sdd-reconcile-agente-e-f3da8bb-20260925.md`

## Fases

| Fase | Resultado |
|------|-----------|
| A metadata cofre | PENDING_RO_CREDENTIAL_RESEED (reconfirmado 404 @12:00Z) |
| B SoD/janela | PENDING_SOD_EXECUTOR · janela agora **WINDOW_OPEN** (revalidar no pré-voo) |
| C AWX/hashes | **T1422_PASS** / **DONE** — PG HW v2 `75990095…`; AWX/TCP/binding OK |
| D pré-check RO objeto | DEFERRED (BLOCKED por RO+SoD) |
| E regressão fail-closed | DONE (`8819909` + Agente B `f3da8bb`) |
| F segurança | merge-local **GO** · live **NO_GO** (B/C/D `f3da8bb`; evidência `f2-sc-ftg-w-security-review-bcd-20260925.md`) |
| Wire bind execute/rollback | DONE `03bc56d` / `3d34c0e` |
| Agente C sim AO / Agente D UX | DONE `2a1d104` / `bf6b11d` |
| Live F2 / T1407 | **não iniciada** · **não fechada** |

## Gates código (E)

typecheck · lint fatia · unit · contract Forti · gitleaks staged — **PASS** (fatias agentes)  
coverage `.80` / E2E `.81` — PASS campanha; **hipótese Integrator** reexecutar se B/C/D material

## Ações humanas mínimas

1. Reseed `fortigate-lab-ro` UI → HTTP 200 + validate RO success  
2. 3º executor SoD + §6 formulário  
3. Revalidar janela aberta no instante do pré-voo/live  
4. Pré-voo PASS → T1407 sessão única Address Object (após 1–3)  

**CAMPANHA_CONTINUA** — EXTERNAL ≠ encerramento. T1422 = **DONE** (não EXTERNAL).
