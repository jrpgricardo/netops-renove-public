# Runbook — operação do laboratório AWX Real

**T1020/T1060 · ADR-0033, ADR-0034, ADR-0036.** Subir/descer o Compose
isolado, ensaiar VLAN/FortiOS, e diagnosticar os dois modos de falha que o
piloto trata de propósito: motor indisponível (`motor_indisponivel`) e drift
de catálogo (`awx_drift`).

**Ambiente**: Docker Engine nativo — SÓ na VM Linux, e SÓ após confirmação
explícita do usuário (CLAUDE.md · Ambientes). Docker Desktop/OrbStack não são
homologados para isolamento por IP real; servem só para inspecionar o YAML.

**Escopo desta entrega**: infraestrutura (Compose, controlador, playbooks,
simuladores, PKI, allowlist proposta). O launch real disparado pela rota de
produto (`/api/automacao/planos/{id}/executar`) apontando para este AWX de
laboratório, e o callback ponta a ponta, são W3 (T1040-T1049) — fora deste
corte. Este runbook cobre o que **já** existe: subir o Compose e falar
diretamente com `awx-lab-api` para validar a infraestrutura.

## Subir o laboratório

```bash
cd deploy/compose
cp awx-lab/.env.example awx-lab/.env
# editar awx-lab/.env com valores EFÊMEROS (nunca commitar; ver .gitignore)

docker compose -f docker-compose.awx-lab.yml --env-file awx-lab/.env \
  up -d --build

# saúde do controlador (sem auth):
curl -sS http://localhost:${AWX_LAB_API_PUBLISHED_PORT:-18500}/api/v2/ping/
# esperado: {"ping": "pong", "controller": "netops-awx-lab", "version": "0.1.0"}
```

**Nunca** combinar com `-f docker-compose.yml` de produção — são pilhas
separadas por desenho (D-6-02 A). Ver comentário no topo do
`docker-compose.awx-lab.yml`.

## Apêndice — validação isolada W3 (`netops-awx-w3-validation`)

Para ensaios T1081–T1084 **sem** reutilizar `.env`/volumes do lab padrão:

| Item | Valor |
|------|--------|
| Project name | `COMPOSE_PROJECT_NAME=netops-awx-w3-validation` |
| Estado efêmero | `/tmp/netops-awx-w3-validation` (`awx-w3-validation-env.sh`) |
| Overlays | `docker-compose.awx-w3-validation.yml` + `docker-compose.awx-lab-w3-validation.yml` |
| Subnets | data `172.31.244/24`, edge `172.31.245/24`, lab `172.31.246/24` |
| T1028 tags | `netops-awxw3-callback:*` via env em `awx-lab-callback-allowlist.sh` (LAB→EDGE 246→245) |
| Orquestração | `deploy/compose/tests/run-awx-w3-validation-gates.sh` |
| Evidência | `docs/ops/evidence/awx-w3-lab-YYYYMMDD.md` |

**Obrigatório:** trap remove T1028; `compose down` **sem** `-v`; não copiar `.env` de outro clone.

Detalhe: `docs/reports/2026-09-13-awx-w3-validation-gates.md`.

## Descer o laboratório

```bash
docker compose -f docker-compose.awx-lab.yml --env-file awx-lab/.env down
```

Sem `-v`/`--volumes` — este Compose não declara volume nomeado (estado dos
simuladores e dos jobs é só em memória de processo; descer já limpa tudo, sem
precisar de flag destrutiva). **Nunca** `docker system prune`/`volume prune`
mesmo que o `down` pareça incompleto — ver CLAUDE.md · Ações destrutivas.

## Ensaiar um launch manual (sem passar pela web)

Útil para validar a infraestrutura isoladamente, antes de qualquer
integração de produto:

```bash
TOKEN=$(grep AWX_LAB_API_TOKEN awx-lab/.env | cut -d= -f2)
BASE=http://localhost:${AWX_LAB_API_PUBLISHED_PORT:-18500}

# 1. Template existe?
curl -sS -H "Authorization: Bearer $TOKEN" "$BASE/api/v2/job_templates/lab-iosxe-vlan/"

# 2. Lançar (extra_vars sem segredo; credential_injection só se o simulador
#    exigir token — os simuladores deste piloto aceitam sem token quando
#    iniciados em modo padrão de teste unitário; em Compose real, o token vem
#    de AWX_LAB_SIM_TOKEN via credential_injection).
curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"extra_vars":{"vlan_id":"100","name":"lab-100","state":"present"}}' \
  "$BASE/api/v2/job_templates/lab-iosxe-vlan/launch/"
# → {"id": "1", "job": "1", "status": "pending"}

# 3. Acompanhar
curl -sS -H "Authorization: Bearer $TOKEN" "$BASE/api/v2/jobs/1/"
# → {"id": "1", "job_template": "lab-iosxe-vlan", "status": "successful", ...}
```

Rollback catalogado (playbook dedicado, não o mesmo id do launch original):

```bash
curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"extra_vars":{"vlan_id":"100"}}' \
  "$BASE/api/v2/job_templates/lab-iosxe-vlan-rollback/launch/"
```

## AWX (laboratório) indisponível

