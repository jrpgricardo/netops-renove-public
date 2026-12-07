# Evidência sanitizada — prep SC-134 pós-commits (sem I/O)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-18 |
| resultado | `pass` (prep técnica; **sem** WRITE / allowlist apply / sessão API / AWX HW) |
| commits | `d416d4dc…` (T1265) · `1e2ba200…` (T1271/T1272) |
| branch | `feature/routeros-vlan-lab` |
| vm_gates | `lab-a` (`.82`) — leves |
| D-C-01/02/03/04/06/07 | **Autorizados (lab)** — Autonomia de Laboratório (`CLAUDE.md`) |
| T1265 | código + migração 0048; sessão API na execução lab |
| T1271 | YAML HW + hashes versionados; homologar catálogo na sessão |
| T1272 | scripts dual-VM; apply temporário + trap na sessão lab |
| T1261 | aberta — executável sob política com guardas |
| nota | esta evidência = prep pós-commits; **sem** I/O WRITE neste stub |

## Gates (`.82`)

| Gate | Resultado |
|------|-----------|
| typecheck | pass |
| lint | pass |
| unit (fatia T1265/T1271) | pass |
| contract | pass |
| trace | pass |
| gitleaks | no leaks |
| `hash_playbooks.sh --check` | pass |
| `sc134-dual-vm-dry-run.sh` | PASS |

## Proibido neste arquivo

Senha, token, IP/FQDN de bancada, dump REST, `.env`, PEM, fingerprint completo.
