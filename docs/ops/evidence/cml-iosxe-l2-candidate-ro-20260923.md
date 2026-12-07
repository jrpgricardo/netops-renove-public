# SC-CML-L2-CANDIDATE-RO — evidência sanitizada (2026-09-23)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-23 |
| tip_base | `8c90014` |
| ciclo | `SC-CML-L2-CANDIDATE-RO` |
| veredito | **L2_CAPABLE_PROVEN** · **SAFE_TO_TAG_CAPABLE** aplicado |
| lab_candidato | `netops-iosxe-l2-cand` · nó `iosxe-l2-cand` · `ioll2-xe` / `ioll2-xe-17-18-02` |
| device_netops | `iosxe-l2-cand-lab` |
| credential_alias_ro | `cml-iosxe-lab-ro` (metadata · sem valor) |
| iosxe-ro | **intocado** · lab `netops-iosxe-ro` STARTED · `iosxe-ro` BOOTED |
| F2 / AWX / WRITE / VLAN mutate | **não** |
| push | **não** |

## Declaração de VMs

```text
Autorizadas: .82 (lab-a) · .85 (netops-cml-free lab)
Proibidas: produção · Internet · cliente · System Bridge mgmt · Forti/RouterOS mutate
```

## Agente A — provisionamento CML isolado

| Item | Resultado |
|------|-----------|
| Lab novo isolado | **sim** · título `netops-iosxe-l2-cand` |
| Nós | 1× `ioll2-xe` + 1× External Connector `IOSXE-MGMT`/`bridge85` |
| Link | Ethernet0/0 ↔ EC only |
| Day-0 | `no switchport` + IPv4 gestão reservada (octet **.11**) + máscara /24 · sem gateway |
| SSH | bootstrap lab via telnet temporário → `crypto key generate` → `transport input ssh` (Day-0; ≠ F2) |
| Rollback | tentativas falhas anteriores wipe+delete do lab candidato; lab final **mantido** após HI |
| Licença API | Personal EVAL · `max=1`/`in_use=1` reportado; start do candidato **aceitou** (fato operacional) |

## Agente B — NetOps RO

| Passo | Resultado |
|-------|-----------|
| Alias RO metadata | `cml-iosxe-lab-ro` · `ssh_password` · `ativa` |
| Destino autorizado | host exact candidato (≠ controller · ≠ `.10`) |
| Allowlist temp | `/32` TCP 22 · tags `netops-cml-iosxe-r:*` · `DEVICE_INSTALLATION_ALLOWLIST` host exact |
| HI | observação SSH **sem auth** (ssh-keyscan SHA-256 hex) → pending → `confirm-host-identity` **200** |
| Validate #2 | `verdict=success` · `validationState=validated` · `observedFingerprintKind=ssh` |
| Discovery | vendor `cisco` · osVersion `Cisco IOS Software [IOSXE]` · serial presente · `partial=false` · model/hostname null (limitação coletor) |
| Cleanup allowlist | **sim** · tags `netops-cml-iosxe-r:*=0` · env allowlist vazia · recreate web/worker |

## Agente C — prova CLI L2 (somente RO)

| Comando | Resultado sanitizado |
|---------|----------------------|
| `show version` | IOS-XE 17.18.2 · imagem **L2-ADVENTERPRISEK9** |
| `show vlan` | **reconhecido** · VLAN 1 default ativa · ports Et0/1–0/3 |
| `show vlan id 1` | **reconhecido** · tabela VLAN factual |
| `show interfaces status` | suportado · Et0/0=routed (mgmt) · demais VLAN 1 |

**Decisão:** `L2_CAPABLE_PROVEN`  
**Não executado:** `configure terminal`, `vlan`, `switchport`, `write memory` (exceto Day-0 A), AWX, F2, WRITE.

## Agente D — segurança

| Classe | Achados |
|--------|---------|
| Bloqueador | **0** |
| Alto | **0** |
| Médio | OpenBao **dev** reiniciado nesta VM exigiu re-seed RO + bootstrap transit (lab only; sem segredo em Git) |
| Baixo | API licença `max=1` divergiu do fato operacional (2 nós BOOTED); documentado |

Confirmações: sem WRITE binding · sem sessão F2 · sem Forti/RouterOS · sem CIDR amplo · sem segredo/FP completo/IP sensível versionado · `iosxe-ro` preservado.

## Tags capability

| Device | Tags relevantes |
|--------|-----------------|
| `iosxe-l2-cand-lab` | `cml_iosxe_vlan_l2_capable` (+ lab/cml/ioll2-xe/l2-candidate) · **sem** unsupported/iol-xe |
| `iosxe-ro-lab` | permanece `cml_iosxe_vlan_l2_unsupported` + `feature_set:iol-xe` |

Tag capable aplicada **manualmente** após critérios `SAFE_TO_TAG_CAPABLE`. **F2 não iniciada.**

## Critérios SAFE_TO_TAG_CAPABLE

- [x] SSH RO funcional
- [x] Host identity confirmada (anti-TOFU)
- [x] Validate + discovery RO
- [x] `show vlan` / `show vlan id` reconhecidos
- [x] Sem tags IOL/unsupported conflitantes no candidato
- [x] Revisão segurança sem bloqueador/alto
- [x] Cleanup allowlist confirmado

## F2

**Não iniciar neste ciclo.** Próximo: preparação F2 VLAN no candidato `iosxe-l2-cand-lab` (T1377), com sessão WRITE separada e guards.

## Proibido neste arquivo

Senha, JWT, PEM, FP SSH completo, dump, backup, `.env`, IP de bancada além do já documentado em runbooks lab (octet .11).
