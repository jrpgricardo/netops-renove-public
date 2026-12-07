# CML IOS-XE — readiness candidato L2 / F2 VLAN (2026-09-22)

| Campo | Valor |
|-------|--------|
| tip_final | `2df6811` |
| veredito | **PENDING_CML_IMAGE_CAPABILITY** |
| capacity_slot_available | **no** |
| sub_bloqueios | licença Personal EVAL **max 1 / in_use 1** · IP 2º host na L2 dedicada **não alocado** · L2 CLI **não** comprovada |
| lab_iosxe_ro | **intocado** (só metadata GET admin; sem start/stop/SSH/CLI) |
| F2 VLAN | **não** executado |
| provisionamento_novo_lab | **não** |

## Reconfirmação live (Agente A · capacidade)

`GET /api/v0/licensing` (admin, **somente leitura** — RO devolve 403):

| Campo sanitizado | Valor |
|------------------|--------|
| product_license.active | `CML_Personal` |
| authorization.status | `EVAL` |
| feature.name | CML - Personal License |
| feature.description | Personal License with **20 nodes capacity included** (texto do produto) |
| feature.max | **1** (teto efetivo sob EVAL) |
| feature.in_use | **1** |
| feature.status | `EVAL` |
| expires | 2026-12-21 (data; sem chave/UDI sensível) |

Lab admin `netops-iosxe-ro`: nós `iosxe-ro` (`iol-xe`, **STOPPED**) + `iosxe-mgmt-ec` (`external_connector`, **STOPPED`). `in_use=1` com nó **parado** → slot **não** libera só por stop. EC não conta no `in_use`.

`capacity_slot_available=no` sem ampliar/ativar licença **ou** remover o nó licenciado (proibido neste ciclo).

## Decisão

Existem imagens em disco com L2 **preliminar** (`ioll2-xe-17-18-02`, e `iosvl2-2020` fora do contrato IOS-XE). **Não** há caminho factual neste ciclo para `L2_CANDIDATE_READY`:

1. **Licença**: CML Personal EVAL reporta limite de **1** nó com **1** em uso (lab `netops-iosxe-ro` / `iosxe-ro`). Criar/iniciar segundo nó concorrente exigiria alterar ou desalojar o lab atual — **proibido**.
2. **Imagem Cat9000v** (IOS-XE switching preferível ao contrato): node_definition presente, **imagem ausente**.
3. **Rede**: L2 dedicada `172.20.85.0/24` + EC `bridge85` **permanecem** (documentados); NIC `.82` up. **Não** há endereço de gestão documentado livre para um segundo host — inventar IP é proibido → também **PENDING_NETWORK_ALLOCATION**.
4. **Prova L2**: sem nó SSH-reachable novo, não há `show vlan` / `vlan` observável para tag `cml_iosxe_vlan_l2_capable`.

## Rede dedicada (Agent B)

| Item | Estado |
|------|--------|
| Bridge/EC dedicada | presente (ciclo Day-0 anterior) · **não** alterada |
| Capacidade lógica 2º nó na mesma L2 | sim, **se** IP + licença |
| IP livre documentado | **não** → não inventar |
| NAT / System Bridge / LAN `.2` | **não** usados |

## Guardas (Agent C)

Inalteradas e vigentes:

- `feature_set:iol-xe` / `cml_iosxe_vlan_l2_unsupported` → bloqueio
- sem `cml_iosxe_vlan_l2_capable` → bloqueio (desconhecido)
- IOL markers em discovery → bloqueio mesmo com capable
- `iosxe-ro-lab` permanece unsupported

## O que **não** foi feito

- Novo lab / nó CML
- Day-0 / SSH RO em candidato
- Alias WRITE / sessão F2 / AWX / allowlist live
- Import de imagem Cat9000v
- Mutação de `netops-iosxe-ro`

## Próximos passos (fora deste ciclo · decisão PM · rank)

1. **Ampliar/ativar licença** CML até `max ≥ 2` (ou liberar slot sem destruir F1) — único caminho para 2º nó **sem** tocar `iosxe-ro`.
2. **Cat9000v oficial** — importar image_definition (defs `cat9000v-q200`/`uadp` sem imagem hoje); ainda exige (1).
3. **`ioll2-xe`** — imagem `ioll2-xe-17-18-02` já instalada; provisionar lab isolado + prova RO VLAN; ainda exige (1) + IP documentado.
4. **Só planejamento** — estado atual: `capacity_slot_available=no`; manter stubs; sem F2.

Ver também decisão consolidada: `docs/ops/evidence/cml-iosxe-l2-unlock-decision-20260922.md`.

## Confirmações

| Item | Estado |
|------|--------|
| F2 VLAN | **não** |
| iosxe-ro / IOL-XE | **não tocado** |
| WRITE / sessão F2 / allowlist | **não** |
| Forti / RouterOS / produção | **não** |
| Segredo em Git | **não** |
| Push | **não** |

## Proibido neste arquivo

Senha, token, JWT, PEM, FP completo, dump de lab.
