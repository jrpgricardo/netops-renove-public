# Checklist operacional — sessão RO do nó IOS-XE (**SC-CML-IOSXE-R**)

**Incremento**: `0046-lab-cml-iosxe-leitura` · **Gate**: **SC-CML-IOSXE-R** (sub-alvo `iosxe_node`; guarda-chuva SC-CML-R)  
**Backlog**: **B-038** · **Tasks**: T1310–T1311 · T1313–T1314 · **T1320–T1325**  
**Design**: `docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md`  
**Runbook guarda-chuva**: `docs/runbooks/sc-cml-r-leitura.md`  
**Day-0 rede gestão (pré-requisito destino)**: `docs/runbooks/cml-iosxe-day0-management-network.md`  
**Allowlist temp**: `docs/runbooks/sc-cml-iosxe-r-allowlist-temp.md`  
**Template evidência**: `docs/ops/evidence/b038-f1-leitura-lab-TEMPLATE.md`

> **Este arquivo é preparação.** Não autoriza criar alias, conectar ao nó, apply de
> allowlist, nem iniciar F2. Não inventar inventário CML / IP de bancada.  
> **Controller CML ≠ nó IOS-XE.** Evidência de controller (`b038-f1-cml-20260921.md`,
> `cml_sub_alvo=controller`) **não** prova o nó.

---

## Estado factual (pós tentativa SC-CML-IOSXE-R · 2026-09-22)

| Item | Estado |
|------|--------|
| Alias `cml-controller-ro` | Existe (sessão controller documentada) |
| Alias `cml-iosxe-lab-ro` | **Presente** (`ssh_password`, `ativa`) — metadata OK |
| Nó no lab CML | `iosxe-ro` (`iol-xe`) **BOOTED** |
| Destino SSH / L3 | **PENDING_INFRA_ACCESS** — CIDR proposto `172.20.85.0/24` sem conflito em `.82`; bridge/VLAN lab + NIC `.82` + conector dedicado indisponíveis (`cml-iosxe-mgmt-network-agente-a-20260922.md`); Day-0 anterior `PENDING_NETWORK_PLAN` |
| SC-CML-IOSXE-R | **não PASS** — sem apply topologia/Day-0 neste ciclo (Cenário 2) |
| Worker `iosxe.py` | Em tip — RO `show version` + anti-TOFU SSH |
| Device `ios-xe` no PG (`.82`) | **0** — sem cadastro com endereço de gestão (fail-closed) |
| Allowlist temp | Script/runbook prontos · dry-run/selftest OK · **0** tags aplicadas |
| Regressão fail-closed (Agent D) | **2026-09-22** — `tests/test_iosxe.py` 15/15 · `f1-readiness` unit 16 + contract UX 5 (sem I/O nó) |
| T1320 / pin SSH nó | Bloqueado até existir management address |
| F2 / WRITE / VLAN HW | **Fora** |

**Não marcar SC-CML-IOSXE-R `pass` até validate+discovery RO com destino real e evidência sanitizada.**

---

## A. Pré-condições (bloquear I/O se qualquer falhar)

- [ ] Spec 0046 + design T1309 lidos; escopo PM = `iosxe_node` ou `both`
- [ ] D-CML-02 (auth leitura) datada / Autonomia de Lab explícita para `.85` nó
- [ ] Sem overlap: SC-FTG-R autenticado, SC-134 WRITE RouterOS, F2
- [ ] Serialização: se Forti no plano do dia, **só depois** do cleanup desta sessão
- [ ] VMs autorizadas declaradas: NetOps (`.82` e/ou `.81`) + lab `netops-cml-free` (`.85`)
- [ ] VMs proibidas nomeadas (produção / não declaradas / I/O Forti na mesma sessão)
- [ ] Operador com `device.validate` + `device.host_identity.confirm` (+ create se cadastro)
- [ ] Preflight dry-run: `bash scripts/f1/f1-ro-preflight.sh --gate SC-CML-R verify`  
      → falha esperada enquanto alias/destino/FP metadata ausentes (`PENDING_AUTH` / `MISSING_*`)

---

## B. Alias `cml-iosxe-lab-ro` (criar **fora** deste checklist — UI/cofre)

| Campo | Regra |
|-------|--------|
| Nome lógico | `cml-iosxe-lab-ro` |
| Alvo | Nó IOS-XE no lab CML — **≠** controller `.85` |
| Método | `ssh_password` **ou** `ssh_key` (catálogo) |
| Proibido | Reusar JWT / `cml-controller-ro` / `api_token` / alias WRITE / colar valor em chat/git |

