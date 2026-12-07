# Checklist pré-voo — sessões RO SC-CML-R / SC-FTG-R

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-20 |
| tipo | checklist operacional (somente leitura / docs) |
| tip_repo | `a20f180+` (main local) |
| vm_autor | `lab-a` (.82) |
| resultado | **READY_FOR_INTEGRATOR** — sem I/O autenticado `.85`/`.86` nesta preparação |
| gates | **SC-CML-R** · **SC-FTG-R** |
| incremento | 0046 (CML/IOS-XE) · 0047 (FortiOS) |
| pacote | `specs/f1-lab-readiness-common/` |

> **Audiência**: integrador humano que executará a sessão RO.  
> **Este artefato não autoriza** apply de allowlist, criação de alias, autenticação em `.85`/`.86`, nem qualquer WRITE.

**Runbooks**: [`sc-cml-r-leitura.md`](../../runbooks/sc-cml-r-leitura.md) · [`sc-ftg-r-leitura.md`](../../runbooks/sc-ftg-r-leitura.md)  
**Preflight produto**: [`f1-readiness-checklist-cml-forti.md`](../../runbooks/f1-readiness-checklist-cml-forti.md)  
**Template evidência**: [`b038-f1-leitura-lab-TEMPLATE.md`](./b038-f1-leitura-lab-TEMPLATE.md)

---

## 0. Declaração de VMs (obrigatória no relatório da sessão)

```text
Autorizadas (NetOps validate/cofre): lab-a (.82) e/ou netops-e2e-lab (.81)
Lab alvo (um por sessão autenticada):
  — SC-CML-R → netops-cml-free (.85)  [controller ≠ nó IOS-XE]
  — SC-FTG-R → netops-fortigate-lab (.86)  [appliance FortiOS]
Proibidas nesta sessão: produção · cliente · Internet pública ·
  RB5009 WRITE (SC-134) · AWX execute (SC-119) ·
  o outro lab autenticado em paralelo (ver §4)
```

Estado documental inicial: `operational_state=readiness` (ou `credential_pending` se alias ausente).

---

## 1. Pré-condições — alias RO (sessão bloqueada até alias)

Marcar **antes** de qualquer probe/login/cadastro real.

### Comum

- [ ] Auth de leitura datada: **D-CML-02** (CML) e/ou **D-F-02** (Forti) — ≠ auth escrita F2 / SC-134
- [ ] Alias RO criado no OpenBao da VM Linux NetOps (`.82` ou `.81`) via UI — **valor nunca** em chat/git/evidência
- [ ] Credencial **RO separada** por alvo — **sem** WRITE no mesmo alias
- [ ] Operador com `device.validate` + `device.host_identity.confirm` (e create se cadastro)
- [ ] Tenant destino: par org/ambiente ativo correto no cadastro device
- [ ] Cofre **nunca** na appliance `.86` (D-F-04)

### SC-CML-R (0046)

| Sub-alvo | Alias lógico | Método |
|----------|--------------|--------|
| Nó IOS-XE | `cml-iosxe-lab-ro` | `ssh_password` ou `ssh_key` |
| Controller CML | `cml-controller-ro` | JWT sessão (`authenticate` → Bearer) |

- [ ] Escopo PM: `cml_sub_alvo` = `controller` \| `iosxe_node` \| `both`
- [ ] Spec 0046 + checklist §A lidos
- [ ] Stub `sc-cml-r-leitura-PENDING.md` em `PENDING_AUTH` / `credential_pending` se alias ainda não existir

### SC-FTG-R (0047)

| Alvo | Alias lógico | Método F1 |
|------|--------------|-----------|
| FortiGate-VM | `fortigate-lab-ro` | `api_token` **RO** |

- [ ] Spec 0047 + checklist §A (D-F-02 + alias + D-F-04) lidos
- [ ] Stub `sc-ftg-r-leitura-PENDING.md` em `PENDING_AUTH` / `credential_pending` se alias ainda não existir

**Abortar se**: alias WRITE no lugar de RO; token/JWT colado; inventar lab/nó/VDOM/licença.

---

## 2. Anti-TOFU — identidade obrigatória antes de autenticar

Workers F1 **fail-closed** sem pin prévio (`host_identity_pending`) e com pin divergente (`host_identity_untrusted`).