Comportamento esperado, herdado do Corte B (ADR-0029 regra 4) e confirmado
neste corte: **fail-closed**. Se `awx-lab-api` estiver fora do ar quando a
web tentar `assertJobTemplateExists`/`launch`, `AwxClientError` propaga
`awx_indisponivel`/`motor_indisponivel` — o plano **permanece** `aprovado`,
zero linha de `automation_execution`, zero job órfão no laboratório.

```bash
# Simular indisponibilidade
docker compose -f docker-compose.awx-lab.yml --env-file awx-lab/.env stop awx-lab-api

# Confirmar
curl -sS -o /dev/null -w "%{http_code}\n" http://localhost:${AWX_LAB_API_PUBLISHED_PORT:-18500}/api/v2/ping/
# esperado: falha de conexão (contêiner parado) — não 200

# Religar
docker compose -f docker-compose.awx-lab.yml --env-file awx-lab/.env start awx-lab-api
```

Sintoma na web (quando a rota de execução estiver integrada, W3):
`409 motor_indisponivel` + evento `automation.execution.denied` auditado com
`reason=motor_indisponivel`. Nada além disso deve mudar — sem retry
silencioso, sem fallback para outro engine.

## Drift de catálogo (`awx_drift`)

O gate de alinhamento (ADR-0034 regra 2, T1032/T1035/T1036 — parte de
`automation_playbook_alignment`) recusa o launch se:

1. **Template ausente** — id no catálogo NetOps que não existe mais no
   `awx-lab-api`. Ensaiar:

   ```bash
   curl -sS -H "Authorization: Bearer $TOKEN" "$BASE/api/v2/job_templates/id-que-nao-existe/"
   # → 404 {"detail": "job_template_nao_encontrado"}
   ```

2. **Hash divergente** — o conteúdo do playbook mudou sem nova linha de
   catálogo. Ver `deploy/compose/awx-lab/playbooks/CONTENT_HASHES.md` e:

   ```bash
   deploy/compose/awx-lab/playbooks/hash_playbooks.sh --check
   # DIVERGENTE <arquivo> calculado=... registrado=...  → playbook mudou,
   # content_hash do catálogo precisa de nova linha (admin_plataforma)
   ```

3. **Inventário fora do lab** — qualquer binding que não seja `lab_class`
   ∈ `{simulador_iosxe_vlan, simulador_fortios_policy, lab_routeros_vlan,
   lab_cml_iosxe_vlan, lab_fortios_address_object}`
   produz `alvo_nao_laboratorio` — camada **acima** da allowlist de destino
   (mesmo IP autorizado de produção continua recusado neste incremento,
   ADR-0034 regra 3). Catálogo RouterOS: ver
   `docs/runbooks/awx-lab-catalogo-routeros-vlan.md` (W2; simulador
   `sim-routeros-vlan`, nunca RB5009 neste inventário). Forti address_object
   (T1422): `docs/runbooks/awx-lab-catalogo-fortios-address-object.md`.

Em qualquer um dos três casos: **zero launch**, evento auditado
(`automation.catalog.drift` ou `automation.execution.denied_lab`), plano
inalterado.

## Sintomas e primeiras verificações

| Sintoma | Causa provável | Verificação |
|---|---|---|
| `curl` ao `ping/` não responde | `awx-lab-api` não subiu | `docker compose ... logs awx-lab-api` |
| `awx-lab-api` sai com código 2 imediatamente | `AWX_LAB_API_TOKEN` ausente (fail-closed por design) | Conferir `awx-lab/.env` |
| `401` em toda rota autenticada | Token errado no `curl`/cliente | Bearer precisa bater com `AWX_LAB_API_TOKEN` |
| Job fica `running` além do esperado | `ansible-playbook` travado (alvo fora do ar) | `AWX_LAB_JOB_TIMEOUT_S` corta em 60s por default |
| Job `failed` sem pista | Nunca há stdout do Ansible no status — por design (T1048) | Ler `docker compose logs awx-lab-api` (só linhas estruturais, sem segredo) |
| `sim-iosxe-vlan`/`sim-fortios-policy` não respondem | Rede `netops-awx-lab` não subiu, ou porta interna errada | `docker compose ... ps`; portas internas `8470`/`8480` |

## O que este runbook NÃO cobre

- *Aplicar allowlist de host* — ver
  `docs/runbooks/awx-lab-allowlist-proposta.md` (proposta, não aplicação).
- *Emissão de certificado de callback* — ver
  `docs/runbooks/awx-lab-pki-callback.md`.
- *Integração ponta a ponta com a rota de produto e callback mTLS real* — W3
  (T1040-T1049), fora deste corte.
- *Hardware real ou de bancada* — fora deste incremento (ADR-0036, D-6-09).

## Rastreabilidade

- ADR-0033, ADR-0034, ADR-0035, ADR-0036
- `specs/0044-automacao-governada-awx-real/tasks.md` — T1020, T1023, T1033,
  T1034, T1042 (parcial)
- `deploy/compose/docker-compose.awx-lab.yml`, `deploy/compose/awx-lab/`
- `docs/runbooks/automacao-governada-corte-a.md` (runbook irmão do Corte A)
