# CML — inventário RO de imagens / node definitions (candidatos L2·VLAN F2)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-22 |
| agente | A — inventário imagens/capacidade CML |
| controller | `netops-cml-free` (lab) · Product API v0 |
| auth | JWT sessão RO `cml-controller-ro` (Bearer) · **sem** WRITE |
| mutação | **zero** (sem start/stop, create lab, links, allowlist, push) |
| iosxe-ro | **não** tocado via SSH/CLI neste inventário (só metadata/API controller) |
| veredito | **candidato_L2_possivel** |

## Declaração de escopo

```text
Autorizadas: .82 (orquestra) · .85 (CML controller API RO)
Proibidas: WRITE · start/stop · criar/alterar lab · Forti/RouterOS · F2 execute · allowlist · push · revelar JWT/senha/PEM
```

## Auth e endpoints (descoberta)

JWT em `secrets/lab-ro/cml-controller-ro.jwt` estava **rejeitado (401)** apesar de `exp` futuro (provável invalidação de sessão no controller). Renovação **somente RO** via `POST /api/v0/authenticate` (usuário lógico `cml-controller-ro`) → JWT fresco em `/tmp/cml-controller-ro.jwt` + espelho local do alias RO. **Nenhum** valor de segredo neste arquivo.

| Endpoint | HTTP | Nota |
|----------|------|------|
| `GET /api/v0/system_information` | 200 | também sem auth |
| `GET /api/v0/authok` | 204 | sessão RO ok |
| `GET /api/v0/node_definitions` | 200 | 45 defs |
| `GET /api/v0/image_definitions` | 200 | 12 imagens instaladas |
| `GET /api/v0/labs` | 200 | 4 labs (vazios; ver abaixo) |
| `GET /api/v0/sample/labs` | 200 | catálogo community (referência) |
| `GET /api/v0/system_stats` | 200 | capacidade host |
| `GET /api/v0/system/external_connectors` | 200 | NAT + IOSXE-MGMT/`bridge85` |
| `GET /api/v0/users` | 200 | `admin` + `cml-controller-ro` |
| `GET /api/v0/images`, `/images/definition`, `/available_images` | 404 | não usados nesta build 2.10 |
| `GET /api/v0/licensing` | 403 RO · 200 admin GET | RO sem permissão; admin **só GET** sanitizado (ver readiness) |
| `GET /api/v0/system/compute_hosts` | 403 | RO |

Controller: `version=2.10.0+build.13` · `ready=true`.

## Capacidade (sanitizada)

| Métrica | Valor observado |
|---------|-----------------|
| CPU host | 6 · carga ~0,5–4% |
| RAM host | ~19,5 GiB total · ~18,4 GiB free |
| Disco (all) | ~88 GiB total · ~80 GiB free |
| Licença (admin GET) | `CML_Personal` EVAL · **max=1** · **in_use=1** · description cita 20 nodes; teto efetivo EVAL=1 |
| capacity_slot_available | **no** (nó `iosxe-ro` STOPPED ainda conta em `in_use`) |

Labs do usuário RO: 4 labs vazios de teste. Lab admin `netops-iosxe-ro` **não** listado ao RO; inventário de nós só via GET admin (sem mutação). Detalhe de decisão: `cml-iosxe-l2-candidate-readiness-20260922.md`.

## Classificação Cisco (defs + imagens)

Critério: `general.nature` + descrição API + presença de `image_definitions` instalada. **Nome sozinho não prova VLAN CLI** — elegibilidade F2 VLAN permanece **preliminar** até prova RO `show vlan` / feature set no nó.

### Imagens Cisco instaladas (elegibilidade F2 preliminar)

