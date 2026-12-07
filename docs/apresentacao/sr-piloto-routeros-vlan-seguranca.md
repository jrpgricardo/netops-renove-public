# SR — Piloto lab RouterOS VLAN (RB5009) — revisão de segurança (READ-ONLY)

**Escopo**: requisitos para escrita VLAN em lab RouterOS (RB5009-LAB). Sem implementação
neste W0.  
**Fontes**: Constitution I; ADR-0016, ADR-0019, ADR-0020, ADR-0032; Corte B / AWX lab;
**ADR-0037** e **ADR-0038** (✅ aprovados, PM Ricardo, 2026-09-15); D-7-01…12.

---

## Requisitos de segurança (SR)

| ID | Requisito |
|----|-----------|
| **SR-R1** | OpenBao é SoT de credencial de equipamento. AWX **não** acumula senha permanente (D-5-B-10 / ADR-0032). |
| **SR-R2** | Resolução de valor só via secret-bridge **no launch** (`purpose: awx_launch`); caminho nomeado `apps/web/lib/automacao/awx-secret-bridge.ts` (padrão ADR-0016/0019). Sem rota HTTP que devolva valor. |
| **SR-R3** | Valor só em memória (`credential_injection`); MUST NOT em log, resposta, trilha, fila, banco, métrica ou `extra_vars` persistidos (ADR-0032 §5; `semSegredo()`). |
| **SR-R4** | Camadas de **alcance** (ADR-0020) independentes da identidade TLS: (1) firewall host; (2) `authorized_destination` org+env; (3) fixação do IP resolvido. Lista vazia = negar. |
| **SR-R5** | Identidade de host (fingerprint TLS / `device.host_identity.confirm`) é **decisão de confiança separada**, nunca TOFU; não substitui allowlist nem é unificada com ela. |
| **SR-R6** | `automation_vendor_write_limit`: ausência de linha = **negado**; empate = `policy_conflict`. Par piloto `routeros`+`vlan` só com `allowed=true` explícito no par org+ambiente (deny-by-default ADR-0032). |
| **SR-R7** | Playbook: `platforms ∩ device ∩ limite`; `lab_only: true`; `content_hash` alinhado ao motor; binding `lab_class`/`inventory_name` lab. Drift → recusa lab. |
| **SR-R8** | Quatro olhos: aprovador ≠ solicitante (Corte A); executor ≠ solicitante quando D-5-B-02 exigir (`segregacao_funcoes`). Sem autoaprovação / atalho sandbox. |
| **SR-R9** | Auditoria fail-closed na **mesma TX** que a operação (`recordAudit(tx)`); falha de trilha reverte (incl. sem job AWX). Negativa de auth gera evento que sobrevive à resposta (Constitution / ADR-0008 / US7). |
| **SR-R10** | Mascaramento por allowlist de campos (`ALLOWED_FIELDS`); campo não declarado omite, não vaza. |
| **SR-R11** | Fora do repositório: IPs de lab, senhas, `.env`, inventário com hosts reais, segredos de cofre. ADR/docs sem IPs/senhas (ADR-0032 §7). Preferir `.env.example` + runbook local. |
| **SR-R12** | Pré-checks web **e** playbook (D-7-09): janela, backup recente, bridge + tagged/untagged, `vlan_id` ∈ 3000–3010, conflito, RBAC, RLS org+env, dispositivo `routeros` validado, host identity. |
| **SR-R13** | Auth escrita: API token Bearer HTTPS; valor só OpenBao + secret-bridge (D-7-06). |
| **SR-R14** | Modelo: bridge VLAN filtering — **não** só `/interface/vlan` (D-7-05 B). |
| **SR-R15** | Rollback humano catalogado; resolve `rollback_playbook_id` (D-7-07 / T1225). |
| **SR-R16** | nftables / allowlist host **não** autorizados até D-7-11 nomeado. |

---

## Notas de ameaça

| Ameaça | Mitigação |
|--------|-----------|
| Segundo cofre no AWX / senha residual | OpenBao SoT + bridge só no launch; sem credential store permanente no AWX |
| Segredo em audit/`extra_vars`/logs | `credential_injection` efêmero + `semSegredo` + `ALLOWED_FIELDS` |
| Escrita fora do lab / vendor errado | ADR-0020 + limite `routeros`/`vlan` + `lab_only` + `denied_lab` |
| Confundir “alcança IP” com “é o host certo” | Fingerprint confirmado ≠ allowlist de destino |
| Autoexecução / autoaprovação | 4-olhos simétricos approve/reject/execute + eventos `*_denied` |
| Operação sem rastro | Fail-closed mesma TX |
| Leak via git | IPs/senhas/.env fora do repo; sync exclui `.env` lab |

---

## Ações de auditoria exigidas (nomes)

Já em `apps/web/lib/audit/redact.ts` (reuso; sem inventar nomes novos salvo gap PM):

- Plano: `automation.plan.submitted` · `approved` · `rejected` · `auto_approve_denied` · `execute`
- Execução: `automation.execution.started` · `callback` · `completed` · `partial` · `cancelled` · `denied` · `denied_lab`
- Segredo: `automation.secret_access` — só `credential_id`, `purpose`, `correlation_id`
- Limite: `automation.vendor_limit.manage` / `automation.vendor_limit.updated`
- Lab: `automation.catalog.aligned` / `drift` · `automation.inventory.binding_updated`
- Rollback (se aplicável): `automation.rollback.started` / `completed`
- Identidade dispositivo (pré-requisito): `device.secret_access` · `device.host_identity.confirm` (fluxo ADR-0019)

---

## Decisões PM (D-7) — ✅ fechadas 2026-09-15

1. **Par piloto** `(routeros, vlan)` — ADR-0038.  
2. **Auth** Bearer HTTPS / OpenBao — D-7-06 (não SSH raw).  
3. **4-olhos** herdado Corte B (executor ≠ solicitante).  
4. **ADR-0037 / 0038** aprovados e publicados.  
5. **Docs**: IPs/senhas só fora do git.  
6. **Rollback** humano catalogado obrigatório no piloto — D-7-07.  
7. **Fingerprint**: confirmação pré-existente ADR-0019; divergência → `routeros_host_identity_divergente`.

Pendente só de **sessão de piloto** (não deste W0): confirmação nomeada de escrita na
RB5009; confirmação nomeada de nftables (D-7-11).

---

## Citações

- `.specify/memory/constitution.md` — Princípio I (segredos, append-only, logs sem segredo)
- `docs/adr/0016-resolucao-de-segredo-para-conector.md`
- `docs/adr/0019-resolucao-de-segredo-para-validacao-de-dispositivo.md`
- `docs/adr/0020-allowlist-de-dispositivos-em-tres-camadas.md`
- `docs/adr/0032-escrita-equipamento-allowlist-fornecedor.md`
- `apps/web/lib/automacao/awx-secret-bridge.ts`, `vendor-limits.ts`
- `apps/web/lib/audit/redact.ts` (`ALLOWED_FIELDS`)