Checklist:

- [x] Metadata PG (`.82`, 2026-09-22): alias `cml-iosxe-lab-ro` · `ssh_password` · `ativa` · referência cofre presente (`vault_version=3`) — **sem** `kv get` / valor
- [ ] Confirmação operador: entrada OpenBao provisionada na UI (valor **só** no cofre; PG sozinha não prova secret materializado)
- [ ] **Não** misturar com `cml-controller-ro` no mesmo device `ios-xe`
- [ ] Evidência: só nome lógico + método — zero senha/PEM/JWT

Alias lógico **presente** em PG; sessão RO do nó continua **bloqueada** sem destino L3 + pin SSH (§§ C–D).

---

## C. Destino exato (cadastro — sem inventar IP no git)

- [ ] Inventário dinâmico RO (T1314): metadados via controller GET **já autenticado** e/ou auditoria humana RO — **sem** start/stop/edit lab
- [ ] Device NetOps: vendor/platform `cisco` / `ios-xe` (não `cml`)
- [ ] Tags: `lab_f1`, `sc_cml_r`, `cml_sub_alvo:iosxe_node` (ou `both` se escopo PM)
- [ ] Destino tenant = endereço de gestão do **nó** (exato) — nunca o controller como proxy do validate SSH
- [ ] Vincular credencial `cml-iosxe-lab-ro` ao device
- [ ] Evidência: hostname lógico / UUID device — **sem** IP de bancada versionado se política local exigir

**Abortar se**: destino incerto; misturar `platform_id=cml` com SSH do nó; inventar lab/nó.

---

## D. Fingerprint SSH confirmado — **sem TOFU** (T1320)

### Lacuna factual (`iosxe.py`)

