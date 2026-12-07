# Checklist — alocação de gestão para candidato L2 CML (pré-provisionamento)

**Uso:** preenchimento **humano/PM** antes de qualquer lab `ioll2-xe` / Cat9000v.  
**Não** autoriza criar lab, aplicar IP no nó, allowlist ou F2.  
**Não** inventar endereço: só registrar o IP **formalmente** alocado.

## Rede dedicada (já existente — não alterar)

| Item | Valor documentado |
|------|-------------------|
| CIDR lab | `172.20.85.0/24` |
| Bridge / EC | `bridge85` · External Connector lab (`IOSXE-MGMT`) |
| `.82` | `172.20.85.2/24` (`ens19`) |
| `iosxe-ro` (preservar) | `172.20.85.10/24` · Eth0/0 |
| NAT / System Bridge / LAN `10.0.2.0/24` | **proibidos** como caminho de gestão do candidato |

## Alocação do candidato (preencher)

| Campo | Valor | Notas |
|-------|--------|------|
| IP gestão candidato | `_a_preencher_` | ≠ `.2` · ≠ `.10` · `/32` na mesma L2 |
| Máscara / gw | `/24` · gw N/A se mesma L2 | Alinhado ao Day-0 iosxe-ro |
| Interface no nó | ex. primeira Ethernet do node_def | Confirmar no provisionamento |
| Vínculo | 1 link nó ↔ EC dedicado | Lab **novo**; não editar links do `netops-iosxe-ro` |
| Lab title planejado | ex. `lab_cml_iosxe_vlan_capable` | Isolado |
| Node definition | `ioll2-xe` (preferido c/ imagem) ou Cat9000v | Cat9000v exige imagem instalada |
| Credencial | só RO | **Sem** WRITE neste prep |
| Alocado por | | data UTC |
| Aprovado por | | |

## Rollback do lab candidato (quando provisionado no futuro)

1. Não tocar `iosxe-ro` / `netops-iosxe-ro`.
2. Remover allowlist temp do candidato se existir.
3. Apagar **somente** o lab novo se prova L2 falhar.
4. Revogar tags capable se aplicadas por engano.

## Critérios de saída

- [ ] IP preenchido e aprovado → desbloqueia item rede de `SAFE_TO_PROVISION`
- [ ] Capacidade CML (slot) confirmada em paralelo — ver `cml-iosxe-l2-unlock-decision-20260922.md`
