# SC-FTG-W · Homologação catálogo HW/AWX Address Object — 2026-09-25

**Gate:** `SC-FTG-W`  
**Escopo:** catálogo · binding · hashes · AWX Lab `.81`  
**Veredito:** **GO_REAL_SESSION** (prep de catálogo; sessão real **não** iniciada neste ciclo)  
**I/O autenticado `.86`:** **zero**  
**Sessão F2 / binding WRITE / allowlist live / launch AWX:** **zero**

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T06:10Z |
| host | `lab-a` `.82` + AWX `netops-e2e-lab` `.81` |
| operação aprovada | Address Object lab |
| object_name | `netops-lab-ao-f2-20260925` |
| object_type | `ipmask` |
| address_value | `203.0.113.50/32` (RFC5737) |
| VDOM | N/A |
| backup_ref | `lab-sc-ftg-w-ao-preflight-20260925` |
| decisão humana | commit `39c594e` · `docs/runbooks/sc-ftg-w-address-object-human-decision.md` |

## Subagente A — Catálogo / hashes

| Check | Resultado |
|-------|-----------|
| YAML ida `lab_fortios_address_object_hw.yml` | presente · prefixo `netops-lab-` · ownership `netops-f2:<correlation>` · bloqueio policy/NAT/rota/intf/VDOM |
| YAML rollback | DELETE só com ownership matching · idempotente 404 |
| `hash_playbooks.sh --check` | **PASS** |
| hash ida | `80c43bfa3b19b8b317bbd1ced83e8c2b55f224e6ac58d23d0fd5faac2489eee5` |
| hash rollback | `82ed9d797c5a1006d70a88f9a046bb8b1f27e7b5292caf0b26bf8c6cf55db036` |
| migração `0054_lab_fortios_address_object_catalog.sql` | `command_class` + `vendor_write_limit` aceitam `address_object` |
| DB `automation_playbook` HW | 2 linhas · `homologation_status=homologado` · hashes alinhados |
| `ehPlaybookHwF2FortiosHomologado(*-hw*)` | **true** |

**Veredito A:** **PASS**

## Subagente B — Binding / governança

| Check | Resultado |
|-------|-----------|
| Binding `lab_fortios_address_object` → `lab-fortios-hw` | **ativo** · device `fortigate-lab-ro` |
| Primary credential device | `fortigate-lab-ro` **inalterada** |
| `fortigate-lab-write` | **ativa** · devices vinculados **0** (sem WRITE persistente) |
| Sessões F2 Forti `status=ativa` | **0** |
| SoD | `F2_FORTIOS_SOD_POLICY=strict` |
| `backup_ref` | obrigatório na create de sessão (fail-closed) |
| Auditoria | `recordAudit` na mesma tx de create/revoke sessão |

**Veredito B:** **PASS**

## Subagente C — AWX `.81`

| Check | Resultado |
|-------|-----------|
| rsync playbooks + inventory + tower_api | **PASS** (inventory path corrigido) |
| rebuild `netops/awx-lab-api:0.1.0` | **PASS** · recreate sem `-v` |
| hash **dentro** do container | ida `80c43bfa…` · rb `82ed9d79…` |
| inventário `[lab_fortios_address_object_hw]` | presente · sem IP appliance |
| templates Tower | `lab-fortios-address-object-hw(+rollback)` |
| deps | ansible-core **2.17.6** · imagem com openssh/sshpass |
| `--syntax-check` ida + rollback | **PASS** |
| job launch / connect Forti | **não** executado |

**Veredito C:** **PASS**

## Subagente D — Segurança

| Severidade | Achado |
|------------|--------|
| Info | Escopo restrito a `firewall.address`; guards YAML bloqueiam policy/NAT/rota/intf/VDOM |
| Info | Rollback ownership-scoped; sem secret-bridge / kv get neste ciclo |
| Info | RO primary preservada; WRITE unbound |
| — | Zero I/O `.86` · zero allowlist live (tags nft `.82`/`.81` = 0) |

**Veredito D:** **GO_REAL_SESSION** (catálogo/binding/hashes/AWX verdes; execução real fica para ciclo seguinte com sessão + allowlist + launch)

## Subagente E — Gates

| Gate | Resultado |
|------|-----------|
| `pnpm --filter web typecheck` | PASS |
| `pnpm --filter web lint` | PASS |
| `pnpm --filter web test:unit` | PASS (929) |
| `pnpm --filter web test:contract` | PASS (323) |
| `pnpm --filter web trace:check` | PASS |
| `apps/worker/gates.sh` | PASS |
| `hash_playbooks.sh --check` | PASS |
| `gitleaks protect --staged` | **PASS** (no leaks) |
| coverage `.80` | **PASS** (`coverage:gate` exit 0 · All files ~79.96% · pisos OK) |
| E2E `.81` | **não** (sem alteração UI; sem sessão) |

## Confirmações finais

- I/O autenticado Forti `.86`: **não**
- Sessão F2 criada: **não**
- Device com credential WRITE: **0**
- Allowlist live / tags: **0**
- Push / prune / reset / reboot / `down -v`: **não**
