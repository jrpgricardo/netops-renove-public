# Checklist preflight F1 — CML (`.85`) / FortiGate (`.86`)

**Data**: 2026-09-20 · **Tipo**: documentação operacional · **Sem I/O** por si só  
**Pré-condição**: **B-037** encerrado ou pausa formal `0045` (D-F-11)  
**Pacote comum**: [`specs/f1-lab-readiness-common/`](../../specs/f1-lab-readiness-common/) (gates, estados, evidência)  
**Incrementos (especificação formal)**: [`0046-lab-cml-iosxe-leitura`](../../specs/0046-lab-cml-iosxe-leitura/) · [`0047-lab-fortios-leitura`](../../specs/0047-lab-fortios-leitura/)  
**Runbooks sessão RO**: [`sc-cml-r-leitura.md`](./sc-cml-r-leitura.md) · [`sc-ftg-r-leitura.md`](./sc-ftg-r-leitura.md)  
**Código** 0046 ∥ 0047 OK · **I/O autenticado serializado** · **F2 fora** · sessão RO **bloqueada até alias**

---

## Declaração de VMs (obrigatória no relatório da sessão)

```text
Autorizadas (exemplos): lab-a (.82) · netops-e2e-lab (.81) — validate/cofre
Lab alvo (declarar na tarefa): netops-cml-free (.85) · netops-fortigate-lab (.86)
Proibidas até nomeadas: produção · cliente · RB5009 escrita · demais VMs · Internet pública
```

Estado inicial sugerido: **`readiness`** ([`operational-states.md`](../../specs/f1-lab-readiness-common/operational-states.md)).

---

## Distinção de alvos (não misturar evidência)

| Alvo | O quê é | Gate | Incremento |
|------|---------|------|------------|
| Controller CML (`.85` Linux) | Orquestra labs | **SC-CML-R** (sub: controller) | 0046 |
| Nó IOS-XE no lab CML | Device Inc 2 simulado | **SC-CML-R** (sub: iosxe_node) | 0046 |
| FortiGate-VM (`.86`) | Appliance FortiOS | **SC-FTG-R** | 0047 |

**≠** SC-134 / SC-134-R (RouterOS) · **≠** SC-119 (execute AWX)

---

## Preflight único (RO apenas)

Marcar **antes** de qualquer probe/login/cadastro real:

### Lab e escopo

- [ ] Lab declarado na tarefa (`.85` e/ou `.86` — **não** ambos na mesma sessão salvo escopo PM explícito)
- [ ] Incremento **formal** lido: **0046** (CML/IOS-XE) e/ou **0047** (Forti) conforme alvo
- [ ] Auth de **leitura** datada (D-CML-02 / D-F-02) — **≠** auth escrita RouterOS / F2
- [ ] Alias RO no cofre (sem valor no git) — **sessão bloqueada até alias**
- [ ] Gate ID anotado: **SC-CML-R** ou **SC-FTG-R** (definição D-F-07 documentada; ratificação PM se exigida no formulário F1)
- [ ] Serialização I/O: nenhum SC-134 WRITE RouterOS ativo; **não** CML+Forti autenticados na mesma sessão

### Credencial e tenant

- [ ] Credencial **RO separada** por alvo (alias lógico; **sem** WRITE no mesmo alias)
- [ ] **Tenant destino**: par org/ambiente ativo correto no cadastro device
- [ ] Cofre/OpenBao só em VM Linux NetOps (`.82`/`.81`) — **nunca** na appliance `.86`

### Identidade e validate

- [ ] Fingerprint TLS/SSH **confirmado** — **sem TOFU** silencioso (`host_identity_pending` até confirm)
- [ ] Método oficial: CML controller JWT · IOS-XE `ssh_*` · Forti `api_token` RO
- [ ] **RO validate** planejado (probe Inc 2 / monitor status) — sem mutação

### Rede e allowlist

- [ ] Allowlist host **PROPOSED** documentada se necessária — **nunca auto-aplicada** por agente/UI neste F1
- [ ] Se apply exigir exceção: decisão PM **nomeada** + trap + evidência before/after sanitizada
- [ ] `DEVICE_INSTALLATION_ALLOWLIST` só se caso exigir; limpar ao fim (`cleanup_confirmed`)
- [ ] Sem CIDR amplo / `0.0.0.0/0`

### Discovery, evidência, cleanup

- [ ] Discovery **sanitizada** (sem dump config, token, JWT, PEM completo)
- [ ] Template evidência: `docs/ops/evidence/b038-f1-leitura-lab-TEMPLATE.md` + modelo [`evidence-model-sanitized.md`](../../specs/f1-lab-readiness-common/evidence-model-sanitized.md)
- [ ] Critérios de abortar conhecidos (abaixo)
- [ ] `.84` só se marcado demo/lab na tarefa

---

## Saída de gate (pass)

`operational_state` terminal esperado: **`validate_success`** + discovery conforme AC-F1 + **`cleanup_confirmed`** se allowlist temporária.

Ver critérios detalhados: [`gates-sc-cml-r-sc-ftg-r.md`](../../specs/f1-lab-readiness-common/gates-sc-cml-r-sc-ftg-r.md).

---

## Abortar → `blocked_by_policy` ou sessão `aborted`

- Produção / cliente / equipamento não declarado lab
- Segredo versionado ou colado em chat
- Fingerprint divergente sem decisão PM
- Trap de allowlist impossível
- Overlap SC-134 WRITE ou SC-119 execute sem escopo
- Credencial RO usada para escrita
- Tentativa SSH `ubuntu@` à `.86`

---

## Não fazer neste F1

- Migração de schema / alteração de catálogo AWX para CML/Forti (salvo incremento futuro aprovado)
- Alias WRITE · playbooks 3+1 · `automation.plan.execute`
- Mutar topologia CML ou policy/config Forti além de GETs RO homologados
- Copiar `.env`/PKI entre VMs · push/merge remoto sem pedido

---

## Referências

- `docs/reports/2026-09-18-prep-f1-cml-fortigate-leitura.md`
- `docs/runbooks/f1-formulario-abertura-cml-forti.md`
- `docs/runbooks/f1-auditoria-humana-cml-forti.md`
- `docs/runbooks/instalacao-cml-free-planejamento.md`
- `docs/runbooks/instalacao-fortigate-lab-planejamento.md`
- `docs/ops/evidence/piloto-routeros-encerramento-20260920.md` (B-037)
- `docs/backlog.md` — **B-038**
