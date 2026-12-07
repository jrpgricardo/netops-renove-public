# ADR-0035 — Token de serviço AWX e injeção de credencial em runtime real

**Status**: ✅ APROVADO — PM Ricardo, 2026-09-13
**Data de proposta**: 2026-09-13 · **Data de aprovação**: 2026-09-13
**Escopo**: Incremento 6 / AWX Real (lab)
**Origem**: spec `0044-automacao-governada-awx-real`; ADR-0016; D-5-B-10 **A**; ADR-0032

---

## Contexto

Existem **dois** segredos distintos no launch:

1. **Token de API do serviço AWX** (`AWX_TOKEN`) — autentica a web contra o Tower.
2. **Credencial do equipamento/simulador** — resolvida pelo secret-bridge
   (`resolverSegredoParaLaunch`) a partir do OpenBao.

D-5-B-10 e ADR-0032 já proíbem o AWX como segundo cofre de senha de equipamento. O Corte B
já separa `extra_vars` de `credential_injection` em `montarCorpoLaunch`. Com AWX **real**,
três tentações voltam:

**Opção A — Confirmar o desenho atual em runtime**:
- OpenBao = SoT da credencial de equipamento **e** do token de serviço AWX.
- Token injetado no processo web em runtime (não versionado).
- Equipamento: valor só em memória no corpo de launch; AWX não persiste Machine credential.

**Opção B — Plugin de credential do AWX falando com OpenBao**:
- AWX ganha caminho próprio ao cofre. Segunda exceção ADR-0016, agora no processo AWX.

**Opção C — Credential store nativo do AWX**:
- Já recusada (ADR-0032 opção C). Reabriria Constitution I.

---

## Decisão (aprovada)

Adotar **Opção A** — aprovada com D-6-05 **A** e D-6-06 **A** (PM Ricardo, 2026-09-13).
**Não** reabrir D-5-B-10.

Regras:

1. Token AWX e senha de simulador são **segredos diferentes**, ambos no OpenBao.
2. Rotação do token AWX é operação de cofre, auditada; valor nunca na trilha.
3. `automation.secret_access` no launch continua com `purpose: awx_launch` (metadados só).
4. Playbooks Ansible MUST ler a injeção efêmera e MUST NOT gravar o valor em `set_stats`,
   log, artifact ou `extra_vars` persistidos.
5. Teste de laboratório usa **somente** segredos efêmeros (`tests/support/secrets.ts` e
   equivalentes Python) — nunca credencial real.
6. Estender a secret-bridge ao processo AWX ou ao worker exige ADR novo — esta proposta
   recusa.

---

## Callback (não é segredo de equipamento)

D-5-B-09 permanece: mTLS + claim. Esta ADR acrescenta:

- Certificado de **serviço AWX** emitido pela PKI da instalação (lab).
- Replay: mesmo `execution_id` + `awx_job_id` + estado terminal é idempotente.
- `org_id` no JSON continua ignorado.

Detalhe de emissão/rotação de cert entra no runbook, não neste ADR.

---

## Opções consideradas

| Opção | Vantagem | Desvantagem |
|-------|----------|-------------|
| A — OpenBao + bridge atual (**escolhida**) | Não cria exceção nova | Playbooks precisam consumir `credential_injection` |
| B — Plugin AWX→OpenBao | UX familiar Tower | AWX lê o cofre; segunda ponte |
| C — Store AWX | Zero bridge | Segundo cofre; foge Constitution I |

---

## Decisões PM vinculadas

| ID | Tema | Estado |
|----|------|--------|
| D-6-05 | Token de serviço AWX (OpenBao + injeção runtime) | **Aprovado A** (PM Ricardo, 2026-09-13) |
| D-6-06 | Credencial de equipamento no job (`credential_injection` efêmero) | **Aprovado A** (PM Ricardo, 2026-09-13) |

---

## Consequências (aprovadas)

- Variáveis `AWX_BASE_URL` / `AWX_TOKEN` permanecem de runtime; não entram no git.
- Playbooks de lab documentam o contrato de injeção sem exemplos com senha.
- Gate T936 (varredura sem segredo) estende-se a artifacts AWX e logs do job.

---

## Rastreabilidade

- ADR-0016, ADR-0030, ADR-0032, D-5-B-09, D-5-B-10
- `apps/web/lib/automacao/awx-secret-bridge.ts`, `awx-client.ts`
- Spec `0044` SR-111…113, SC-117
