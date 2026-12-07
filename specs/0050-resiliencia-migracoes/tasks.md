# Tasks: Resiliência de migrações e recuperação offline

**Input**: `specs/0050-resiliencia-migracoes/spec.md`

## DONE

- [x] T1442 Ledger com SHA-256, sela única e aborto em divergência (`db/migrate.ts`, `lib/db/migrate-ledger.ts`)
- [x] T1443 Teste efêmero: aplicar, repetir, checksum divergente, upgrade 0054→0055
- [x] T1444 `checkReference` fail-closed para rede, 503, corpo inválido e versão ausente
- [x] T1445 Dockerfile web exige 0055 e o módulo do ledger

## NOW

Nenhum item técnico independente restante neste incremento.

## EXTERNAL_DEFERRED

- PENDING_RO_CREDENTIAL_RESEED
- PENDING_SOD_EXECUTOR
- Janela live expirada e PRECHECK_HOST_IDENTITY_DRIFT
- T1407 (permanece em 0047)
- B-037-E3, B-025, B-045c
- Rebuild da imagem web em execução e E2E: sem mudança de UI nesta campanha

## Fora de escopo

Forti `.86`, CML `.85`, RouterOS/RB5009, Proxmox, produção, OpenBao operacional, banco persistente das VMs, push.
