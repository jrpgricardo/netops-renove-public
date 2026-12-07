# Release note — incremento 0045 piloto lab RouterOS VLAN

**Data**: 2026-09-20 · **Branch local**: `feature/routeros-pilot-close` · **Sem push**

## Capacidades entregues

- Piloto `(routeros, vlan)` lab: catálogo tipado, pré-check, matching, playbooks simulador + HW.
- SC-134-R (leitura RB5009) e SC-134 (3 idas + 1 rollback) com dual-VM `.82`/`.81`, sessão T1265,
  SoD `lab_rbac`, live precheck fail-closed, baseline `bridge-lab`/`ether2`, auto-rollback só simulador.
- Hardening T1280–T1288, T1245 coverage, T1262 contratos/OpenAPI.
- T1260: parser discovery REST — uptime textual MikroTik (`1w2d3h…`) e serial factory keys.
- B-037 plataforma: WRITE `rb5009-lab-write` revogada; RO cadastro retida; tags SC-134 = 0.

## Gates e limites

- Gates web (typecheck/lint/unit/contract/trace) e worker devices; hashes playbooks; gitleaks.
- Evidências sanitizadas em `docs/ops/evidence/` (sem IP de bancada, PEM, token, `.env`).
- Allowlist temporária com trap; sem CIDR amplo; sem produção.

## Não-objetivos

- Produção RouterOS; promoção W5; F1 CML/Forti **ativo** (só readiness docs).
- Remoção online de usuário REST no box (E3 WRITE **PENDING_OFFLINE** 2026-09-21; RO retida).
- Push / merge remoto.

## Pendências que permanecem

| Item | Nota |
|------|------|
| B-037-E3 offline WRITE | **PENDING_OFFLINE** — operador bancada; revoke cofre ≠ remoção no box |
| Reseed RO OpenBao | Se leitura lab for necessária — metadata ausente pós-reinício cofre |
| B-038 / F1 | Checklist `docs/runbooks/f1-readiness-checklist-cml-forti.md` — sem I/O; **não** pass RO |
| Coverage/E2E revalidação | Reaproveitar stubs T1245/T1288; reexecutar se fatia mudar de novo |
