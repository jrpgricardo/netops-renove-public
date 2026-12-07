# Quickstart — Cadastro e Validação de Dispositivos (Incremento 2)

Roteiro de demonstração (T455). Executar na VM Linux com Compose e política de host aplicada.

## Sincronização segura para a VM (T474)

Na VM macOS do agente, **nunca** rode `rsync --delete` cru contra a VM: isso já apagou
`deploy/compose/.env` e `.venv` locais da validação. Use o script:

```bash
bash deploy/scripts/sync-to-validation-vm.sh
# opcional: destino explícito
bash deploy/scripts/sync-to-validation-vm.sh ubuntu@10.0.2.10:~/netops
```

O script:

- envia o código com `--delete` para espelhar a árvore de trabalho;
- **exclui** do envio: `.git`, `node_modules`, `.next`, `.venv`, `coverage`,
  `playwright-report`, `test-results`, `deploy/compose/.env`, artefatos Python;
- **protege no destino** (filtro `P`) os mesmos caminhos — se existirem na VM,
  o `--delete` não os remove.

Depois do sync, na VM:

1. Confirme que `deploy/compose/.env` ainda existe (gere com o runbook se faltar).
2. Rode gates web com `pnpm` já instalado na VM; worker gates via imagem `--target test`.
3. Não copie `.env` de volta para o Mac nem o versione.

## Pré-requisitos

1. Incremento 1 + 1B operacionais (web, worker, postgres, openbao, **redis**).
2. PKI emitida (`pki/issue.sh`).
3. Allowlist camada 1: entradas SSH/API para simuladores ou lab.
4. Allowlist camada 2: `/api/authorized-destinations` com prefixos do lab.
5. Credencial `api_token` ou `ssh_password` no ambiente de teste.

## Cenário 1 — Cadastro pendente

1. Autenticar como Analista NOC.
2. Cadastrar dispositivo Cisco IOS-XE — endereço do simulador, credencial por apelido.
3. Confirmar: origem manual, `pending_reconciliation`, `not_validated`.
4. Tentar endereço duplicado → recusado com id existente.
5. Tentar endereço fora da allowlist → recusado + auditoria.

## Cenário 2 — Validação Fase A

1. Disparar validação no dispositivo cadastrado.
2. Veredito `success` → estado `validated`, data exibida.
3. Repetir contra simuladores: inalcançável, auth falha, TLS, timeout — categorias distintas.
4. Confirmar: nenhuma resposta contém fragmento de credencial.
5. Se `host_identity_pending`: confirmar via `POST /api/devices/{id}/confirm-host-identity`
   (permissão `device.host_identity.confirm` — nunca TOFU automático).

## Cenário 3 — Descoberta e divergência

1. Após sucesso, abrir descoberta — hostname, model, OS, serial, uptime, interfaces.
2. Se vendor declarado ≠ descoberto → divergência textual.
3. Adotar valor descoberto → auditoria before/after.

## Cenário 4 — Credencial compartilhada

1. Vincular mesma credencial a segundo dispositivo.
2. Consultar impacto de rotação → lista dois dispositivos.
3. Rotacionar → ambos `validation_required`.

## Cenário 5 — Rate limit

1. Disparar 6 validações falhas seguidas no mesmo dispositivo.
2. Sexta recusada com indicação de quando repetir.

## Cenário 6 — Ausências

1. Confirmar inexistência de rotas `/api/devices/sync`, `/import`, `/backup`.

## Cenário 7 — SC-004 (piloto Renove)

Gate de piloto com **equipamento real** — não bloqueia merge. Simuladores e
`validar-dispositivo-2.sh` cobrem CI; SC-004 só se comprova no lab Renove.

**Documentação completa:** [`docs/runbooks/sc004-piloto.md`](../../docs/runbooks/sc004-piloto.md)
**Template de evidências:** [`docs/templates/sc004-evidencias.csv`](../../docs/templates/sc004-evidencias.csv)

### Pré-requisitos Renove (antes de conectar)

1. Matriz dos quatro fabricantes e versões de SO fechada (PRD §429).
2. Lab com equipamentos reais acessíveis a partir da VM de validação.
3. Contas somente-leitura no equipamento e credenciais no OpenBao.
4. Allowlist camada 1 (`connector-allowlist.conf`) e camada 2
   (`/api/authorized-destinations`) com os mesmos IPs/CIDRs do lab.
5. VM preparada — checklist em `sc004-piloto.md` (Git, PKI, gates verdes).

### Regra oficial de medição

| Elemento | Definição |
|---|---|
| **Denominador** | Somente dispositivos reais com veredito `success`. `host_identity_pending` **não** conta até confirmação via `POST /api/devices/{id}/confirm-host-identity`. |
| **Numerador** | Dispositivos do denominador com **fabricante**, **modelo** e **versão de SO** descobertos. |
| **Taxa** | `numerador ÷ denominador` |
| **Meta** | ≥ **90%** por fabricante **e** no agregado |
| **Amostra mínima** | **3** dispositivos por fabricante, quando disponíveis |

Simuladores, falhas de rede/auth/allowlist e vereditos distintos de `success` ficam **fora** da medição.

### Passos

1. Repetir cenários 2–3 contra **equipamento real** — não simulador.
2. Se `host_identity_pending`, confirmar identidade e revalidar até `success` ou veredito terminal.
3. Registrar cada execução no CSV de evidências (`docs/templates/sc004-evidencias.csv`).
4. Calcular taxas por fabricante e agregado; critérios go/no-go em `sc004-piloto.md`.
5. **Pendente de piloto** — fora do merge deste incremento até a Renove executar e arquivar evidências.

## Gates locais antes da demo

```bash
pnpm --filter web typecheck
pnpm --filter web test:unit
pnpm --filter web test:integration
# worker — imagem de desenvolvimento (ruff + mypy + pytest):
docker build --target test -f deploy/compose/worker.Dockerfile -t netops-worker-test .
docker run --rm netops-worker-test ./gates.sh
deploy/compose/tests/validar-dispositivo-2.sh   # VM
sudo deploy/host-firewall/tests/test_isolation.sh
```
