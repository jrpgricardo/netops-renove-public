# Design técnico — leitura futura de nós IOS-XE no CML (F1, sem F2)

**Data**: 2026-09-21 · **Tipo**: design / planejamento (docs-only)  
**Agente**: F · **Branch**: `feature/cml-iosxe-readiness-plan`  
**Incremento**: `specs/0046-lab-cml-iosxe-leitura/` · **Gate**: **SC-CML-R** · **Backlog**: **B-038**  
**Status**: readiness documental — **sem** I/O autenticado · **sem** código write · **F2 fora**

---

## 1. Objetivo

Preparar o caminho técnico para, **quando** aliases RO e D-CML-02 existirem, provar leitura
Inc 2 contra um **nó IOS-XE** hospedado em lab CML (`.85`), reutilizando o worker já em `main`
(`iosxe.py`) sem abrir escrita, VLAN, playbook HW ou AWX hardware.

Este documento **não** autoriza sessão RO, **não** inventa inventário CML e **não** marca
SC-CML-R como `pass`.

---

## 2. Invariantes (não negociáveis)

| # | Invariante | Implicação |
|---|------------|------------|
| I1 | **Controller CML ≠ nó IOS-XE** | Dois cadastros/aliases/evidências; `platform_id` distintos (`cml` vs `ios-xe`); `cml_sub_alvo` ∈ {`controller`,`iosxe_node`,`both`} |
| I2 | **Credencial RO do nó ≠ JWT do controller** | Alias `cml-iosxe-lab-ro` (`ssh_password`/`ssh_key`) **nunca** reutiliza `cml-controller-ro` (JWT) |
| I3 | **SSH pin obrigatório** | `host_identity.confirm` explícito; `ssh_trusted` com fingerprint conhecido; **sem TOFU** / sem `AutoAddPolicy` |
| I4 | **Discovery somente leitura** | Único comando de descoberta: `show version`; zero config write / enable / configure |
| I5 | **Inventário dinâmico sem mutação** | Metadados de labs/nós vêm de GET Product API (controller RO) ou cadastro humano; **nunca** start/stop/edit lab |
| I6 | **Evidência sanitizada** | Stub git sem JWT, senha, PEM, FP completo, IP de bancada, dump bruto |
| I7 | **F2 / WRITE fora** | Sem connector write, sem `lab_iosxe_vlan` / rollback VLAN, sem AWX HW, sem SC-119, sem SC-134* |

---

## 3. Arquitetura alvo (dois planos de autenticação)

```text
                    ┌─────────────────────────────────────┐
                    │  NetOps web (.82) + worker          │
                    │  secret-bridge ADR-0016 (memória)   │
                    └──────────────┬──────────────────────┘
           ┌───────────────────────┴───────────────────────┐
           │                                               │
           ▼                                               ▼
 ┌─────────────────────┐                       ┌─────────────────────┐
 │ platform_id = cml   │                       │ platform_id = ios-xe│
 │ alias: cml-controller-ro                    │ alias: cml-iosxe-lab-ro
 │ método: JWT sessão  │                       │ método: ssh_*       │
 │ worker: cml.py      │                       │ worker: iosxe.py    │
 │ identidade: TLS pin │                       │ identidade: SSH pin │
 │ alvo: Product API   │ ── inventário RO ──▶  │ alvo: nó no lab     │
 │        controller   │   (metadados só)      │        CML          │
 └─────────────────────┘                       └─────────────────────┘
           │                                               │
           ▼                                               ▼
     netops-cml-free (.85)                         nó IOS-XE (lab)
     Linux controller                              ≠ controller
```

**Fluxo recomendado (pós-alias)**:

1. Preflight fail-closed (alias metadata, destino, fingerprint pending/confirmado).  
2. Se escopo inclui controller: validate `cml` → discovery sanitizada (version/ready/labs count).  
3. **Inventário dinâmico (RO)**: a partir de labs/nós visíveis (ou nota humana se API parcial),
   obter identificadores de gestão do nó — **sem** mutar topologia.  
4. Cadastrar device `cisco` / `ios-xe` com destino tenant; vincular `cml-iosxe-lab-ro`.  
5. `host_identity.confirm` SSH do nó (fonte autorizada) → pin.  
6. Validate `iosxe.py` → `show version` → discovery sanitizada.  
7. Evidência `b038-f1-cml-YYYYMMDD.md`; cleanup allowlist se houver; `mutation_observed=não`.

