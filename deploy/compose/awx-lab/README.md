# AWX Lab — controlador de laboratório (NUNCA produção)

Controlador **mínimo** com subset da API Tower v2 para o piloto
[Incremento 6 / AWX Real](../../../specs/0044-automacao-governada-awx-real/spec.md).

**Não é AWX upstream nem AAP.** Imagem pinada: `netops/awx-lab-api:0.1.0`
(ADR-0033, D-6-12 A). Compose separado: `deploy/compose/docker-compose.awx-lab.yml`
— **nunca** combinar com `docker-compose.yml` de produção via `-f`.

## O que sobe

| Serviço | Papel | Rede |
|---|---|---|
| `awx-lab-api` | Subset Tower v2 + ansible-core | `172.31.253.10` |
| `sim-iosxe-vlan` | Simulador HTTP VLAN | `172.31.253.20` |
| `sim-fortios-policy` | Simulador HTTP firewall_policy | `172.31.253.21` |
| `sim-routeros-vlan` | Simulador HTTP bridge-vlan RouterOS (W2) | `172.31.253.22` |

Rede bridge `netops-awx-lab` = **`172.31.253.0/24`** (distinta de
`10.240.0.0/24 / 172.31.241` produção, `242` testes, `250/251/252` devices/inc3a).
O pedido ocasional de `172.31.251.0/24` **não** se aplica aqui: `251` já
é usado pelo allowlist/host de validação inc3a.

## Templates

| ID Tower (catálogo) | Playbook |
|---|---|
| `lab-iosxe-vlan` | `playbooks/lab_iosxe_vlan.yml` |
| `lab-fortios-fw-policy` | `playbooks/lab_fortios_fw_policy.yml` |
| `lab-iosxe-vlan-rollback` | `playbooks/rollback_iosxe_vlan.yml` |
| `lab-fortios-fw-policy-rollback` | `playbooks/rollback_fortios_fw_policy.yml` |
| `lab-fortios-address-object` | `playbooks/lab_fortios_address_object.yml` |
| `lab-fortios-address-object-rollback` | `playbooks/rollback_fortios_address_object.yml` |
| `lab-fortios-address-object-hw` | `playbooks/lab_fortios_address_object_hw.yml` |
| `lab-fortios-address-object-hw-rollback` | `playbooks/rollback_fortios_address_object_hw.yml` |
| `lab-routeros-vlan` | `playbooks/lab_routeros_bridge_vlan.yml` |
| `lab-routeros-vlan-rollback` | `playbooks/rollback_routeros_bridge_vlan.yml` |
| `lab-routeros-vlan-hw` | `playbooks/lab_routeros_bridge_vlan_hw.yml` |
| `lab-routeros-vlan-hw-rollback` | `playbooks/rollback_routeros_bridge_vlan_hw.yml` |

Hashes: `playbooks/CONTENT_HASHES.md` + `./hash_playbooks.sh`.

## API (subset)

- `GET /api/v2/ping/`
- `GET /api/v2/job_templates/<id>/`
- `POST /api/v2/job_templates/<id>/launch/` — corpo com `extra_vars` e
  `credential_injection` **só em memória/tmpfs**
- `GET /api/v2/jobs/<id>/` — status sem eco de segredo

Auth: `Authorization: Bearer $AWX_LAB_API_TOKEN`.

## Subir (só VM Linux, após confirmação explícita)

```bash
cp deploy/compose/awx-lab/.env.example deploy/compose/awx-lab/.env
# editar .env com tokens efêmeros — nunca versionar .env
docker compose -f deploy/compose/docker-compose.awx-lab.yml \
  --env-file deploy/compose/awx-lab/.env up -d --build
```

Web (runtime, via OpenBao / env da app — ADR-0035):

- `AWX_BASE_URL=http://127.0.0.1:18500` (porta publicada do lab)
- `AWX_TOKEN=<mesmo valor de AWX_LAB_API_TOKEN>`

## Runbooks

- [Operação](../../../docs/runbooks/awx-lab-operacao.md)
- [PKI / callback](../../../docs/runbooks/awx-lab-pki-callback.md)
- [Allowlist proposta (NÃO aplicar)](../../../docs/runbooks/awx-lab-allowlist-proposta.md)

## Segurança

- Contêiner `read_only` + `tmpfs /tmp` + `cap_drop: ALL`.
- Sem store permanente de credencial de equipamento.
- Sem firewall apply neste pacote (D-6-08 exige autorização nomeada).
- Sem segredos reais no repositório.
