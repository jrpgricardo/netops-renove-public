# Evidência T1026/T1070 — integração/RLS AWX Real (VM)

Data: 2026-09-13  
Host: ubuntu@10.0.64.10 · repo `~/netops`  
Escopo: fatia integração automação/RLS; **sem** T1028/nftables; **sem** commit/push; **sem** docker prune/down -v.

## Comandos e exit codes

| Passo | Comando | Exit |
|---|---|---|
| Sync | `bash deploy/scripts/sync-to-validation-vm.sh` | **0** (preserva `.env` awx-lab) |
| Migração no tree | `test -f db/migrations/0043_automacao_awx_real_lab.sql` | **MIG0043_OK** (265 linhas) |
| Gap spec | `grep -R` tabelas 0043 em `apps/web/tests/integration` | **NO_INTEGRATION_MATCH** |
| Integração fatia | `pnpm --filter web exec vitest run …` 5 specs automacao-*isolation/rls | shell **0**; Vitest **5 passed / 37 passed** (~450s) |

Specs executados:
- `automacao-rls.spec.ts` (12)
- `automacao-isolation.spec.ts` (7)
- `automacao-execute-isolation.spec.ts` (4)
- `automacao-corte-b-isolation.spec.ts` (8)
- `automacao-rollback-isolation.spec.ts` (6)

**Não rodou:** `pnpm --filter web test:integration` completo; `awx-callback-mtls` / `awx-fail-closed`; worker gates (T1027/T1071).

## Schema 0043 (presente na VM)

RLS FORCE + policies:
- `automation_awx_instance_scope`
- `automation_inventory_binding_scope`
- `automation_playbook_alignment_scope`

## Lacunas T1026 / T1070 (explícitas — não inventar verde)

- **T1026** [aberto]: Isolamento org A vs B da **instância** AWX — exige integração/VM.
- **T1070** [aberto]: Isolamento RLS integração `automation_awx_instance` / bindings A vs B (fecha T1026).
- **Não existe** `automacao-awx-real-*-isolation.spec.ts` (nem referência às 3 tabelas 0043 nos specs de integração).
- Fatia verde cobre RLS de `automation_plan` / playbook / execução / limites / rollback — **não** fecha T1026/T1070.

## Riscos

1. Schema RLS 0043 sem prova A vs B → regressão de isolamento nas tabelas novas pode passar silenciosa.
2. Suite completa de integração não exercitada nesta sessão.
3. `PIPESTATUS` no log local ficou vazio (zsh); evidência de sucesso = sumário Vitest + `exit_code: 0` do terminal SSH.

## Conclusão

Migração 0043 sincronizada na VM; fatia próxima de integração automação **verde**. **T1026/T1070 permanecem abertos** até existir e passar spec dedicado às tabelas AWX Real lab.

---

## Atualização 2026-09-13 (W3 — Mac, sem VM)

**Spec criado:** `apps/web/tests/integration/automacao-awx-real-isolation.spec.ts`

Cobre isolamento org A vs B para as três tabelas da migração 0043:

| Tabela | Superfícies cobertas |
|---|---|
| `automation_awx_instance` | id direto, listagem, contagem, INSERT cross-tenant, UPDATE silenciado, DELETE negado, label não vaza |
| `automation_inventory_binding` | id direto, listagem, contagem, INSERT cross-tenant, CHECK lab_class inválido, UPDATE silenciado, DELETE negado, inventory_name não vaza |
| `automation_playbook_alignment` | id direto, listagem, contagem, INSERT cross-tenant, result não vaza, UPDATE negado (somente-adição), DELETE negado, CHECK result inválido |

Gates locais (Mac):
- `typecheck`: **0 erros** (exit 0)
- `lint`: **0 erros no arquivo novo** (4 erros pré-existentes em outros arquivos)

**T1026/T1070 passam a ter spec — ainda aguardam execução na VM Linux** (Testcontainers + migração 0043 aplicada).
