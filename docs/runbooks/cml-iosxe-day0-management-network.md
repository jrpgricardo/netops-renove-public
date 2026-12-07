# Runbook — Day-0 rede de gestão CML para `iosxe-ro` (SC-CML-IOSXE-R)

**Gate**: Day-0 L3 → depois `SC-CML-IOSXE-R` (SSH RO only)  
**Incremento**: `0046-lab-cml-iosxe-leitura`  
**Estado (2026-09-22)**: **PENDING_INFRA_ACCESS** — ver  
`docs/ops/evidence/cml-iosxe-mgmt-network-agente-a-20260922.md`.  
**Este documento não autoriza apply** até o Agente A (ou revalidação) emitir `SAFE_TO_IMPLEMENT`.

> Controller CML ≠ nó IOS-XE. F2 / escrita RouterOS / Forti policy / Internet: **fora**.

---

## 1. Objetivo

Criar conectividade L3 de **laboratório**, isolada e auditável, entre `lab-a` (`.82`)
e o nó `iosxe-ro` (`iol-xe`), para enable validate/discovery SSH RO — sem usar a LAN
`10.0.2.0/24` como rede de gestão do nó.

Plano de endereço **tentativo** (só após `SAFE_TO_IMPLEMENT` e confirmação anti-conflito no host):

| Papel | Endereço proposto |
|-------|-------------------|
| Rede | `172.20.85.0/24` |
| `.82` na L2 de gestão | `172.20.85.2/24` |
| `iosxe-ro` `Ethernet0/0` | `172.20.85.10/24` |
| Gateway | N/A se mesma L2 |

Se qualquer item conflitar no inventário host/Proxmox → **parar** com
`PENDING_NETWORK_PLAN_CONFLICT` (não escolher outro CIDR neste runbook).

---

## 2. Pré-condições que bloqueiam apply

| # | Pré-condição | Hoje (Agente A) |
|---|--------------|-----------------|
| P1 | Bridge/VLAN **lab** dedicada no host CML/Proxmox, nomeada e observável | **ausente** (SSH `.85` negado; Proxmox não inventariado) |
| P2 | External Connector CML apontando para essa bridge (**≠** System Bridge protegido) | só `NAT` / `System Bridge` |
| P3 | `.82` anexado à mesma L2 (NIC/VLAN) com endereço de gestão | só `eth0` na LAN |
| P4 | CIDR proposto sem conflito em host + Compose + rotas | sem conflito em `.82`; host **não** verificado |
| P5 | Lab com capacidade de criar link CML (nó BOOTED) | nó BOOTED · **0 links** |
| P6 | Alias RO `cml-iosxe-lab-ro` ativo (metadata) | ok (ciclos anteriores) |

**Veredito atual**: `PENDING_INFRA_ACCESS` → **não** executar §§4–6.

---

## 3. Modelo CML observado (leitura API)

| Artefato | Observação |
|----------|------------|
| Node definition `external_connector` | Configuração editável; conteúdo default tipicamente rótulo do conector host (`NAT` / bridge name) |
| System connectors | `virbr0` (NAT, `protected=false`, `ip_networks=[]`) · `bridge0` (System Bridge, `protected=true`, `operational=null`) |
| Links | Product API: `POST /api/v0/labs/{lab_id}/links` (criar) / delete por `link_id` (rollback) |
| Nó alvo | `iosxe-ro` · interfaces físicas `Ethernet0/0`–`0/3` (+ Loopback0) |

**Proibido neste runbook**: ligar `Ethernet0/0` ao **System Bridge** (LAN) ou assumir NAT
como SoT de gestão (sem `ip_networks`).

---

## 4. Procedimento apply (somente se `SAFE_TO_IMPLEMENT`)

Executar **serializado** (CML → Day-0 nó → reachability → allowlist → SC-CML-IOSXE-R).

### 4.1 Infra host (fora da API CML — operador/Proxmox)

