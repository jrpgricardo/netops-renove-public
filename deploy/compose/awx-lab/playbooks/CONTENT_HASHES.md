# Hashes de conteúdo — playbooks homologados (ADR-0034 `content_hash`)

**Não é segredo.** `content_hash` é público por design: o gate de drift
(`automation_playbook_alignment`, ADR-0034 regra 2) compara este valor contra
o que está catalogado em `automation_playbook.content_hash` antes de qualquer
launch. Hash divergente ou ausente → `awx_drift`, zero launch.

## Como calcular

```bash
cd deploy/compose/awx-lab/playbooks
./hash_playbooks.sh            # imprime "<sha256>  <arquivo>"
./hash_playbooks.sh --check    # confere contra a tabela abaixo; falha se
                                 # divergir ou se algum valor ainda for
                                 # PENDING_COMPUTE
```

Equivalente manual (`sha256sum` em Linux, `shasum -a 256` em macOS):

```bash
sha256sum lab_iosxe_vlan.yml lab_fortios_fw_policy.yml \
          rollback_iosxe_vlan.yml rollback_fortios_fw_policy.yml \
          lab_routeros_bridge_vlan.yml rollback_routeros_bridge_vlan.yml \
          lab_routeros_bridge_vlan_hw.yml rollback_routeros_bridge_vlan_hw.yml \
          lab_cml_iosxe_vlan.yml rollback_cml_iosxe_vlan.yml \
          lab_fortios_address_object.yml rollback_fortios_address_object.yml \
          lab_fortios_address_object_hw.yml rollback_fortios_address_object_hw.yml
```

## Tabela

Placeholder de referência para playbook ainda não homologado: `PENDING_COMPUTE`
— `hash_playbooks.sh` (ou o comando manual acima) preenche o valor real.

| Playbook | SHA-256 | Última verificação |
|---|---|---|
| `lab_iosxe_vlan.yml` | `2362159f89d17a06b161cc80cf6b556a60aff863212175bf3b418f3ff2e15964` | 2026-09-13 (`hash_playbooks.sh`) |
| `lab_fortios_fw_policy.yml` | `7fe20a14ebc15f53ae3473ebaf0803dd1c7836fc67f2fddd0bed49648caf7531` | 2026-09-13 (`hash_playbooks.sh`) |
| `rollback_iosxe_vlan.yml` | `2dcded6f1dc2392810b368dce5507826894019a78a84713cc31e9d6e0b6f5293` | 2026-09-13 (`hash_playbooks.sh`) |
| `rollback_fortios_fw_policy.yml` | `f277658990a69fd14af455729191d8aa2240f282ebcc8b5036c5ce16ae122ece` | 2026-09-13 (`hash_playbooks.sh`) |
| `lab_routeros_bridge_vlan.yml` | `c4ec97e3247a2f8884b3aa7e51fd305c8d3496729f8c6f2efcadb2c29870b968` | 2026-09-18 (B-034 https_basic) |
| `rollback_routeros_bridge_vlan.yml` | `fc19279235054a97e7fca6e48ed5d095d424c69377de06a891864fd089d92e04` | 2026-09-18 (B-034 https_basic) |
| `lab_routeros_bridge_vlan_hw.yml` | `44907c73186987e76fa2180436d5ded0c3c8a21d9f745864e02409e023e121b8` | 2026-09-18 (T1271 HTTPS:443) |
| `rollback_routeros_bridge_vlan_hw.yml` | `df50983f4a27a9476591cf656667267853b645abbf469978f15e8c39971ea1e1` | 2026-09-18 (T1271 HTTPS:443) |
| `lab_cml_iosxe_vlan.yml` | `f5473f4b0d24ac8cdc26740308a997c39babb0652514c98813d9b4cfbc071db3` | 2026-09-24 (T1392 vlan_name)
| `rollback_cml_iosxe_vlan.yml` | `7d9354d569a62585cdf873e5b219b3a46389a3c98302bdb68678bb75cdf4ea24` | 2026-09-23 (T1391 pos-condicao sem failed_when rc)
| `lab_fortios_address_object.yml` | `b82039c01a9919b4be9e6937a1ec7af083a2ca1b91e70991be7bc6e5ea429c05` | 2026-09-25 (F2 address sim; subnet Jinja fail-closed)
| `rollback_fortios_address_object.yml` | `861cb4623f0e4e6027a045bb04fb4b8d4ca23af753f9aa3f535b268a9588a2e8` | 2026-09-25 (F2 address sim)
| `lab_fortios_address_object_hw.yml` | `759900951f606818cdbc4fc3885e46e9347a8575f7d448b614da286da0bae8e0` | 2026-09-25 (F2 address HW; subnet Jinja fail-closed)
| `rollback_fortios_address_object_hw.yml` | `82ed9d797c5a1006d70a88f9a046bb8b1f27e7b5292caf0b26bf8c6cf55db036` | 2026-09-25 (F2 address HW homologado catálogo)

## Regra operacional

- Qualquer edição de um destes arquivos invalida o hash acima. Rode
  `hash_playbooks.sh` de novo e leve o valor novo para a linha de catálogo
  correspondente (`admin_plataforma`, D-6-07 A) — nunca sobrescreva o
  `content_hash` já publicado; publique nova versão (mesma regra do Corte B).
- `hash_playbooks.sh` **nunca** escreve neste arquivo automaticamente. A
  atualização do catálogo é ato deliberado, auditado, de quem homologa —
  não efeito colateral de script.
- Job template AWX sem linha correspondente aqui, ou hash divergente,
  produz `awx_drift` em runtime (T1035/T1036) — isso é o gate funcionando,
  não um defeito do script.
- RouterOS simulador: slugs `lab-routeros-vlan` / `lab-routeros-vlan-rollback`;
  JT Tower = mesmo id; alvo = `sim-routeros-vlan` HTTP:8490 — nunca RB5009 neste YAML.
- RouterOS HW (T1271): slugs `lab-routeros-vlan-hw` / `lab-routeros-vlan-hw-rollback`;
  HTTPS `:443` + `extra_vars.target` runtime; hashes **distintos** dos do simulador.
  Homologação no catálogo DB e launch contra hardware **permanecem BLOQUEADOS** até
  autorização datada SC-134 assinada (D-C-01/02/06).
- FortiOS Address Object (F2 sim): slugs `lab-fortios-address-object` /
  `lab-fortios-address-object-rollback`; inventário `[lab_fortios_address_object]`
  → `ansible_host=sim-fortios-policy` HTTP:8480 (mesmo serviço Compose).
  Ownership `netops-f2:<correlation>` obrigatório; DELETE sem marker → 403.
  **Não** é caminho HW `.86`.
- FortiOS Address Object HW (SC-FTG-W): slugs lab-fortios-address-object-hw /
  lab-fortios-address-object-hw-rollback; inventário lógico [lab_fortios_address_object_hw]
  sem IP; destino extra_vars.target runtime HTTPS:443. Catálogo/hashes homologados
  (`ehPlaybookHwF2FortiosHomologado=true`). Launch appliance ainda exige WRITE +
  sessão SC-FTG-W + pré-check RO + allowlist (não é homologação de catálogo).
- **T1422:** tip ida sim `b82039c0…` / HW `75990095…` (pós-Jinja). Se o DB ainda
  tiver `80c43bfa…` (pré-T1417), republicar **nova versão** — ver
  `docs/runbooks/awx-lab-catalogo-fortios-address-object.md`. Não sobrescrever.
