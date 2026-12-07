# Decisão — desbloqueio candidato L2 CML para F2 VLAN (2026-09-22)

| Campo | Valor |
|-------|--------|
| tip_base | `485d016`+ · ciclo RO candidato `8c90014`→ver evidência 20260923 |
| veredito_ciclo | **SUPERSEDED** por `cml-iosxe-l2-candidate-ro-20260923.md` — `L2_CAPABLE_PROVEN` |
| iosxe-ro | **preservar** (F1 PASS · F2_UNSUPPORTED_ON_IOL) |
| push | **não** |

## Capacidade atual (fato API)

| Item | Fato | Unknown |
|------|------|---------|
| Licença | Personal EVAL · feature `max=1` · `in_use=1` | Se EVAL→Personal plena libera `max`>1 sem reinstall |
| Descrição marketing | texto “20 nodes capacity included” | **Não** prevalece sobre `max` |
| Slot adicional sem tocar iosxe-ro | **não** confirmado (`max`−`in_use` = 0) | — |
| Imagem `ioll2-xe-17-18-02` | **instalada** · nature switch | CLI `show vlan`/`vlan` **não** provada |
| Imagem Cat9000v | **ausente** (só node_definition) | Disponibilidade oficial/licença de imagem |
| Lab `netops-iosxe-ro` | presente · `iosxe-ro`=`iol-xe` | — |
| L2 gestão `bridge85` / EC | presente · `.82`=.2 · nó=.10 | 2º IP gestão **não** alocado |

## Matriz de decisão (ordem recomendada)

| # | Opção | Ação | Quando |
|---|--------|------|--------|
| **1** | Ampliar licença/capacidade CML | Humana (PM/ops) | **Agora** — pré-requisito para 2º nó sem destruir iosxe-ro |
| **2** | Imagem Cat9000v oficial | Humana (import/licença) | Preferível se disponível; **não** bloqueia planejamento de `ioll2-xe` |
| **3** | Usar `ioll2-xe` | Lab **isolado** após 1+IP | Candidato preferido **com imagem** |
| **4** | Só planejamento | Este ciclo | Enquanto 1 ou IP faltem |

**Recomendação explícita:** (1) → alocar IP → provisionar lab isolado `ioll2-xe` → prova RO L2 → tag capable → só então F2 VLAN. **Não** substituir iosxe-ro · **não** forçar F2 no IOL-XE router.

## Pré-requisitos humanos

1. Confirmar/ampliar capacidade CML para **≥1** slot além do `iosxe-ro` (ou política explícita que preserve F1).
2. Alocar formalmente 2º IP em `172.20.85.0/24` (≠ `.2`, ≠ `.10`) — ver runbook de alocação.
3. Autorizar ciclo futuro de provisionamento (fora deste documento).

## Critérios `SAFE_TO_PROVISION` (todos obrigatórios)

- [x] Slot CML livre **sem** alterar/remover `iosxe-ro` / lab `netops-iosxe-ro` (ciclo 2026-09-23)
- [x] IP gestão candidato **documentado** na L2 dedicada (octet .11 · off-git)
- [x] EC `bridge85` / `IOSXE-MGMT` intacto
- [x] Imagem escolhida instalada (`ioll2-xe` **ou** Cat9000v)
- [x] Plano: lab **novo** · 1 nó · 1 link EC · Day-0 mínimo · só RO
- [x] Rollback: apagar **somente** lab novo se L2 falhar (usado em falhas pré-HI)
- [x] Segurança: sem WRITE alias novo · sem F2 · allowlist só na sessão RO com cleanup
- [x] Revisão segurança sem bloqueador/alto aberto

## Critérios `SAFE_TO_TAG_CAPABLE` (após provisionar)

- [x] SSH RO + host identity confirmada no candidato
- [x] Validate/discovery RO sem mutação
- [x] Comandos RO: `show vlan` e/ou `show vlan id <id_lab>` **reconhecidos** (não Unrecognized)
- [x] Evidência sanitizada datada (`cml-iosxe-l2-candidate-ro-20260923.md`)
- [x] Device **sem** tags `feature_set:iol-xe` / `cml_iosxe_vlan_l2_unsupported` conflitantes
- [x] Tag `cml_iosxe_vlan_l2_capable` aplicada **manualmente** (app **não** auto-tagueia)
- [x] IOL-XE router (`iosxe-ro-lab`) permanece unsupported

**Só depois** de `SAFE_TO_TAG_CAPABLE`: sessão F2 / binding WRITE / AWX VLAN no **candidato**.

## Artefatos relacionados

- Inventário: `docs/ops/evidence/cml-iosxe-l2-image-inventory-20260922.md`
- Readiness: `docs/ops/evidence/cml-iosxe-l2-candidate-readiness-20260922.md`
- Plano (não exec.): `docs/ops/evidence/cml-iosxe-l2-provision-plan-20260922.md`
- Alocação IP: `docs/runbooks/cml-iosxe-l2-candidate-mgmt-allocation.md`

## Proibido neste arquivo

Segredo, JWT, PEM, FP completo, dump, IP sensível além dos já documentados em runbooks lab.