Controller-only permanece válido com `discovery_partial` explícito se nó **fora** do escopo PM.

---

## 4. Reuso seguro de `iosxe.py` (já em `main`)

**Arquivo**: `apps/worker/netops_worker/devices/iosxe.py` (T434)  
**Delegação**: `validate.py` quando `platform_id == "ios-xe"`  
**Transporte**: `ssh_trusted.conectar_ssh` (RejectPolicy + pin SHA-256)

### 4.1 O que reutilizar sem alteração de contrato

| Capacidade | Comportamento atual | Uso F1 CML |
|------------|---------------------|------------|
| Métodos | `ssh_password` / `ssh_key`; `api_token` → `method_incompatible` | Manter — JWT CML **não** cabe aqui |
| Anti-TOFU | Fingerprint divergente → `host_identity_untrusted` | Obrigatório para pass SC-CML-R nó |
| Discovery | `exec_command("show version")` + parse + `sanitizar` | Único caminho RO |
| Partial | Exceção / vazio → `{"partial": True}` | Aceito só com nota na evidência |
| Auth fail / unreachable / timeout | Vereditos estáveis via `conectar_ssh` | Preflight + gate |

### 4.2 Guardas de reuso (checklist implementação futura — não código nesta branch)

1. **Não** passar JWT / `api_token` do controller para `iosxe.validar`.  
2. **Não** chamar `iosxe` com `known_fingerprint=None` em sessão que pretenda `pass` (primeira
   observação pode registrar FP; confirm explícito é passo separado Inc 2).  
3. **Não** ampliar comandos além de `show version` sem ADR/spec (config/write = F2).  
4. **Não** misturar `target_role` / tags do controller (`cml`) no device `ios-xe`.  
5. **Não** reutilizar playbooks `lab_iosxe_vlan.yml` / `rollback_iosxe_vlan.yml` nem o
   simulador HTTP `servidor_iosxe_vlan.py` como substituto do nó CML — esses são ADR-0034/0036
   (simulador VLAN / AWX lab), **fora** de SC-CML-R.  
6. Sanitização: manter `sanitizar` em `raw_redacted`; evidência git sem `raw_redacted` completo
   se contiver serial/hostname sensível sob política local — preferir campos estruturados.  
7. Isolamento org A/B permanece o da fatia Inc 2 (T1327).

### 4.3 Lacunas conscientes (não “bugs” a forçar agora)

| Lacuna | Tratamento F1 |
|--------|----------------|
| Parser não preenche `reported_model` / uptime / interfaces | OK — `partial` ou campos `null`; não inventar |
| Endereço de gestão do nó depende do lab CML | Inventário dinâmico RO (controller) ou cadastro humano; **não** inventar IP no git |
| `iosxe.py` não conhece CML | Correto — orquestração fica na spec/UI/runbook; worker permanece device-agnóstico |
| Alias `cml-iosxe-lab-ro` ausente | Sessão **PENDING_AUTH** (estado factual 2026-09-21) |

---

## 5. Inventário dinâmico (RO) — definição operacional

**Significado neste design**: popular / atualizar o **cadastro NetOps** de destinos `ios-xe`
a partir de metadados obtidos por leitura do controller (Product API GET) ou inventário humano
RO — **não** inventário AWX dinâmico para launch HW.

| Fonte | Quando | Saída permitida | Proibido |
|-------|--------|-----------------|----------|
| `cml.py` + JWT RO | Escopo controller ou `both` | Contagens / IDs de lab sanitizados; hints de nó se API expuser sem segredo | start/stop/edit; dump de topologia no git |
| Operador (auditoria humana) | API parcial / lab Free limitado | Destino + hostname lógico + nota `discovery_partial` | Colar JWT / IP sensível em evidência versionada |
| AWX dynamic inventory | **Fora F1** | — | Launch, credential injection HW, VLAN |

Dependência explícita: inventário dinâmico do **nó** **não** substitui validate SSH do nó.
Controller “verde” ≠ nó “verde”.

---

## 6. Credenciais e identidade (matriz)

| Alias lógico | Alvo | Método | Segredo no cofre | Worker |
|--------------|------|--------|------------------|--------|
| `cml-controller-ro` | Controller `.85` | JWT sessão (authenticate → Bearer) | Sim — **nunca** no git | `cml.py` |
| `cml-iosxe-lab-ro` | Nó IOS-XE | `ssh_password` ou `ssh_key` | Sim — distinto do JWT | `iosxe.py` |
| `cml-*-write` / F2 | — | — | **Não criar** em F1 | — |

