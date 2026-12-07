# SC-FTG-W · investigação drift TLS Forti lab — 2026-09-25

**Escopo:** host/infra · somente leitura · **sem** re-pin · **sem** WRITE · **sem** mutação  
**Bloqueio observado:** `PRECHECK_HOST_IDENTITY_DRIFT`

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T07:12Z |
| alvo_admin | VM186 `netops-fortigate-lab` · tags `fortigate;fortios;lab;netops` |
| serial/hostname | `FGVMEVKYAEN3V70D` (inalterado vs F1) |
| admin-server-cert | `Fortinet_GUI_Server` |
| classificação | **EXPECTED_CERTIFICATE_ROTATION** |

## Digests sanitizados (prefix8…suffix4)

| Fonte | Digest abreviado | Notas |
|-------|------------------|-------|
| Pin histórico DB (`known_host_fingerprint`) | `d93cb903…6235` | confirmado 2026-09-21T16:35Z · `validation_state=validated` |
| Pré-voo SC-FTG-W (evidência) | `340cd5e8…` | reportado como observado no pré-voo |
| Observado agora (SHA-256 do cert leaf HTTPS :443) | `340cd5e8…938e` | **igual** ao pré-voo |
| SPKI SHA-256 (referência) | `6cd95e4a…e648` | ≠ pin histórico (pin = cert SHA-256, não SPKI) |

**Match pin↔atual:** não  
**Match pré-voo↔atual:** sim  

## Identidade do alvo

| Check | Resultado |
|-------|-----------|
| VM Proxmox 186 nome/tags lab | **OK** |
| Serial/hostname Forti | **OK** · `FGVMEVKYAEN3V70D` |
| Disco ZFS | `vm-186-disk-2` (criação 2026-09-18) · **sem** evidência de troca de disco pós-pin |
| Troca de appliance / serial novo | **não observada** |

## Linha temporal factual

| Quando (host America/Cuiaba −04) | Evento |
|----------------------------------|--------|
| 2026-09-21 ~12:35−04 (16:35Z) | Pin TLS F1 confirmado (`d93cb903…`) |
| 2026-09-22 / 09-23 | `qmshutdown` / `qmstart` 186 (reboots lab) |
| 2026-09-23 00:49−04 | `qmshutdown` 186 |
| 2026-09-24 18:02−04 (**22:02Z**) | `qmstart` 186 (após ~41h off) · `Last reboot reason: shutdown` |
| 2026-09-24 **22:03:21Z** | `notBefore` do certificado HTTPS atual (~+1 min após start) |
| 2026-09-25 | Pré-voo SC-FTG-W: drift `d93cb903…` ≠ `340cd5e8…` |

## Causa

Rotação do certificado leaf HTTPS (`Fortinet_GUI_Server`) **na mesma** appliance lab, temporalmente alinhada ao arranque Proxmox de 2026-09-24 18:02−04.  
Não há evidência de troca de alvo (serial/hostname/VM/disco).  
Log Forti explícito “certificate regenerated” **não** foi recuperado neste ciclo (`diagnose vpn certificate…` indisponível no build); a correlação temporal + identidade constante sustentam rotação no mesmo alvo.

## Recomendação (humana — agente **não** re-pina)

1. Manter SC-FTG-W **bloqueada** até decisão.  
2. Se o operador aceitar o leaf atual como legítimo: re-pin **manual** via fluxo anti-TOFU (`device.host_identity.confirm`) com digest `340cd5e8…` — **fora** deste ciclo.  
3. Se houver dúvida operacional: manter bloqueio e auditar GUI Forti (cert `Fortinet_GUI_Server`) antes de aprovar.

## Confirmações

- [x] Sem re-pin automático  
- [x] Sem token WRITE / sem Address Object / sem policy/NAT/rota/interface/VDOM/user/cert mutação  
- [x] Sem F2 / allowlist / AWX / binding WRITE  
- [x] Sem fingerprint completo / PEM / token / senha em evidência  
- [x] Sem push  

**Classificação final:** `EXPECTED_CERTIFICATE_ROTATION`  
**Alvo continua Forti lab:** **sim**  
**Aprovar re-pin agora (agente):** **não** — só preparar decisão humana  
