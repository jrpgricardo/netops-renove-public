# Parecer de código — SC-FTG-W / F2 FortiOS security control hardening

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25 |
| papel | Agente C (security/audit hardening) |
| gate | **SC-FTG-W** (Address Object) |
| tip_revisado | `feature/f2-security-control-hardening` (este commit) |
| escopo | **somente revisão de código** — sem kv get, sem secret-bridge, sem mutação appliance, sem push |
| sanitização | sem senha/token/JWT/PEM/FP TLS completo/IP de bancada/dump |

## Artefatos inspecionados

| Área | Paths |
|------|--------|
| Live prereqs / FSM | `apps/web/lib/automacao/f2-fortios-live-prerequisites.ts` |
| Sessão WRITE | `apps/web/lib/automacao/f2-fortios-write-session.ts` + rotas `f2-fortios-write-sessions` |
| Prep / precheck | `f2-fortios-prep.ts`, `f2-fortios-address-precheck.ts`, `precheck.ts` (trecho Forti) |
| Auditoria | `lib/audit/writer.ts`, `lib/audit/redact.ts` (ações `automation.f2_fortios_write_session.*`) |
| UX readiness | `lib/devices/f2-fortios-readiness.ts`, painel associado |
| Negativos | `tests/unit/f2-fortios-security-negatives.spec.ts` (expandido) |

**Varredura de padrões proibidos** (campo de segredo + valor / Bearer / JWT / PEM) nos módulos audit + write-session Forti/SC-134/CML: **0 ocorrências**.

---

## Fatos operacionais (não são bugs de código)

Estes códigos vêm do pré-voo / lab e **permanecem factuais** até o humano concluir RO/SoD. Não entram na contagem CWE abaixo.

| Código | Natureza | Nota |
|--------|----------|------|
| **PENDING_RO_CREDENTIAL_RESEED** | operacional | Metadata RO pode estar ativa; cofre operacional ainda 404 — reseed via UI/cofre, nunca chat/Git |
| **PENDING_SOD_EXECUTOR** | operacional | SoD `strict` exige 3º executor ≠ solicitante/aprovador; formulário §6 ainda pendente |

`DEV_READY` / simulador / hashes verdes **não** autorizam `GO_REAL_SESSION` enquanto estes fatos persistirem.

---

## Postura positiva (controles no código)

| Critério | Evidência |
|----------|-----------|
| Fail-closed live | `avaliarPreRequisitosLiveF2Fortios` — qualquer pré-condição falsa → `PRECHECK_FAIL` / `PRECHECK_BLOCKED` |
| Precedência HI TLS | Drift HI antes de RO/WRITE/SoD (`PRECHECK_HOST_IDENTITY_DRIFT`) |
| Sessão ≠ SC-134/CML | Tabela/rotas `automation_f2_fortios_write_session`; create exige alias WRITE metadata (sem kv get) |
| Escopo objeto | Prefixo `netops-lab-`; policy/NAT/VDOM/interface rejeitados |
| HW slug | Só `lab-fortios-address-object-hw(+rollback)`; sim ≠ HW |
| Prep ≠ execução | `avaliarExecucaoF2Fortios` nunca devolve `READY_FOR_EXECUTION` neste módulo |
| Auditoria | `recordAudit` + allowlist redact só `session_id` / janela / `device_id` / `backup_ref` / `correlation_id` |
| FSM | Bloqueia `PREPARED→EXECUTING`; terminais `PASS`/`ABORTED` sem reentrada |

---

## Achados (código)

| ID | Severidade | Tema | Descrição | Recomendação |
|----|------------|------|-----------|--------------|
| **C-F2-M1** | médio | Bind WRITE | Não existe `f2-fortios-write-binding.ts` com trap/finally (paridade CML). Precheck HW exige `fortigate-lab-write` no device, mas restore RO automático **não** está no app — risco de WRITE persistente se bind manual na UI. | Antes do live 3+1: helper temporário bind/restore + auditoria `device.lab_write_binding` (ou abort duro se `device_link_count>0` fora de sessão). |
| **C-F2-M2** | médio | Live prereq wiring | `avaliarPreRequisitosLiveF2Fortios` é puro (booleanos do caller). UX/readiness pode alimentar flags; **não** há ainda rota execute que revalide RO vault/SoD/janela a partir de PG+cofre no mesmo gate. Sessão + precheck HW cobrem parte; bypass por flags otimistas na UX não muta appliance sozinho, mas não substitui pré-voo humano. | Manter GO só após pré-voo operacional; opcionalmente persistir veredito de pré-voo server-side antes de `criarSessaoEscritaF2Fortios`. |
| **C-F2-L1** | baixo | Mapa DomainError | `precheckToDomainError` não declara `f2_fortios_write_ausente` (cai no default 409); create sessão usa 400. Assimetria de status. | Incluir entrada explícita no mapa (409 ou 400 alinhado ao contrato). |
| **C-F2-L2** | baixo | FSM cleanup | `EXECUTING→PASS` é permitido sem `ROLLBACK_REQUIRED` (ciclo feliz assume cleanup dentro de EXECUTING). Cleanup allowlist/nft **não** é imposto pela FSM. | Documentar no checklist que PASS exige evidência de cleanup; trap allowlist continua fora deste módulo. |

### Contagens (código)

| Severidade | Qtd |
|------------|-----|
| bloqueador | **0** |
| alto | **0** |
| médio | **2** |
| baixo | **2** |

---

## Matriz de bypass coberta pelos negativos (código)

| Tentativa | Código / guarda | Teste |
|-----------|-----------------|-------|
| TLS HI drift | `PRECHECK_HOST_IDENTITY_DRIFT` | security-negatives |
| RO vault unavailable | `PENDING_RO_CREDENTIAL_RESEED` | idem |
| WRITE alias absent | `PENDING_WRITE_CREDENTIAL` / `f2_fortios_write_ausente` | idem |
| SoD executor missing | `PENDING_SOD_EXECUTOR` | idem |
| Window expired | `PENDING_WINDOW_REAPPROVAL` | idem |
| Hash / homologação | `PENDING_HW_HOMOLOGATION` + `awx_drift` + slug fora do catálogo | idem |
| Playbook não homologado | `PENDING_HW_HOMOLOGATION` / `ehPlaybookHwF2FortiosHomologado` | idem |
| Objeto fora `netops-lab-` | `parametro_invalido_lab_fortios_address` | idem |
| WRITE bind persistente | sessão sem `UPDATE device`; sem módulo bind Forti | idem |
| Rollback/cleanup incompleto | FSM terminal + sem reentrada launch | idem |
| Segredo em audit/params | scan + allowlist redact | idem |

---

## Veredito

```text
PARECER_CODIGO_SC-FTG-W: APROVADO_COM_RESSALVAS
bloqueador=0 alto=0 medio=2 baixo=2
GO_REAL_SESSION: NÃO (fatos operacionais PENDING_RO_CREDENTIAL_RESEED + PENDING_SOD_EXECUTOR)
```

Live 3+1 **não** autorizado por este parecer. Controles de código fail-closed para os bypasses listados; remediação humana de RO/SoD e (recomendado) helper de bind WRITE temporário antes do ciclo appliance.

## Confirmações

- [x] Sem kv get / secret-bridge / valor de segredo neste artefato  
- [x] Sem mutação Forti / sessão F2 / allowlist / launch AWX  
- [x] Sem push  
- [x] Vitest `f2-fortios-security-negatives.spec.ts` — ver commit  