| Alvo | Código | Pin | Comportamento |
|------|--------|-----|---------------|
| Controller CML | `apps/worker/netops_worker/devices/cml.py` | TLS SHA-256 | Sem `known_fingerprint` → **não autentica**; FP divergente → `host_identity_untrusted`; pin conhecido sem FP observável → pending |
| FortiOS | `apps/worker/netops_worker/devices/fortios.py` | TLS (api_token) / SSH (alt) | Idem anti-TOFU **antes** de usar `api_token`; preferir HTTPS monitor |
| Nó IOS-XE | `iosxe.py` (Inc 2) | SSH FP | `host_identity_pending` até `confirm` |

Checklist integrador:

- [ ] Validate → se `host_identity_pending`, executar **`device.host_identity.confirm`** explícito (hash truncado / política local)
- [ ] **Nunca** aceitar TOFU silencioso nem “confiar na primeira conexão”
- [ ] Re-validate até `validate_success` **somente** após pin confirmado
- [ ] Evidência: `fingerprint_confirm=sim` · `fingerprint_kind=tls|ssh` — **sem** FP completo / PEM / JWT no git
- [ ] FP divergente → abortar → `blocked_by_policy` (escalar PM; não contornar)

---

## 3. Allowlist mínima + trap

Default F1: `allowlist_status=PROPOSED` ou `not_required`.

- [ ] Documentar proposta (host mínimo, porta necessária) — **não** auto-aplicar por agente/UI
- [ ] Apply **somente** com decisão PM **nomeada** + evidência before/after sanitizada
- [ ] Se apply autorizado: trap de remoção em sucesso, falha e interrupt
- [ ] Sem CIDR amplo · sem `0.0.0.0/0` · sem abrir SSH/Winbox/HTTP quando HTTPS específico bastar
- [ ] `DEVICE_INSTALLATION_ALLOWLIST` só se o caso exigir; limpar ao fim
- [ ] Sessão não fecha sem `cleanup_confirmed` quando houve apply temporário

**Proibido neste pré-voo (Subagente E / agente docs)**: aplicar nftables, alterar firewall host, exportar allowlist live.

---

## 4. Serialização CML → Forti (I/O autenticado)

Código 0046 ∥ 0047 pode existir em paralelo; **I/O autenticado não**.

Ordem recomendada para o integrador (quando ambos no plano do dia):

```text
1) Preflight docs + alias RO (ambos, sem login)
2) Sessão SC-CML-R completa (validate → discovery → cleanup)  → .85
3) Encerrar sessão CML (sem overlap)
4) Sessão SC-FTG-R completa                                    → .86
```

- [ ] **Não** executar I/O autenticado SC-CML-R e SC-FTG-R na mesma sessão / em paralelo
- [ ] **Não** sobrepor SC-134 WRITE RouterOS (RB5009) com qualquer sessão F1 autenticada
- [ ] Testes pesados `.80` e `.81` serializados (fora do escopo desta checklist, mas não competir)
- [ ] Um `gate_id` por evidência: `SC-CML-R` **ou** `SC-FTG-R` — nunca SC-134 / SC-134-R / SC-119

---

## 5. Fluxo operacional resumido (após pré-voo verde)

### SC-CML-R

1. Cadastrar device(s) conforme sub-alvo (`cisco`/`ios-xe` para nó; tags de leitura).
2. Vincular alias RO.
3. Confirm FP → validate → `validate_success`.
4. Discovery RO: nó = `show version`; controller = inventário GET (labs/imagens) — **sem** start/stop.
5. Evidência: copiar template → `b038-f1-cml-YYYYMMDD.md`; `mutation_observed=não`.

### SC-FTG-R

1. Cadastrar device `fortinet`/`fortios`.
2. Vincular `fortigate-lab-ro`.
3. Confirm FP TLS → validate (`GET …/monitor/system/status`) → `validate_success`.
4. Discovery sanitizada (hostname/model/version) — sem dump policy/config.
5. Evidência: `b038-f1-forti-YYYYMMDD.md`; `mutation_observed=não`; `sod_policy=N/A`.

**Pass de gate**: `validate_success` + discovery conforme AC-F1 + `cleanup_confirmed` se allowlist temporária.

---

