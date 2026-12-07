# Plano (não executado) — lab candidato L2 CML IOS-XE

| Campo | Valor |
|-------|--------|
| status | **NÃO EXECUTADO** — bloqueado por licença + IP |
| veredito_ciclo | PENDING_CML_IMAGE_CAPABILITY |
| data | 2026-09-22 |

## Pré-condições (todas obrigatórias)

1. Licença CML com slot livre para **≥1** nó adicional **sem** alterar `netops-iosxe-ro`.
2. IP de gestão **documentado** na L2 `172.20.85.0/24`, distinto de `.2` (`.82`) e `.10` (`iosxe-ro`).
3. Imagem: preferir Cat9000v se importada; senão `ioll2-xe-17-18-02` (L2 ainda a provar).
4. External Connector `bridge85` existente — **reutilizar** por link novo no **lab novo** (não editar links do lab iosxe-ro).
5. Guarda fail-closed vigente; sem auto-tag capable.

## Desenho isolado (quando liberado)

| Item | Valor proposto |
|------|----------------|
| lab_title | `lab_cml_iosxe_vlan_capable` |
| nó | 1× `ioll2-xe` (ou Cat9000v) |
| links | 1× nó iface gestão ↔ EC dedicado |
| outros nós | nenhum |
| Day-0 | IPv4 gestão mínimo + SSH |
| credencial | somente alias RO existente / novo RO — **sem** WRITE |
| prova L2 | RO: `show vlan` / `show vlan id <lab>` deve ser reconhecido |
| tag | `cml_iosxe_vlan_l2_capable` **só** após prova |
| rollback | apagar **somente** o lab novo se L2 falhar; iosxe-ro intacto |

## Explicitamente fora

F2 VLAN · AWX WRITE · allowlist live · sessão F2 · mutação Forti/RouterOS · import sem autorização PM.
