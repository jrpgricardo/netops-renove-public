# F2 CML IOS-XE — feature set IOL-XE (2026-09-22)

| Campo | Valor |
|-------|--------|
| tip_base | `b0716ed`+ |
| agente | A (discovery RO) + consolidação integrador |
| alvo | `iosxe-ro` / device `iosxe-ro-lab` |
| tipo_no | **IOL-XE** (lab CML) · plataforma cadastro `ios-xe` |
| credential | `cml-iosxe-lab-ro` **somente** |
| escrita | **zero** |
| allowlist_live_W | **não** |
| sessão_F2 | **não criada** neste ciclo |
| tags_finais_fw | **0** |
| metadata_device | `feature_set:iol-xe` · `cml_iosxe_vlan_l2_unsupported` · primary `cml-iosxe-lab-ro` · F2 ativas **0** |

## Matriz factual (comandos RO)

| Comando / observação | Suportado? | Evidência sanitizada | Implicação F2 VLAN |
|----------------------|------------|----------------------|--------------------|
| SSH RO + HI pin | sim | HI confirmada F1 + pré-check 3101 | identidade OK |
| `show ip interface brief` | sim | Eth0/0–0/3 · **sem** `Vlan*` | sem SVI VLAN |
| `show vlan` / `show vlan id …` | **não** | `Unrecognized` / `Invalid input` (priv 1) | playbook ida/pós **incompatível** |
| `vlan <id>` (config) | **não testado em write** | CLI VLAN L2 ausente no feature set RO | não homologável neste nó |
| `enable` (WRITE) | n/a neste ciclo | RO: `% No password set` · permanece priv 1 | — |
| Discovery DB `os_version` | parcial | `Cisco IOS Software [IOSXE]` · `reported_model` **null** | sem marcador IOL no texto OS; classificação por **prova CLI** + tags ops |
| Bridge-domain / L2 switchport | **não observado** | só Ethernet L3 no brief | sem base para variante VLAN L2 |

Fonte operacional consolidada: `f2-cml-iosxe-precheck-20260922.md` (PRECHECK_PASS ausência 3101) + tags metadata aplicadas neste ciclo.

## Tags metadata (cadastro · sem SSH write)

Após prova CLI, device `iosxe-ro-lab` passou a carregar:

- `feature_set:iol-xe`
- `cml_iosxe_vlan_l2_unsupported`

(além das tags F1 existentes)

## Veredito preliminar Agente A

**F2_UNSUPPORTED_ON_IOL** — IOL-XE lab **sem** CLI VLAN L2 exigida pelo playbook HW catalogado.

## Proibido neste arquivo

Senha, token, PEM, FP completo, IP de gestão completo, dump de `show running-config`.
