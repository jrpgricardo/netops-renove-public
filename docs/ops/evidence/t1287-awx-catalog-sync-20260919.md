# T1287 — sync catálogo AWX Lab `.81` + hashes HW — 2026-09-19

**Resultado:** `pass`  
**Escopo:** YAML/hashes em disco + imagem AWX; conferência vs DB `.82`  
**Sem** escrita RB5009 · **sem** B-037

| Camada | Resultado |
|--------|-----------|
| sync playbooks `.82`→`.81` | pass (rsync playbooks + firewall) |
| `hash_playbooks.sh --check` na `.81` | pass (todos OK) |
| rebuild `awx-lab-api` (bake YAML) | pass |
| hash **dentro** do container `/app/playbooks/*_hw.yml` | ida `44907c73…` · rollback `df50983f…` |
| DB `.82` slugs `lab-routeros-vlan-hw*` ativos homologados | mesmos hashes · `match_homologado` |
| drift | **não** |

**Nota:** rsync completo do repo falhou em PKI (permissão); sync cirúrgico de playbooks/scripts foi suficiente para T1287.