Sem `known_fingerprint`, o worker devolve `host_identity_pending` **com**
`observed_fingerprint=None` e **não autentica**. Diferente do fluxo TLS do controller
(observa FP no validate #1 → confirm → validate #2), o nó **exige pin prévio** obtido
fora do primeiro validate autenticado.

**Isto não é bypass de TOFU.** É pré-requisito de anti-TOFU.

### Fontes autorizadas do pin (escolher uma; documentar)

1. **Procedimento offline / console CML** — operador obtém fingerprint SSH SHA-256 do nó
   por canal autorizado (console do lab / runbook local da equipe), **sem** AutoAddPolicy.  
2. **Observação SSH somente handshake** — leitura da chave de host **sem autenticação**
   (alinhada a `fingerprint_ssh` / `obter_chave_remota` em `ssh_trusted.py`); **não**
   gravar FP completo no git; confirmar via UI.

Checklist T1320:

- [ ] Pin SSH SHA-256 obtido por fonte autorizada (§ acima) — **antes** de validate com auth
- [ ] `device.host_identity.confirm` explícito no device `ios-xe` (hash truncado / política local)
- [ ] Evidência: `fingerprint_kind=ssh` · `fingerprint_confirm=sim` — **sem** FP completo
- [ ] **Nunca** TOFU / “confiar na primeira conexão” / `AutoAddPolicy`
- [ ] FP divergente na sessão → `host_identity_untrusted` → **abortar** (não contornar)

---

## E. Allowlist mínima temporária

Default: `PROPOSED` — runbook `docs/runbooks/sc-cml-iosxe-r-allowlist-temp.md` ·
script `deploy/host-firewall/sc-cml-iosxe-r-allowlist.sh` (tags `netops-cml-iosxe-r:*`).

- [x] Proposta documentada: host **exato** `/32` + TCP **22** only; prefixo distinto de `netops-sc134*`
- [x] Dry-run / selftest (2026-09-22): `iptables_touched=false` · tags sessão = 0
- [ ] Apply **somente** após `SAFE_TO_IMPLEMENT` + reachability + decisão nomeada + trap
- [ ] Se instalação Compose: `DEVICE_INSTALLATION_ALLOWLIST` host exact do nó (não controller)
- [ ] Sem apply enquanto `PENDING_INFRA_ACCESS`

---

## F. Validate e discovery — somente leitura (T1321–T1322)

Ordem obrigatória após §§ B–D (e E se apply autorizado):

1. [ ] Preflight `verify` / `dry-run` → veredicto registado (`READY` esperado pós-alias+destino+FP metadata)
2. [ ] Validate `platform_id=ios-xe` → worker `iosxe.py` com pin já confirmado
3. [ ] Esperado: `success` / `validate_success` (auth fail / unreachable / untrusted = abortar e registrar)
4. [ ] Discovery: **único** comando `show version` — zero `enable` / `configure` / write
5. [ ] Aceitar `discovery_partial` **só** com nota na evidência (parser incompleto ≠ inventar campos)
6. [ ] `mutation_observed=não`
7. [ ] **Não** chamar playbooks `lab_iosxe_vlan` / rollback / AWX HW / simulador VLAN como substituto

Proibido na sessão: JWT do controller no device nó; `api_token` em `iosxe`; ampliar comandos; F2.

---

## G. Evidência e cleanup (T1324–T1325)

- [ ] Copiar template → `docs/ops/evidence/b038-f1-cml-YYYYMMDD.md` (ou sufixo `-iosxe` se preferir separar do controller)
- [ ] Campos mínimos: `gate_id=SC-CML-R`, `cml_sub_alvo=iosxe_node` (ou `both`), alias lógico,  
      `fingerprint_confirm`, `validate_success` / nota partial, `mutation_observed=não`
- [ ] Remover allowlist / `DEVICE_INSTALLATION_ALLOWLIST` temporária → `cleanup_confirmed`
- [ ] Confirmar ausência de regras F1 residuais no host NetOps da sessão
- [ ] `gitleaks` na fatia de evidência antes de commit (integrador)
- [ ] **Não** alterar stubs históricos para `pass` do nó sem esta evidência

---

## H. Abortar imediatamente se…

- Alias ausente ou método incompatível (JWT no nó)
- Destino ambíguo / controller usado como se fosse o nó
- Pedido de TOFU ou skip de `host_identity.confirm`
- Fingerprint divergente
- Mutação CML (start/stop/edit), WRITE, SC-119, F2, VLAN real
- Segredo / FP completo / IP sensível a caminho de git
- Sobreposição com SC-FTG-R autenticado ou SC-134 WRITE

---

## I. Cobertura automatizada fail-closed (Agente C — 2026-09-21 · Agente D — 2026-09-22)

Não substitui a sessão RO real (T1320–T1325). Garante regressão local em `.82`
**sem** I/O ao nó:

**Agent D (2026-09-22, `lab-a` `.82`)**

| Comando | Resultado |
|---------|-----------|
| `apps/worker/.venv/bin/pytest tests/test_iosxe.py -q --no-cov` | **15 passed** |
| `pnpm --filter web exec vitest run tests/unit/f1-readiness.spec.ts tests/contract/f1-readiness-ux.spec.ts` | **21 passed** (2 files) |
| `bash scripts/f1/f1-ro-preflight.sh --gate SC-CML-R verify` | **sem sessão** (`prepare` não executado nesta prep) |

| Caso | Onde |
|------|------|
| Alias `cml-iosxe-lab-ro` ausente → `PENDING_AUTH` / `awaiting_ro_credential` | `scripts/f1` fixtures + `f1-readiness.spec.ts` (contexto `temCredencialRo: false`) |
| Sem pin SSH → `host_identity_pending` (não autentica) | `apps/worker/tests/test_iosxe.py` |
| FP divergente → `host_identity_untrusted` | idem |
| `api_token` / JWT lookalike do controller → `method_incompatible` | idem + contract UX |
| Auth RO recusada → `auth_failure` | idem |
| Discovery parcial (exceção / stdout vazio) | idem |
| Mutação recusada (`configure`/`enable`/write) | fonte `iosxe.py` + `RO_DISCOVERY_COMMAND` |
| Controller ≠ nó (`target_role=iosxe_node`, sem import CML) | `test_iosxe.py` + `labKindDePlataforma` |

**Ainda bloqueado para PASS**: plano rede Day-0 (`PENDING_NETWORK_PLAN`) · cadastro device + destino · T1320 pin real · validate/discovery live (T1321–T1322). Alias PG OK ≠ sessão RO do nó.

---

## Referências

- `specs/0046-lab-cml-iosxe-leitura/{spec,plan,tasks}.md`
- `specs/0046-lab-cml-iosxe-leitura/checklists/sc-cml-r-leitura.md`
- `docs/runbooks/f1-readiness-checklist-cml-forti.md`
- `docs/ops/evidence/sc-cml-r-leitura-PENDING.md` · `b038-f1-cml-20260921.md` (controller only)
- `apps/worker/netops_worker/devices/{iosxe,ssh_trusted}.py`
- ADRs 0016, 0019, 0020, 0021 · Autonomia de Laboratório (`CLAUDE.md`)
