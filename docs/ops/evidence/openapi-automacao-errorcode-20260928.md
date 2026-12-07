# OpenAPI — códigos HTTP de automação (2026-09-28)

Contrato: `specs/0044-automacao-governada-awx-real/contracts/api-automacao-governada-v3.yaml`.

## Payload

As rotas devolvem `{ error }` (wrapper de sessão) ou `{ error, code }` (captura local de DomainError). O 404 de leitura de plano, preview e execução mantém `error` de domínio e `code: not_found`. `authorize` continua só `{ error: acesso_negado }`. Falha inesperada continua só `{ error: erro_interno }`.

Nenhum código já emitido foi removido do enum. O campo `code` do schema passou a opcional; `error` é obrigatório, como no runtime.

## Códigos acrescentados ao enum

Acesso e corpo: `acesso_negado`, `autenticacao_necessaria`, `sem_escopo`, `requisicao_malformada`, `schema_invalido`, `nao_autorizado`, `not_found`.

Domínio: `plano_nao_encontrado`, `execucao_nao_encontrada`, `sessao_nao_encontrada`, `dispositivo_nao_encontrado`, `content_hash_obrigatorio`, `playbook_nao_lab_only`, `preview_hash_divergente`, `conflito_imperativo_pendente`, `invalid_state_transition`, `allowlist_vazia`, `backup_ausente`, `credencial_ausente`, `credencial_write_ausente`, `callback_audiencia_ausente`, `claim_callback_indisponivel`.

F2 / override / bind Forti que atravessa execute ou rollback: `feature_set_nao_suporta_operacao`, `parametro_invalido_lab_cml_iosxe_vlan`, `parametro_invalido_lab_fortios_address`, `f2_fortios_operacao_nao_permitida`, `f2_fortios_sessao_obrigatoria`, `f2_fortios_backup_ref_obrigatorio`, `f2_fortios_device_divergente`, `f2_fortios_write_ausente`, `f2_fortios_go_implicito_proibido`, `PENDING_HW_HOMOLOGATION`, `PRECHECK_PLAYBOOK_HASH_DIVERGE`, `correlation_id_cliente`, `fortios_tls_validate_desligado`, `type_nao_ipmask`, `ssh_known_host_divergente`, `plataforma_nao_fortios`, `alvo_nao_laboratorio_fortios`, `device_sem_credencial`, `credencial_ro_ausente`, `credencial_write_igual_ro`, `device_ja_apontando_write`, `device_credencial_nao_e_ro`, `credencial_ro_restore_invalida`, `restore_nao_e_alias_ro`, `restore_deixou_write_como_primary`, `restore_alias_inesperado`.

## Fora do HTTP (não entraram no enum)

- `f2_fortios_sessao_expirada`: o guard existe e não é chamado pelas rotas.
- `f2_fortios_operacao_nao_definida` e `pos_checagem_divergente_fortios_address_object`: classificadores internos.
- Bind CML (`plataforma_nao_iosxe` e irmãos): o trap não está ligado ao `executePlan`.
- Bloqueios de campanha (`PENDING_RO_CREDENTIAL_RESEED`, `PENDING_SOD_EXECUTOR`, janela, drift TLS, conflito de objeto, conectividade, cofre): não são o `error` das rotas de automação.

## Cliente

`planos-ui` lê `code` e, se ausente ou `not_found`, usa `error`. O rollback deixa de mostrar o código cru.

## Compatibilidade

Sem mudança de status HTTP, de permissão ou de semântica de execução. O alias `not_found` permanece.

## Gates

| Gate | Resultado |
|---|---|
| `pnpm --filter web typecheck` | PASS |
| `pnpm --filter web lint` | PASS |
| `pnpm --filter web test:unit` | 117 files, 1134 testes PASS |
| `pnpm --filter web test:contract` | 16 files, 338 testes PASS |
| `pnpm --filter web trace:check` | PASS |
| `gitleaks protect --staged` | sem vazamento |

## Coverage `.80`

| Campo | Valor |
|---|---|
| Worktree | `/opt/netops/worktrees/f1-coverage` em `4061c91` |
| Log | `/tmp/netops-coverage-openapi-20260928.log` |
| Veredito | PASS (`EXIT:0`) |
| Test Files | 243 passed, 2 skipped |
| Tests | 2440 passed, 33 skipped |
| Stmts global | 81.82% |
| `lib/automacao` | 91.82% |

## E2E/axe `.81`

A UI de planos passou a escolher `error` quando `code` falta. A suíte Playwright rodou depois do coverage, sem paralelo.

| Campo | Valor |
|---|---|
| Worktree | `/opt/netops/worktrees/f1-e2e` em `4061c91` |
| BUILD_ID | `YBAmobIfEwH90WO4Qp9Yp` |
| Log | `/tmp/netops-e2e-openapi-20260928.log` |
| Veredito | PASS (`EXIT:0`) |
| Tests | 31 passed, 11 skipped |

Os specs do shell AWX continuam skipped. A mensagem nova do erro de plano está no teste unitário de `erros-ui`.

## EXTERNAL_DEFERRED

Inalterado. T1407 não foi marcada. Sem I/O live, sem push.