## 6. Cleanup

- [ ] Remover allowlist temporária (trap) — sucesso, falha ou interrupt
- [ ] Confirmar `cleanup_confirmed` na evidência quando houve apply
- [ ] Nenhum WRITE residual; nenhum JWT/token em log/arquivo versionado
- [ ] Stub PENDING **não** vira `pass` sem sessão real documentada
- [ ] Artefatos pesados fora do repo (`/var/tmp` ou equivalente)

---

## 7. O que NÃO fazer

| Proibido | Motivo |
|----------|--------|
| Alias WRITE / playbooks 3+1 / `automation.plan.execute` | F2 / SC-119 — fora de SC-CML-R e SC-FTG-R |
| Mutar topologia CML (start/stop/create lab/node) | Gate é só leitura |
| Alterar policy/config/interface Forti | Gate é só leitura (GETs monitor) |
| SSH `ubuntu@` à `.86` | Appliance FortiOS — D-F-04 |
| OpenBao / Compose / Git na `.86` | Cofre só em VM Linux NetOps |
| Auto-apply allowlist / CIDR amplo | Política F1 + Autonomia de Lab |
| TOFU / pular `host_identity.confirm` | Fail-closed no worker |
| Colar token, JWT, senha, PEM, FP completo | Segredo / evidência sanitizada |
| Copiar `.env`/PKI entre VMs | Topologia NetOps |
| Overlap CML↔Forti autenticado ou SC-134 WRITE | Serialização obrigatória |
| Inventar lab, nó, VDOM, licença, inventário | Auth/alias pendentes bloqueiam |
| Migrar schema / catálogo AWX CML-Forti | Fora do incremento F1 RO |
| Push / merge remoto sem pedido | Git policy |
| Marcar stub PENDING como `pass` sem sessão | Evidência falsa |

---

## 8. Confirmação — ausência de caminho WRITE nestes fluxos

Verificação estática nesta preparação (tip `a20f180+`):

| Superfície | Escrita? | Evidência |
|------------|----------|-----------|
| `cml_client.py` | **Não** | Contrato F1: **apenas GET**; sem create/start/stop/edit |
| `cml.py` validate/discovery | **Não** | Pin TLS → GET system information / labs; SSH rejeitado no controller |
| `fortios.py` validate/discovery | **Não** | Pin TLS → `GET /api/v2/monitor/system/status`; discovery sanitizada |
| Gates SC-CML-R / SC-FTG-R | **Não** | Spec: zero mutação, zero `automation.plan.execute`, zero meta 3+1 |
| F2 / IDs escrita CML-Forti | Fora | Incrementos futuros (`0048+`); **nunca** reutilizar SC-CML-R / SC-FTG-R |

**Conclusão**: nos fluxos SC-CML-R e SC-FTG-R documentados e no código worker F1 acima **não há caminho WRITE**. Qualquer escrita exige gate e incremento novos, alias WRITE distinto e auth datada fora deste F1.

---

## 9. Abortar imediatamente → `blocked_by_policy` / `aborted`

- Produção, cliente ou equipamento não declarado lab
- Segredo versionado ou colado em chat
- Fingerprint divergente ou TOFU tentado
- Trap de allowlist impossível
- Overlap SC-134 WRITE ou SC-119 execute
- Credencial RO usada para escrita
- Tentativa SSH `ubuntu@` à `.86`
- Mutação observada em CML ou Forti (`mutation_observed≠não`)

---

## 10. Referências rápidas

- `specs/f1-lab-readiness-common/gates-sc-cml-r-sc-ftg-r.md`
- `specs/f1-lab-readiness-common/operational-states.md`
- `specs/f1-lab-readiness-common/evidence-model-sanitized.md`
- `docs/runbooks/topologia-vms-netops.md`
- ADRs 0016, 0019, 0020, 0021, 0034, 0036

---

## Registro desta preparação (Subagente E)

| Item | Status |
|------|--------|
| Leitura runbooks + pacote F1 comum | feito |
| Revisão anti-TOFU `cml.py` / `fortios.py` | feito |
| Allowlist aplicada | **não** (proibido neste papel) |
| Alias criado | **não** |
| Auth `.85` / `.86` | **não** |
| WRITE / SC-134 / SC-119 | **não** |
