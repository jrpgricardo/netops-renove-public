# Allowlist do host — laboratório AWX (D-6-08 / T1028)

## Estado (2026-09-13)

O PM autorizou **pelo nome** a aplicação **temporária** de T1028 na VM de
validação, com escopo estrito:

| Regra | Spec |
|---|---|
| ACCEPT | `172.31.253.0/24` → `172.31.241.0/24` TCP **3443** · comment `netops-awxlab-callback:permite` |
| DROP | resto `172.31.253.0/24` → `172.31.241.0/24` · comment `netops-awxlab-callback:nega` |

Script: `deploy/host-firewall/awx-lab-callback-allowlist.sh` (`apply` /
`remove` / `status`).

Restrições permanentes:

- **Não** publicar 3443 no host.
- **Não** `0.0.0.0/0` nem porta `any`.
- **Não** persistir via `iptables-save` / política de produção.
- **Remover sempre** ao fim do ensaio — inclusive em falha (`trap` no
  orquestrador). Evidência de `status` antes/depois.

Rede-A: só `awx-lab-api` dual-home em `netops-edge0`; sims só em
`netops-awx-lab`. Opção B (publish 3443) **rejeitada**.

## Por que a allowlist existe

`docker-compose.awx-lab.yml` sobe `netops-awx-lab`/`172.31.253.0/24`. Com
Rede-A, o `awx-lab-api` também entra em `netops-edge0` e a chain
`DOCKER-USER` passa a ver tráfego lab→edge. Sem as duas regras tagged, o
callback HTTPS para `web:3443` fica bloqueado pela política de isolamento.

## Publicação Compose (loopback — não é T1028)

| Serviço | Porta interna | Publicada (default) |
|---|---|---|
| `awx-lab-api` | 8080 | `127.0.0.1:${AWX_LAB_API_PUBLISHED_PORT:-18500}` |
| `sim-iosxe-vlan` | 8470 | `127.0.0.1:${AWX_LAB_SIM_IOSXE_PUBLISHED_PORT:-18470}` |
| `sim-fortios-policy` | 8480 | `127.0.0.1:${AWX_LAB_SIM_FORTIOS_PUBLISHED_PORT:-18480}` |

## O que T1028 NÃO cobre

- Equipamento de produção / rede de dispositivos de cliente.
- Direção inversa (produção → laboratório).
- Substituição de `connector-allowlist.conf` (egress do worker).

## Uso na VM

```bash
sudo bash deploy/host-firewall/awx-lab-callback-allowlist.sh apply
sudo bash deploy/host-firewall/awx-lab-callback-allowlist.sh status
# … ensaio callback / E2E …
sudo bash deploy/host-firewall/awx-lab-callback-allowlist.sh remove
sudo bash deploy/host-firewall/awx-lab-callback-allowlist.sh status
```

## Rastreabilidade

- ADR-0036 (D-6-08), ADR-0033; decisão PM 2026-09-13
- `deploy/host-firewall/awx-lab-callback-allowlist.sh`
- `docs/runbooks/awx-lab-pki-callback.md`
- Incidente `docs/incidents/2026-08-29-prune-nao-autorizado.md`
