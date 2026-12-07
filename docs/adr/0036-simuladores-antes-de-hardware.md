# ADR-0036 — Simuladores antes de hardware real

**Status**: ✅ APROVADO — PM Ricardo, 2026-09-13
**Data de proposta**: 2026-09-13 · **Data de aprovação**: 2026-09-13
**Escopo**: Incremento 6 / AWX Real (lab)
**Origem**: spec `0044-automacao-governada-awx-real`; Constitution V; ADR-0020; ADR-0032

---

## Contexto

O pedido do produto é explícito: execução real governada **sem conectar equipamentos de
produção**. O repositório já tem simuladores de dispositivo (FortiOS, SSH genérico, outros
vendors de leitura). Não há simulador IOS-XE focado em VLAN nem Compose AWX.

Três cortes de alvo:

**Opção A — Só simuladores neste incremento**:
- `lab_class` obrigatória; ausência → `alvo_nao_laboratorio`.
- Hardware de bancada e produção ficam para incremento futuro, após evidência.

**Opção B — Simuladores + hardware de bancada isolado no mesmo incremento**:
- Adianta fidelidade; mistura dois riscos (motor AWX + semântica de hardware).

**Opção C — Incluir produção piloto**:
- Contradiz o pedido atual e a Constitution (humano no circuito + menor blast radius).

---

## Decisão (aprovada)

Adotar **Opção A** — aprovada com D-6-01 **A**, D-6-09 **A** e D-6-11 **A**
(PM Ricardo, 2026-09-13).

Regras:

1. Todo alvo executável neste incremento MUST ter `lab_class` ∈
   `{simulador_iosxe_vlan, simulador_fortios_policy}`.
2. Allowlist ADR-0020 **não basta**: um device de produção autorizado continua recusado.
3. FortiOS: estender o simulador existente para os verbos do schema de `firewall_policy`.
4. IOS-XE VLAN: novo simulador de laboratório (não equipamento real).
5. Critério para **abrir conversa** sobre hardware (incremento futuro, não este):
   - SC-119 (E2E lab VLAN + FortiOS ida/rollback) verde na VM;
   - SC-120 (runbooks + evidência sanitizada);
   - D-6-11 cumprido (proposta: 10 idas + 4 rollbacks, 2 por vendor);
   - autorização PM **nova** e nomeada.
6. Nenhum IP, senha ou hostname de lab nestes artefatos nem em fixtures versionadas.

---

## Allowlist de host (camada 1)

D-6-08 proposta **A**: lista **temporária** só para portas do AWX interno e dos simuladores,
distinta da allowlist de produção. Curinga `0.0.0.0/0` permanece recusado.

**Não aplicar** essa lista até o PM autorizar a mudança de firewall **pelo nome**.
Gate bloqueado ≠ autorização para `nftables`.

---

## Opções consideradas

| Opção | Vantagem | Desvantagem |
|-------|----------|-------------|
| A — Só sims (**escolhida**) | Blast radius zero em cliente | Fidelidade limitada |
| B — Sims + bancada | Mais realismo | Dois riscos no mesmo corte |
| C — Produção | “Piloto de verdade” | Fora do pedido; irreversível |

---

## Decisões PM vinculadas

| ID | Tema | Estado |
|----|------|--------|
| D-6-01 | Alvos deste incremento (só simuladores) | **Aprovado A** (PM Ricardo, 2026-09-13) |
| D-6-08 | Firewall do host (allowlist temporária de lab) | **Aprovado A** (PM Ricardo, 2026-09-13) — aplicação da regra de nftables ainda exige autorização **nomeada** separada; gate bloqueado ≠ autorização |
| D-6-09 | Quando abrir hardware (incremento futuro, após critérios) | **Aprovado A** (PM Ricardo, 2026-09-13) |
| D-6-11 | Critério numérico de piloto (10 idas + 4 rollbacks) | **Aprovado A** (PM Ricardo, 2026-09-13) |

---

## Consequências (aprovadas)

- Item de backlog **B-029**: hardware real / bancada — origem 0044, adiado até D-6-09.
- Compose de devices de teste (Incremento 2) **não** é o Compose AWX (ADR-0033).
- Evidências em `docs/ops/evidence/` sem segredo (padrão já usado em restore-drill).

### Emenda — Incremento 0045 (2026-09-15)

**ADR-0037** (aprovada, PM Ricardo) emenda a **regra 1** deste ADR: o conjunto de
`lab_class` executáveis passa a incluir **`lab_routeros_vlan`** (bancada RouterOS de
laboratório). Produção permanece fora. Simulador RouterOS VLAN write é **opcional**
(D-7-03 B). nftables continua exigindo autorização nomeada (D-7-11). Detalhe:
`docs/adr/0037-bancada-lab-routeros.md` e spec `0045-piloto-lab-routeros-vlan`.

---

## Rastreabilidade

- Spec `0044` US7, FR-117, SR-114, SR-115, SC-113, SC-119, SC-120
- ADR-0020, ADR-0032, ADR-0033
- `deploy/compose/tests/simuladores/devices/servidor_fortios.py`
