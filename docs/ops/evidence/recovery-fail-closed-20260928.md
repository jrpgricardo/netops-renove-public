# Recuperação fail-closed — 2026-09-28

Sem OpenBao operacional, sem `kv get`, sem secret-bridge e sem leitura de valor.

`tests/unit/vault-client.spec.ts` (26 testes, exit 0), `checkReference` com fetch injetado:

| Cenário | Desfecho |
|---|---|
| Rede recusada | `cofre_indisponivel` |
| HTTP 503 | `cofre_indisponivel` |
| Corpo que não é JSON | `cofre_indisponivel` |
| Versão destruída ou número ausente | `referencia_inexistente` |
| Versão viva | `apto`, sem campo de valor |

Nenhum desses desfechos cria sessão F2, binding, allowlist ou execução. O cliente não tem função de leitura de valor.

Códigos já cobertos por testes existentes, sem alteração nesta campanha:

- `credencial_ro_ausente` em `f2-cml-iosxe-write-binding.spec.ts` e `f2-fortios-write-binding.spec.ts`
- `PRECHECK_HOST_IDENTITY_DRIFT` em `f2-fortios-live-prerequisites.spec.ts` e `f2-fortios-readiness.spec.ts`

Checksum de migration divergente também falha fechado: exit 1, sem reaplicar o SQL. Evidência no teste efêmero do mesmo dia.