1. Criar bridge/VLAN lab dedicada no host CML (nome lógico registrado na evidência sanitizada).
2. Anexar a VM `.82` à mesma L2; configurar `172.20.85.2/24` **somente** nessa interface.
3. Confirmar: sem rota default nova ampla; sem NAT ambíguo; sem overlap Compose/`10.0.2.0/24` como mgmt do nó.
4. Expor a bridge ao CML como conector externo **não protected** (inventário `external_connectors`).

### 4.2 Topologia CML

1. Adicionar nó `external_connector` no lab (ou selecionar conector já bound à bridge lab).
2. Configuração do conector = nome do device/bridge lab (não `bridge0` System Bridge).
3. Criar **um** link: conector ↔ `iosxe-ro` interface **`Ethernet0/0`**.
4. Não alterar outros nós/labs.

### 4.3 Day-0 mínimo no IOS-XE

Somente via console/serial CML (ou mecanismo lab homologado) — **não** via F2:

```text
interface Ethernet0/0
 ip address 172.20.85.10 255.255.255.0
 no shutdown
```

- Sem `ip route`, NAT, VLAN, ACL, usuário novo, certificado, serviço extra.
- Sem gateway se mesma L2 com `.82`.

### 4.4 Validação a partir de `.82`

1. Reachability L3 restrita ao `/32` do nó (sem varrer `/24`).
2. TCP/22 aberto (banner/HI observation) **sem** colar credencial em comando/log.
3. Só então allowlist temporária (`docs/runbooks/sc-cml-iosxe-r-allowlist-temp.md`).
4. SC-CML-IOSXE-R: cadastro device → validate #1 (HI) → pin → validate #2 → discovery RO.

---

## 5. Mudanças declaradas

| Camada | Mudança | Persistência se RO PASS |
|--------|---------|-------------------------|
| CML topology | + External Connector lab + 1 link para `Ethernet0/0` | **manter** se PASS |
| IOS-XE Day-0 | IPv4 em `Ethernet0/0` apenas | **manter** se PASS |
| `.82` host | endereço na NIC de gestão + allowlist temp | allowlist **remover**; NIC/IP lab conforme ops |
| NetOps app | device + binding RO após reachability | manter cadastro se PASS |

---

## 6. Rollback (obrigatório se aborto antes de HI confirmada)

Critério de aborto: falha em P1–P6 pós-início, reachability falha, HI não observável,
segredo exposto, ou operador interrupt **antes** de host identity confirmada.

Ordem de reversão:

1. `remove` allowlist `netops-cml-iosxe-r:*` + limpar `DEVICE_INSTALLATION_ALLOWLIST` se aplicada.
2. Remover link CML criado neste ciclo.
3. Remover nó External Connector criado neste ciclo (se não pré-existia).
4. Reverter Day-0 no nó (`no ip address` / shutdown iface) **somente** se a config foi aplicada neste ciclo e HI **não** confirmada.
5. Não destruir lab, volumes, nem outros nós.
6. Evidência: `rollback_executed=sim` + motivo.

Se SC-CML-IOSXE-R for **PASS**: **não** remover Day-0 nem link de gestão; só cleanup de allowlist/tags.

---

## 7. Evidências exigidas (sanitizadas)

| Artefato | Conteúdo mínimo |
|----------|-----------------|
| Agente A | veredito `SAFE` / `CONFLICT` / `INFRA` |
| Este ciclo | tip/commit; P1–P6; link criado (sim/não); Day-0 (sim/não); HI (observada/pin); validate/discovery; cleanup tags=0 |
| Nome sugerido | `docs/ops/evidence/b038-f1-cml-iosxe-YYYYMMDD.md` |

Proibido na evidência: senha, JWT, PEM, FP completo, dump running-config, IP de bancada não necessário.

---

## 8. Relação com outros runbooks

- Allowlist temp: `docs/runbooks/sc-cml-iosxe-r-allowlist-temp.md`
- Checklist sessão: `docs/runbooks/sc-cml-r-iosxe-node-checklist.md`
- Evidência A: `docs/ops/evidence/cml-iosxe-mgmt-network-agente-a-20260922.md`

---

## 9. F2

**Não iniciar.**
