# Release note local — ciclo F1 (IOS-XE ready / tip)

**Data UTC**: 2026-09-21 · **VM**: `lab-a` (.82) · **Sem push**

| Campo | Valor |
|-------|--------|
| branch | `main` |
| tip_base | `ce892cf` (IOS-XE fail-closed) + commit de fechamento deste ciclo |
| specs | `0046-lab-cml-iosxe-leitura` · `0047-lab-fortios-leitura` |
| converge | **limpo** — `tasks.md` inalterados (sem Phase Convergence) |
| E2E `.81` | **pass** — `f1-e2e-axe-iosxe-ready-20260921.md` (rebuild `.next` obrigatório após tip) |

> Sanitizado: sem senha, token, JWT, PEM, FP completo, `.env`, dump ou IP de bancada.
> Inventário só por hostname/função oficial (`docs/runbooks/topologia-vms-netops.md`).

## Status factual dos alvos F1

| Alvo / item | Resultado | Nota / evidência |
|-------------|-----------|------------------|
| CML controller RO (`SC-CML-R`, `cml_sub_alvo=controller`) | **PASS** | `b038-f1-cml-20260921.md` — `validate_success`; alias `cml-controller-ro` |
| Forti RO (`SC-FTG-R`) | **PASS** · discovery **parcial** | `b038-f1-forti-20260921.md` — `validate_success`; `partial=true`; alias `fortigate-lab-ro` |
| Nó IOS-XE (CML) | **PENDING_AUTH** | Alias `cml-iosxe-lab-ro` **ausente**; readiness/testes **fail-closed** no tip (`f1-readiness`, worker `iosxe.py` / `method_incompatible`); checklist `docs/runbooks/sc-cml-r-iosxe-node-checklist.md` |
| F2 (escrita CML / IOS-XE / Forti) | **não iniciada** | Fora do escopo F1 |
| B-037-E3 (remoção offline WRITE RouterOS) | **PENDING_OFFLINE** | Stub `b037-e3-revogacao-offline-write-20260920.md`; sem alteração neste ciclo |
| Rotação senha `admin@renove.test` | **PENDING_OPERATOR_TTY** | `f1-admin-password-rotation-20260921.md` — exige TTY do operador (`./db/maintenance/reset_user_password.sh`) |

## Engenharia no tip (escopo código F1)

- Worker: `cml.py` (controller), `iosxe.py` (nó), `fortios.py` (appliance) — fail-closed em método incompatível.
- UX/readiness F1: alias IOS-XE ausente → estado de espera de credencial RO; sem fallback JWT no nó.
- Fechamento sessões RO: `f1-fechamento-sessoes-ro-20260921.md` · cleanup: `f1-cleanup-pos-sessoes-20260921.md`.

## Speckit converge (Agente F)

| Feature | Outcome | `tasks.md` |
|---------|---------|------------|
| `specs/0046-lab-cml-iosxe-leitura/` | **converged** (remaining I/O já coberto por T1310–T1329; sem gap órfão) | **byte-for-byte inalterado** |
| `specs/0047-lab-fortios-leitura/` | **converged** (remaining operacional já coberto por T1340–T1359; sessão RO Forti evidenciada) | **byte-for-byte inalterado** |

## Explicitamente fora / não feito neste ciclo

- Sessão autenticada nó IOS-XE; criação do alias `cml-iosxe-lab-ro`.
- F2 / AWX HW / start-stop CML / WRITE Forti / WRITE RouterOS.
- Remoção offline B-037-E3 na bancada.
- Rotação admin via agente (sem controlling TTY).
- Merge / push remoto.

## Achado adjacente (fora F1 write / F2)

- **B-044** (já no backlog): sessão SC-134 com `device_id` nulo vs baseline T1285 — severidade média; **não** reabre SC-134 nesta entrega; **não** altera B-037-E3.
