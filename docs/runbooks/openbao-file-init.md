# Runbook — OpenBao em modo `file` (laboratório)

**Quando usar**: primeira subida do Compose lab em `lab-a` (`.82`) ou recriação
controlada do volume do cofre em ambiente **declarado como laboratório**.

**Não usar para**: produção, cliente, ou qualquer host fora da Autonomia de Laboratório.

## Pré-requisitos

- Compose com serviço OpenBao e `OPENBAO_MODE=file` (padrão lab).
- Sem copiar `.env`, tokens ou unseal keys entre VMs.
- Valores reais ficam só no cofre / segredo de ambiente — nunca neste runbook.

## Sequência

1. Subir o serviço OpenBao do Compose e confirmar saúde do contêiner.
2. **Init** (uma vez por volume novo): gerar chaves de unseal + root token via CLI/API
   oficial do OpenBao. Guardar as chaves fora do Git (cofre operacional / secret manager).
3. **Unseal**: aplicar o número mínimo de shards até o status `sealed=false`.
4. Habilitar o motor KV usado pela aplicação (caminho homologado no ADR de cofre).
5. Criar política mínima do papel da app e emitir **`BAO_APP_TOKEN`** (token de app,
   não root). Injetar no `.env` **local da VM** — nunca versionar.
6. Reiniciar só o serviço `web` (e dependentes) para ler o token; confirmar
   `/api/health` e um caminho que toque o cofre (ex.: preflight de credencial lab).

## Problemas conhecidos

| Sintoma | Causa provável | Ação |
|---|---|---|
| App falha com cofre selado | Unseal incompleto após reboot do volume | Repetir unseal; não re-init |
| `BAO_APP_TOKEN` rejeitado | Token root usado por engano ou política errada | Emitir token de app com política mínima |
| Health ok mas secret-bridge falha | Motor KV/path diferente do esperado | Conferir path no ADR; não logar o token |

## Evidência

Registrar em stub sanitizado: data, VM (`.82`), `OPENBAO_MODE=file`, init/unseal
feitos (sim/não), **sem** colar shards, root token ou `BAO_APP_TOKEN`.