TLS pin (controller) e SSH pin (nó) são **canais distintos**; confirmação Inc 2 em cada device.

---

## 7. Evidência sanitizada (campos mínimos)

Seguir `specs/f1-lab-readiness-common/evidence-model-sanitized.md` e stub
`docs/ops/evidence/sc-cml-r-leitura-PENDING.md`.

Obrigatório na evidência pós-sessão:

- `gate_id=SC-CML-R`, `cml_sub_alvo`, aliases **lógicos** (sem valores)  
- `validate_success` / `discovery_partial` com nota  
- `mutation_observed=não`  
- `cleanup_confirmed` se allowlist temporária  
- tip/commit sanitizado; **zero** JWT/senha/PEM/FP completo/IP bancada

---

## 8. Explicitamente fora (F2 e adjacências)

- Connector / worker de **escrita** IOS-XE ou CML  
- Playbooks HW / VLAN reais / `lab_iosxe_vlan` como caminho SC-CML-R  
- AWX execute / SC-119 / catálogo AWX CML novo (ADR-0034/0036 não abrem F1)  
- Start-stop nós, upload imagem, alteração de topologia  
- Produção, Internet, CIDR amplo, overlap SC-134 WRITE  
- Marcar stub PENDING como `pass` sem sessão autenticada

---

## 9. Dependências e sequência factual

| Dependência | Estado (2026-09-21) |
|-------------|---------------------|
| Spec/plan/tasks 0046 W0 | Formal |
| Worker `iosxe.py` + `cml.py` | Em tip / `main` |
| Alias `cml-iosxe-lab-ro` / `cml-controller-ro` | **Ausente** → PENDING_AUTH |
| D-CML-02 auth leitura | Pendente |
| B-037-E3 | PENDING_OFFLINE (não bloqueia docs F1) |
| F2 | Fora — IDs de gate novos no futuro |

**Sequência I/O**: SC-CML-R antes de SC-FTG-R; nunca paralelo autenticado; código 0046∥0047 OK.

---

## 10. Riscos

| ID | Risco | Severidade | Mitigação |
|----|-------|------------|-----------|
| R1 | Usar JWT controller como auth do nó | Alto | I2 + `method_incompatible` para `api_token` em iosxe |
| R2 | Tratar controller validate como prova do nó | Alto | I1 + `cml_sub_alvo` + runbook |
| R3 | TOFU / FP ausente em “pass” | Alto | I3 + aborto untrusted |
| R4 | Reusar playbook VLAN simulador como F1 CML | Médio | §4.2 item 5 + fora §8 |
| R5 | Inventar labs/nós/IPs sem auth | Alto | I5 + evidência PENDING_AUTH |
| R6 | Vazar serial/hostname/JWT em git | Alto | I6 + gitleaks + modelo sanitizado |
| R7 | Abrir F2 “só um playbook” sob pressão | Alto | I7 + backlog B-038 F2 fora |
| R8 | Overlap I/O Forti ou SC-134 WRITE | Médio | Serialização D-B038-SEQ |

---

## 11. Lacunas reais vs spec 0046 (append)

Cobertura já existente: US-C1…C4, fases 0–4, T1310–T1329, runbook SC-CML-R.

**Lacunas fechadas por este design (docs)**:

- Reuso seguro explícito de `iosxe.py` (este arquivo).  
- Inventário dinâmico RO definido **sem** AWX HW.  
- Separação contractual playbooks VLAN simulador ≠ nó CML.  
- Tasks append: T1309 (design), T1314 (mapeamento inventário→cadastro, pós-alias).

Nenhuma task de implementação write / AWX / VLAN foi criada.

---

## 12. Referências

- `specs/0046-lab-cml-iosxe-leitura/{spec,plan,tasks,PRODUCT-BRIEF}.md`  
- `specs/f1-lab-readiness-common/gates-sc-cml-r-sc-ftg-r.md`  
- `docs/runbooks/sc-cml-r-leitura.md` · `sc-cml-r-iosxe-node-checklist.md` · `f1-readiness-checklist-cml-forti.md`  
- `docs/ops/evidence/cml-read-discovery-limitations-20260920.md`  
- `apps/worker/netops_worker/devices/{iosxe,cml,ssh_trusted,sanitize}.py`  
- ADRs 0016, 0019, 0020, 0021, 0034, 0036 · Backlog **B-038**
