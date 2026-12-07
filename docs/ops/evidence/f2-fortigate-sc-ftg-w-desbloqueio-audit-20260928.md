# SC-FTG-W — auditoria de desbloqueio — 2026-09-28

**Veredito:** `PENDING_RO_CREDENTIAL_RESEED`  
**T1407:** não iniciado · **sessão F2:** não · **bind WRITE:** não · **allowlist:** não · **AWX launch:** não · **push:** não

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-28T02:44Z |
| tip | `1399fb5` · `main` ahead 277 · working tree limpa antes deste stub |
| host | `lab-a` (`.82`) |
| Postgres | container existente religado só para metadata e parado de novo |
| OpenBao | container **parado** · API de cofre **não** chamada |

## Metadata (sem valor de segredo)

| Check | Resultado |
|-------|-----------|
| `fortigate-lab-ro` | presente · `ativa` · `api_token` · `vault_version` 2 · 1 device |
| `fortigate-lab-write` | presente · `ativa` · distinta da RO · **0** devices |
| Device Forti | `fortigate-lab-ro` · `fortinet`/`fortios` · `validated` · porta 443 · primária = RO |
| Sessões F2 Forti | **0** ativas · **0** linhas |
| Devices em WRITE | **0** |
| Tags nft `netops-sc-ftg-w` / `netops-ftg-w` | **0** |
| Binding | `lab_fortios_address_object` · `lab-fortios-hw` · ativo |
| Catálogo HW ida ativa | prefixo `75990095` = disco |
| Catálogo HW rollback ativa | prefixo `82ed9d79` = disco |
| Catálogo HW ida inativa | prefixo `80c43bfa` (v1) |
| Sim ida / rollback | prefixos `b82039c0` / `861cb462` = disco |

`vault_path` e fingerprint completo não foram impressos.

## TLS

Pin armazenado continua o documentado (`340cd5e8…`). O certificado observado em `:443` tem `notBefore=2026-09-28T01:38:30Z` e **não** coincide com o pin, nem depois de normalizar. Achado concorrente: `PRECHECK_HOST_IDENTITY_DRIFT`. Sem re-pin.

## O que não foi reexecutado

| Check | Motivo |
|-------|--------|
| Disponibilidade operacional do cofre RO | API de cofre proibida nesta tarefa; container OpenBao parado. Último fato versionado: HTTP 404 no pré-voo de 2026-09-25. |
| Validate RO | Operador ainda não concluiu o reseed. |
| TCP AWX → Forti `:443` | `compose-awx-lab-api-1` em `.81` está **Exited**. Sem start e sem job. |
| Pré-check do objeto Address | Fase E não aberta: RO operacional não confirmado. |
| SoD / janela como fase | Formulário §6 segue sem executor. Janela registrada `2026-09-25T12:00:00Z`–`2026-09-25T14:00:00Z` está no passado em 2026-09-28. Não foram criados usuário nem janela. |

Logins ativos no banco: `admin@renove.test`, `executor-lab@renove.test` e duas contas de teste `t1278-*`. Nenhuma está preenchida como terceiro executor no formulário.

## Confirmações

- [x] Sem `kv get`, secret-bridge ou inserção de token
- [x] Sem sessão, bind, allowlist, launch ou mutação Forti
- [x] Sem T1407
- [x] Sem push

## Recheck 2026-09-28T02:50Z

Tip `f3ca4e8`. Operador **não** informou conclusão do reseed. Metadata, pin (`DRIFT`), sessões 0, WRITE 0, tags 0 e OpenBao parado repetem o veredito. Formulário §6 sem executor. Janela `2026-09-25T12:00Z`–`14:00Z` está no passado. AWX lab API continua `Exited`. Fases C–E não abertas. **Veredito permanece `PENDING_RO_CREDENTIAL_RESEED`.**
