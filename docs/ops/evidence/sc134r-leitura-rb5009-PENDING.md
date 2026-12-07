# SC-134-R — leitura RB5009 — pass + cleanup sessão

**Estado:** `pass` · sessão D-7-11 **encerrada** 2026-09-18  
**Gate:** SC-134-R · **Incremento:** `0045-piloto-lab-routeros-vlan` · T1252  
**Atualizado:** 2026-09-18

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-18 |
| resultado | **pass** (leitura HTTPS + confirm + validate success) |
| vm_hostname | `lab-a` |
| auth_sessao_leitura | PM Ricardo · SC-134-R (D-B-01 **A**) |
| operador | agente + `admin_plataforma` |
| device_id | `cdf36ce9-0637-4977-8496-f199ac2f6d76` |
| credential_alias | `b5009-lab-ro` |
| credential_kind | `https_basic` (RO) — username só no cofre; nunca neste arquivo |
| lab_class / marcação | tags `lab_routeros_vlan`, `sc134r` |
| org_ambiente | `renove` / `lab` |

## Checklist AC-B01…AC-B08

| ID | Status | Nota sanitizada |
|----|--------|-----------------|
| AC-B01 | **pass** | device lab; tags; org/lab |
| AC-B02 | **pass** | validate #2 → `success` |
| AC-B03 | **pass** parcial (histórico 2026-09-18) | model + os_version **present** na sessão; serial/uptime **absent no validate live** daquele dia (parser). **T1260 (2026-09-20):** parser REST ampliado (uptime textual + serial); **re-validate HW não reexecutado** neste ciclo — próximo validate lab deve confirmar campos se RO reseedada |
| AC-B04 | **pass** | confirm `fingerprint_kind=tls` após confirmação PM; sem FP completo neste arquivo |
| AC-B05 | **pass** | amostrado: `unreachable` (pré-www-ssl), `host_identity_pending`, `success` |
| AC-B06 | **pass** | sem IP/senha/FP completo neste arquivo |
| AC-B07 | **pass** | audit: create/validate/confirm/secret_access |
| AC-B08 | **pass** | retenção RO (D-B-09 **A**) — **não** revogada no cleanup |

## Validate / identidade / discovery

| Passo | Veredito / kind | Nota |
|-------|-----------------|------|
| Validate #1 | `host_identity_pending` · tls | FP observado; pending |
| Host identity | confirmado | PM 2026-09-18; kind `tls` |
| Validate #2 | `success` · validated | FP bate com known |
| Discovery | model `RB5009UG+S+` · os `7.18.2 (stable)` | serial/uptime absent na sessão 2026-09-18; bridge deferred (D-B-06 **B**). Parser T1260 pronto no worker — aguarda re-validate |

## Cleanup sessão SC-134-R (executado 2026-09-18)

| Passo | Resultado |
|-------|-----------|
| `rb5009-ro-session.sh remove` | **OK** — 4 tags removidas (`permite-443`, `nega-outros`, `host-permite-443`, `host-nega-outros`) |
| Tags `netops-rb5009-ro:*` DOCKER-USER | **0** |
| Tags `netops-rb5009-ro:*` INPUT | **0** |
| `DEVICE_INSTALLATION_ALLOWLIST` no `.env` compose | **removida** (arquivo mode 600) |
| Recreate web `--no-deps --force-recreate` | **OK** · `ALLOWLIST_IN_WEB=no` · `/api/health` 200 |
| Volumes `compose_pgdata` / `compose_redisdata` | **intactos** |
| OpenBao / PostgreSQL / Redis / worker | **intactos** (sem down/prune) |
| Credencial RO `b5009-lab-ro` | **ativa** (D-B-09 — retenção até fim do piloto) |
| Revoke OpenBao / alteração RB5009 | **não** executados |

## Revoke (piloto)

| Item | Valor |
|------|--------|
| Destroy OpenBao alias RO | retenção D-B-09 (piloto ativo) |
| Limpeza offline usuário REST | N/A (retenção) |
| Write via NetOps? | **não** |

**Não** autoriza SC-134 / T1241 / AWX write.
