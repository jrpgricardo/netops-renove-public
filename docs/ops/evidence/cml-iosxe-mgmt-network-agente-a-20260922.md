# Agente A — inventário rede gestão IOS-XE CML (2026-09-22)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-22 (re-run live) |
| gate | `SC-CML-IOSXE-R` / Day-0 gestão |
| veredito | **SAFE_TO_IMPLEMENT** |
| cidr_proposto | `172.20.85.0/24` (aplicado no ciclo Cenário 1) |
| conflito_cidr_observado | **não** (Proxmox / `.82` / CML) |
| bridge_proposta | `vmbr85` / CML `bridge85` (isolada; ≠ NAT/System Bridge) |
| nic_82 | `ens19` → `.2/24` |
| nó | Eth0/0 → `.10/24` |
| escrita_neste_agente | **não** (só inventário; apply = Agentes B/C) |
| push | **não** |

## Declaração

```text
Autorizadas: .82 · .85 · Proxmox host lab (leitura)
Proibidas: produção · Internet · cliente · System Bridge/NAT como mgmt nó · LAN 192.168.2 como mgmt nó
```

## Veredito

**SAFE_TO_IMPLEMENT** — sem conflito de CIDR; caminho L2 dedicado viável; EC Free exige nome `bridgeN`/`virbrN`.

Sucessor: Day-0 + SC-CML-IOSXE-R — `cml-iosxe-mgmt-network-ciclo-20260922.md` · `b038-f1-cml-iosxe-20260922.md`.

---

## Anexo — inventário preliminar (mesmo dia, pré-infra)

> O bloco abaixo regista o estado **antes** do inventário Proxmox/bridge (`PENDING_INFRA_ACCESS`). Mantido para rastreio; **não** prevalece sobre o veredito SAFE acima.

### Texto histórico PENDING_INFRA_ACCESS

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-22 |
| gate | `SC-CML-IOSXE-R` / Day-0 gestão |
| veredito | **PENDING_INFRA_ACCESS** |
| cidr_proposto | `172.20.85.0/24` (tentativo; **não** aplicado) |
| conflito_cidr_observado_em_.82 | **não** |
| escrita_cml_ou_iosxe | **não** |
| vm | `lab-a` (leitura) · `netops-cml-free` (API RO) |
| push | **não** |

> Sanitizado: sem JWT, senha, PEM, fingerprint, dump de config, ou inventário bruto de host.

## Declaração de escopo

```text
Autorizadas: .82 (leitura) · .85 (CML Product API RO)
Proibidas: produção · Internet · cliente · mutação de bridge/VLAN/Proxmox · inventar CIDR alternativo
```

## Inventário (somente leitura)

| Superfície | Achado sanitizado |
|------------|-------------------|
| Rotas `.82` | Sem rota/prefixo `172.20.0.0/16` nem `172.20.85.0/24` |
| Interfaces `.82` | `eth0` na LAN lab; bridges Docker Compose `netops-data0` / `netops-edge0`; **sem** NIC secundária para rede dedicada |
| Docker/Compose | Subnets observadas em faixa Compose lab (`10.240.0.0/24 / 172.31.241`); **sem** `172.20.85.0/24` |
| Conectividade `.82`↔controller `.85` | TCP API controller **ok** (sessão RO prévia) |
| SSH host `.85` | **Permission denied** (BatchMode) — sem inventário de bridges/VLANs do hypervisor |
| Conectores CML | `NAT` (`virbr0`, não protected) · `System Bridge` (`bridge0`, **protected**) |
| NAT `ip_networks` | lista **vazia** — sem CIDR SoT |
| System Bridge `operational` | **null** — sem CIDR SoT; conector protegido |
| Lab topologia | 1 nó `iosxe-ro` (`iol-xe`, BOOTED) · **0 links** · L3 `ip4` vazio nas Ethernet |
| Proxmox / bridge host | **não observável** sem acesso infra (sem API/SSH útil a partir desta sessão) |

## Verificação de conflito do CIDR proposto

| Prefixo | Em `.82` (rotas/addr/Docker) | Em conectores CML (SoT) | Conclusão parcial |
|---------|------------------------------|-------------------------|-------------------|
| `172.20.85.0/24` | **ausente** | **ausente** | Sem conflito local observado |
| Prefixos Compose lab | em uso (`172.31.*`) | n/a | Sem sobreposição com proposta |
| LAN `10.0.2.0/24` | em uso (`eth0`) | System Bridge tipicamente acoplado ao host | **proibida** como rede de gestão do nó IOS-XE (guarda do ciclo) |

**Não** é `PENDING_NETWORK_PLAN_CONFLICT`: o CIDR proposto **não** colide com o inventário legível em `.82`/Compose/CML API.

## Por que não `SAFE_TO_IMPLEMENT`

A arquitetura exige L2 dedicada lab entre `.82` e `iosxe-ro` **fora** da LAN `10.0.2.0/24`. Isso depende de:

1. bridge/VLAN de laboratório **criada e nomeada** no host CML / Proxmox;
2. External Connector CML apontando para essa bridge (hoje só existem NAT e System Bridge protegido);
3. anexo de `.82` à mesma L2 (NIC/VLAN) com endereço de gestão — `.82` hoje **não** tem interface para a faixa proposta;
4. confirmação de que a bridge **não** é a LAN nem caminho para produção/Internet.

Nenhum desses itens é observável ou aplicável com a superfície atual (API CML + host `.82` sem SSH `.85` / Proxmox). Mutar System Bridge ou NAT para “forçar” L3 seria inventar caminho e/ou usar rede proibida.

## Veredito

```text
PENDING_INFRA_ACCESS
```

Implicação (Cenário 2 do ciclo):

- **não** criar bridge, VLAN, External Connector, link CML nem Day-0 no IOS-XE;
- preparar runbooks, dry-runs de allowlist, testes e rollback documental;
- **não** marcar `SC-CML-IOSXE-R` como PASS.

## Informações necessárias do operador (fora do Git)

1. Acesso controlado ao host CML / Proxmox lab para inventariar e criar bridge/VLAN **marcada lab**.
2. Confirmação escrita de que a bridge dedicada **não** é `bridge0`/LAN `10.0.2.0/24`.
3. Anexo de `.82` à mesma L2 (NIC ou VLAN) sem NAT ambíguo.
4. Após infra: revalidar ausência de conflito do CIDR proposto (ou registrar `PENDING_NETWORK_PLAN_CONFLICT` se houver colisão no host).
5. Só então retomar apply Day-0 → allowlist temporária → SC-CML-IOSXE-R.

## F2

**Não iniciada.**