| id lógico | tipo/modelo (API) | estado | evidência | RAM / licença | elegibilidade F2 VLAN |
|-----------|-------------------|--------|-----------|---------------|------------------------|
| `ioll2-xe` + img `ioll2-xe-17-18-02` | nature=`switch` · “Cisco IOL XE Switch (Docker)” · driver `iol` | imagem **instalada** · **sem** nó desse tipo visível ao RO | nature switch + imagem presente; **sem** prova CLI VLAN neste ciclo | RAM def **1024 MiB** · 1 CPU · licença **n/d** (403) | **candidato_L2_possivel** (IOS-XE L2) — falta homologar CLI no nó |
| `iosvl2` + img `iosvl2-2020` | nature=`switch` · “Cisco IOSv-L2 Virtual Switch” · driver kvm/`iosvl2` | imagem **instalada** · sem nó visível RO | nature switch + imagem; plataforma **IOSv-L2** (não IOL-XE) | RAM def **768 MiB** · 1 CPU · licença n/d | L2/switching_provavel **fora** do contrato playbook `lab_cml_iosxe_vlan` (IOS-XE) até ADR/escopo |
| `iol-xe` + img `iol-xe-17-18-02` | nature=`router` · “Cisco IOL XE Router (Docker)” | imagem instalada; nó lab histórico `iosxe-ro` (IOL-XE) | nature **router**; ciclo F2 anterior: `show vlan` **ausente** | RAM def **1024 MiB** | **iol_sem_l2** / `F2_UNSUPPORTED_ON_IOL` (já tagueado) |
| `iol-xe-serial-4eth` + img `…-17-18-02` | nature=`router` · IOL XE 4E | imagem instalada | nature router; sem hits vlan na def | RAM **1024 MiB** | **routing_only** / iol_sem_l2 |
| `iosv` + img `iosv-159-3-m12` | nature=`router` · IOSv | imagem instalada | nature router | n/d na image_def (herda) | **routing_only** |
| `asav` + img `asav-9-24-1` | nature=`firewall` | imagem instalada | firewall | n/d | **desconhecido** p/ F2 VLAN (fora escopo) |

### Defs Cisco **sem** imagem instalada (não bootáveis agora)

| id lógico | nature | classificação | elegibilidade F2 |
|-----------|--------|---------------|------------------|
| `cat9000v-q200` / `cat9000v-uadp` | switch (BETA) | L2/switching_provavel **sem imagem** | inelegível até image_definition |
| `nxosv9000` | switch | L2/switching_provavel **sem imagem** · NX-OS ≠ IOS-XE playbook | inelegível p/ F2 atual |
| `cat9800` | switch (WLC) | desconhecido / não VLAN switch clássico | inelegível |
| `cat8000v` / `csr1000v` / `iosxrv9000` / `xrd` | router | routing_only · **sem imagem** | inelegível |
| `unmanaged_switch` | switch (bridge CML) | L2 forwarding sem CLI IOS-XE | **não** candidato F2 playbook |
| cat-sdwan-* | misto | desconhecido p/ VLAN L2 IOS-XE | inelegível |

## Labs / nós visíveis ao RO (sanitizado)

| id lógico (prefixo) | título | estado | nodes | evidência |
|---------------------|--------|--------|-------|-----------|
| `addbde1d…` | `should-fail` | `DEFINED_ON_CORE` | 0 | lab vazio (teste permissão RO) |
| `c1a53191…` | `ro-should-fail` | `DEFINED_ON_CORE` | 0 | idem |
| `f02a734e…` | `blocked` | `DEFINED_ON_CORE` | 0 | idem |
| `8d487e9f…` | `blocked-ro-test` | `DEFINED_ON_CORE` | 0 | idem |

Nenhum nó IOS-XE / IOL-L2 listado sob o usuário RO. Metadata local (não API lab admin): EC `bridge85` / IOSXE-MGMT operacional; IDs locais de EC/nó gestão preservados em `secrets/lab-ro/*.id` (não reproduzidos por completo aqui).

## Conectores externos (contexto gestão)

| label | device lógico | forwarding | allowed |
|-------|---------------|------------|---------|
| NAT | `virbr0` | NAT | sim |
| IOSXE-MGMT | `bridge85` | BRIDGE | sim |

Sem listar redes IPv4 de bancada.

## Veredito

**candidato_L2_possivel**

Motivo: o controller lab **possui** `image_definitions` instalada `ioll2-xe-17-18-02` acoplada à node definition `ioll2-xe` com `nature=switch` e descrição de switch IOL XE. Isso é o melhor candidato API para retomar F2 VLAN **sem** reutilizar o IOL-XE router atual.

Limites explícitos:

1. Nature/descrição **≠** prova de `show vlan` / comando `vlan` — exige nó bootado + descoberta RO futura.
2. Nenhum nó `ioll2-xe` está visível/criado sob RO neste inventário; criar/iniciar nó está **fora** deste agente.
3. `iosvl2` é L2 instalado, mas **não** é o contrato IOS-XE do playbook F2 atual.
4. Lab `iosxe-ro` (IOL-XE router) permanece **não elegível** (`iol_sem_l2`), alinhado a `f2-cml-iosxe-compatibility-decision-20260922.md`.

## Próximo passo sugerido (fora deste inventário)

Decisão PM/lab: provisionar nó **`ioll2-xe`** em lab isolado (Day-0 gestão dedicada, ≠ mutar `iosxe-ro`) → prova CLI RO VLAN → tag `cml_iosxe_vlan_l2_capable` → retomar SC-CML-IOSXE-W.

## Proibido neste arquivo

Senha, JWT, PEM, fingerprint completo, IP de gestão completo, dump de config/topologia admin, token OpenBao.
