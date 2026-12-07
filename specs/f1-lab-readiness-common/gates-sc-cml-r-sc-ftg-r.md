# Gates F1 — SC-CML-R e SC-FTG-R

**Status**: definição para planejamento (**D-F-07** ratificação PM pendente)  
**Escopo**: leitura RO em lab declarado — **zero** mutação, **zero** `automation.plan.execute`, **zero** meta 3+1

---

## 1. Matriz de distinção (não confundir)

| Gate | Domínio | O que prova | Autoriza | **Não** é |
|------|---------|-------------|----------|-----------|
| **SC-134-R** | RouterOS lab (RB5009) | Validate + discovery RO HTTPS/REST | Leitura hardware RouterOS; pré-escrita | SC-134, SC-119, SC-CML-R, SC-FTG-R |
| **SC-134** | RouterOS lab | Escrita governada VLAN (3+1 + rollback) | Launch AWX WRITE após auth **distinta** de SC-134-R | Leitura CML/Forti; SC-119 genérico |
| **SC-119** | Automação governada (0044) | Execute/callback AWX em plano **aprovado** | `POST …/executar` + evidência W3 | Validate Inc 2 isolado; F1 CML/Forti RO |
| **SC-CML-R** | CML `.85` | RO: controller (inventário JWT) e/ou nó **IOS-XE** (SSH validate/discovery) | Cadastro + validate + discovery sanitizada | SC-134*, SC-119, escrita topologia CML, F2 |
| **SC-FTG-R** | FortiGate-VM `.86` | RO: `api_token` + TLS pin + monitor/status | Validate + discovery FortiOS via `.82`/`.81` | SC-134*, SC-119, policy write, SSH `ubuntu@` |

\* SC-134 / SC-134-R aplicam-se ao par `routeros`/`vlan` e inventário RB5009 — **não** reutilizar IDs nem evidência para CML/Forti.

---

## 2. SC-CML-R — critérios de gate

**Alvos nomeáveis na mesma sessão** (escopo PM deve dizer quais):

| Sub-alvo | Papel | Método oficial F1 | Worker / superfície |
|----------|-------|-------------------|---------------------|
| Controller CML | Orquestra labs — **≠** device VLAN | JWT via Product API (`authenticate` → Bearer) | Inventário humano ou integração futura sob 0046 — **não** conflitar com nó IOS-XE |
| Nó IOS-XE no lab | Device NetOps Inc 2 | `ssh_password` / `ssh_key` | `apps/worker/netops_worker/devices/iosxe.py` — `show version` RO |

**Entrada (preflight)**: checklist [`f1-readiness-checklist-cml-forti.md`](../../docs/runbooks/f1-readiness-checklist-cml-forti.md) completo; `operational_state` ≥ `readiness` onde aplicável.

**Saída (pass)** — todos obrigatórios para o sub-alvo no escopo:

1. Device(s) cadastrados com vendor/platform corretos (`cisco` / `ios-xe` para nó; tags de leitura).
2. Credencial **RO** distinta (alias lógico; sem WRITE).
3. `host_identity.confirm` explícito — **sem TOFU**.
4. Validate → `validate_success` (ver [`operational-states.md`](./operational-states.md)).
5. Discovery sanitizada (`discovery_partial` aceito só com nota; pass exige critério PM no plano 0046).
6. Nenhuma mutação CML (labs/nós/interfaces).
7. Evidência stub em git; segredos e FP completo **fora** do repo.
8. Allowlist: se existir, status **PROPOSED** até decisão PM; trap documentado se algum dia `apply` for autorizado.

**Abortos**: produção/cliente; fingerprint divergente; overlap SC-134 WRITE ativo; segredo no git; CIDR amplo.

---

## 3. SC-FTG-R — critérios de gate

**Alvo único**: appliance FortiOS em `netops-fortigate-lab` (`.86`) — **sem** OpenBao/Compose/Git na caixa.

| Item | F1 |
|------|-----|
| Método preferido | `api_token` (secret-bridge) |
| Transporte validate | `GET …/api/v2/monitor/system/status` |
| Identidade | TLS SHA-256 DER pinado |
| Discovery | Campos sanitizados (`hostname`, `model`, `version`, …) — worker `fortios.py` |

**Stack NetOps**: validate/cofre em `.82` e/ou `.81` (**D-F-04** — decisão de host ainda aberta).

**Saída (pass)**: espelho SC-CML-R §2, substituindo mutação CML por “sem alteração de config/policy/interface Forti”.

**Abortos**: idem §2 + tentativa SSH `ubuntu@` à `.86`; token WRITE no alias RO.

---

## 4. F2 (fora destes gates)

Escrita limitada CML/Forti usará **IDs novos** (ex. incrementos `0048+`) — **nunca** SC-CML-R / SC-FTG-R para 3+1 ou execute AWX.

---

## 5. Evidência por gate

| Gate | Stub PENDING | Template |
|------|--------------|----------|
| SC-CML-R | `docs/ops/evidence/sc-cml-r-leitura-PENDING.md` | `b038-f1-leitura-lab-TEMPLATE.md` |
| SC-FTG-R | `docs/ops/evidence/sc-ftg-r-leitura-PENDING.md` | idem |

Detalhe de campos: [`evidence-model-sanitized.md`](./evidence-model-sanitized.md).
