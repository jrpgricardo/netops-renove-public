# F2 CML IOS-XE — decisão de compatibilidade (2026-09-22)

| Campo | Valor |
|-------|--------|
| tip_final | `1f98df0` |
| veredito | **F2_UNSUPPORTED_ON_IOL** |
| nó | `iosxe-ro` / `iosxe-ro-lab` · IOL-XE |
| playbook | `lab_cml_iosxe_vlan.yml` / rollback · hashes `7780ef87…` / `3125c9c4…` **inalterados** |

## Decisão

Preservar o contrato F2 VLAN (`lab_cml_iosxe_vlan`, faixa 3100–3110, SoD strict) para um **nó IOS-XE/CML com feature set L2 VLAN homologado** (CLI `show vlan` / `vlan` comprovada em RO).

O IOL-XE atual **não** é alvo válido desse playbook.

Não há `F2_ALTERNATIVE_PROPOSED` neste ciclo: nenhuma operação lab alternativa limitada/reversível foi comprovada por RO sem inventar equivalência (subinterface/bridge-domain/trunk **não** observados como substituto seguro de VLAN L2).

## Impacto no playbook

| Artefato | Ação |
|----------|------|
| YAML ida/rollback | **sem alteração** (comandos corretos para IOS-XE switching; inválidos neste IOL) |
| Pré-check app | **guarda fail-closed** `feature_set_nao_suporta_operacao` |
| Catálogo hashes | inalterado |

## Guardas adicionadas

Módulo `apps/web/lib/automacao/cml-iosxe-feature-set.ts` + gate em `precheck.ts` para slug HW CML:

| Entrada | Resultado |
|---------|-----------|
| tag `feature_set:iol-xe` ou `cml_iosxe_vlan_l2_unsupported` | **bloqueado** |
| marcador IOL em model/OS discovery | **bloqueado** |
| sem tag `cml_iosxe_vlan_l2_capable` | **bloqueado** (desconhecido) |
| tag capable + sem IOL | **permitido** (nó homologado futuro) |

Não afeta RouterOS, Forti nem simulador HTTP.

## Confirmações de ciclo

| Item | Estado |
|------|--------|
| Escrita SSH/AWX/CML | **zero** |
| Alias WRITE | **não usado** |
| Sessão F2 | **não criada** |
| Allowlist live W | **não aplicada** |
| Tags fw temp | **0** |
| Device primary | `cml-iosxe-lab-ro` |
| Push | **não** |

## Próximo passo produto (fora deste ciclo)

Homologar F2 VLAN em nó CML com imagem IOS-XE **switching** (ou provar CLI VLAN em RO) → aplicar tag `cml_iosxe_vlan_l2_capable` → retomar SC-CML-IOSXE-W.
