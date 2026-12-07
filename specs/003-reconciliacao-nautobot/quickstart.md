# Quickstart — Reconciliação com Nautobot (Incremento 3A)

Roteiro de demonstração (T530). Executar na VM Linux com Compose, Nautobot lab read-only e política
de host aplicada.

## Pré-requisitos

1. Incrementos 1 + 2 operacionais (web, worker, postgres, openbao, redis).
2. Conector Nautobot cadastrado (`connector.read`) com credencial no mesmo ambiente.
3. Allowlist camada 1 e 2 incluem endpoint Nautobot lab.
4. Nautobot configurado **somente leitura** para a credencial de sync.

## Sincronização para a VM

```bash
bash deploy/scripts/sync-to-validation-vm.sh ubuntu@10.0.2.10:~/netops
```

## Cenário 1 — Sync read-only

1. Autenticar como Engenheiro.
2. `POST /api/connectors/{id}/sync`.
3. Confirmar: dispositivos com `origin=nautobot_import`, sem duplicata por `nautobot_external_id`.
4. Repetir sync → idempotente.
5. Trilha: evento de lote com resumo (importados, vinculados, conflitos).

## Cenário 2 — Match por serial

1. Cadastrar device manual com serial igual a registro Nautobot (Inc 2).
2. Executar sync.
3. Confirmar: vínculo automático; um registro; `nautobot_external_id` preenchido.

## Cenário 3 — Candidato IP+site

1. Cadastrar device manual com IP+site iguais ao Nautobot, serial diferente ou ausente.
2. Executar sync.
3. Confirmar: candidato pendente; **sem** vínculo automático.
4. Resolver candidato (`reconciliation.candidate.resolve`) → auditoria individual.

## Cenário 4 — Promoção

1. Dispositivo com divergência estrutural (site/plataforma/tags).
2. `POST /api/devices/{id}/promote` com confirmação.
3. Confirmar: Nautobot vence; `inventory_state` reconciliado; `validation_state` inalterado.

## Cenário 5 — Isolamento

1. Sync na org/ambiente A.
2. Sessão org B: `GET` sync runs e candidatos → vazio ou negado sem vazamento.

## Cenário 6 — Ausência de escrita Nautobot

1. Inspecionar logs worker durante sync.
2. Confirmar: apenas GET na API Nautobot; nenhum POST/PUT/PATCH/DELETE.

## Gates sugeridos (VM)

```bash
pnpm --filter web test:contract
pnpm --filter web test:integration -- sync
apps/worker/gates.sh
```
