# Evidência — encerramento piloto RouterOS (B-037 / T1289)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-20 |
| auth_encerramento_pm | Ricardo (PM) — ciclo autônomo pedido em sessão 2026-09-20 (≠ D-C-01) |
| motivo | `sc134_pass` |
| sc134_ref | `docs/ops/evidence/sc134-escrita-lab-20260919.md` |
| sc134r_ref | `docs/ops/evidence/sc134r-leitura-rb5009-PENDING.md` |
| vm | `lab-a` (`.82`) |
| resultado | `partial` (plataforma E0–E2/E4–E5 feitos; E3 WRITE **PENDING_OFFLINE**; RO cadastro retida) |

## Inventário sanitizado (pré-encerramento)

| Item | Estado |
|------|--------|
| Alias WRITE `rb5009-lab-write` | estava `ativa` |
| Alias RO `b5009-lab-ro` | `ativa` (retenção deliberada) |
| Device `rb5009-lab-ro` | ligado à RO; `validation_state=validated` |
| Sessão T1265 | `revogada` (já no cleanup SC-134) |
| Tags `netops-sc134*` `.82` / `.81` | **0** / **0** |
| `DEVICE_INSTALLATION_ALLOWLIST` | vazia |
| Allowlist/callback/egress temporários | ausentes (cleanup SC-134 confirmado) |
| Backup offline | **não** removido (`rb5009-lab-20260919T000417Z` fora do git) |

## Fases E0–E5

| Fase | Feito? | Nota sanitizada |
|------|--------|-----------------|
| E0 Gate PM | sim | Autorização explícita neste ciclo (encerramento pós SC-134 3+1) |
| E1 Trap allowlist | N/A | Tags já zero; sem apply novo |
| E2 Revoke OpenBao WRITE | sim | Alias `rb5009-lab-write` → status `revogada`; auditoria `credential.revoke` / `sucesso`; cofre: referência já ausente pós-reinício OpenBao (`versions_destroyed=0`, `vault_absent`) |
| E2 RO | **retida** | Decisão: manter cadastro RO (`b5009-lab-ro` `ativa`) para inventário lab / possível reseed; **não** destroy adicional. Nota: metadata no cofre também ausente após reinício — uso real exige recriar segredo (fora deste pacote) |
| E3 Remoção offline usuários REST | **PENDING_OFFLINE** | D-B-10: revoke cofre/PG **não** prova remoção no box; stub `b037-e3-revogacao-offline-write-20260920.md` reconciliado 2026-09-21 — `pass` de `93959ff` retratado; RO intacta |
| E4 Pacote evidências + gitleaks | sim | este stub + evidências SC-134* |
| E5 Decisão | **promover aprendizados** | Catálogo/playbooks HW e runbooks permanecem; F1 CML/Forti **não** iniciado |

## Validação fail-closed (sanitizada)

| Check | Resultado |
|-------|-----------|
| `checkReference` WRITE | `referencia_inexistente` |
| Status DB WRITE | `revogada` |
| Sessão SC-134 ativa | nenhuma |
| Device permanece na RO | sim |
| Novo launch HW / VLAN | **não** executado |

## Proibido neste arquivo

Senhas, tokens, usuário REST, header Basic, `.env`, dumps OpenBao/PG, PEM,
fingerprint TLS completo, IP/FQDN de bancada, dumps de config, conteúdo de backup.

## Assinatura

- **PM:** Ricardo · **Data UTC:** 2026-09-20
- **Operador lab:** agente em `lab-a` sob Autonomia de Laboratório
