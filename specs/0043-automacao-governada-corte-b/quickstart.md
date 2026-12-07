# Quickstart — Automação Governada Corte B (leitura)

**Status**: Planejamento aprovado · **Data**: 2026-09-11 · **Versão**: 1.0  
**Não executar** AWX, migrações nem escrita em equipamento a partir deste guia.

| Artefato | Estado |
|----------|--------|
| D-5-B-01…10 | **Aprovadas** (2026-09-11) |
| ADRs 0029–0032 | **Aprovados** |
| Matriz RBAC v2 | **Sem `?`** |
| W5 / W6-CorteB (mock) | **FEITO** — ver `docs/reports/2026-09-11-w6-corte-b-t930-t936.md` |
| VM homologada (gates) | `ubuntu@10.0.64.10` (sem versionar `.env`/tokens/PKI) |
| W7+ / Compose AWX real | **Bloqueado** até autorização PM |

---

## Papéis (piloto)

| Papel | Catálogo | Executar / cancelar / rollback humano | Janela | Limites |
|-------|----------|----------------------------------------|--------|---------|
| `admin_plataforma` | ler + **publicar** | ✔ (≠ solicitante) | gerir | gerir |
| `gestor` | ler | ✔ (≠ solicitante) | gerir | ler |
| `engenheiro` | ler | — | ler | ler |
| `analista_noc` / `leitor` | ler | — | ler | — |

`leitor`: respostas de plano **sem** `intent_text` (B-027).

---

## Fluxo conceitual

1. Plano `aprovado` no Corte A (quatro olhos).
2. Playbook no catálogo (só admin publica) — piloto vlan/IOS-XE ou firewall_policy/FortiOS.
3. Janela ativa com justificativa.
4. Gestor/admin ≠ solicitante → pré-check (playbook + allowlist + backup) → launch AWX (secret-bridge em memória).
5. Callback mTLS atualiza estado; parcial ≠ sucesso.
6. Pós-check; rollback conforme `rollback_mode` do playbook (auto pode furar janela após falha).

---

## Leitura sugerida

`spec.md` → `permission-matrix.md` → `data-model.md` → `plan.md` → `tasks.md` (T918).
