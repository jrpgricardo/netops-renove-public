# ADR-0022 — Sincronização Nautobot somente-leitura

**Status**: Aceita · **Data**: 2026-09-01 · **Aprovada**: 2026-09-02 (gates T533–T537) · **Escopo**: Incremento 3A
**Origem**: `docs/validation/inc3-plano-leitura.md`; decisões PM 2026-09-01; pergunta aberta #2
(purpose=sync no bridge existente)

## Contexto

O Incremento 2 deixou dispositivos manuais em `pending_reconciliation` e rotas sync/promote ausentes
de propósito. O Incremento 3A precisa importar inventário estrutural do Nautobot **sem escrita
remota** e **sem terceiro caminho** de leitura de segredo.

A ADR-0016 autorizou resolução de credencial para **verificação de conector** (`connector.check`).
O sync Nautobot também consome credencial e alcança sistema externo, mas com semântica, guardas e
auditoria distintas.

## Opções consideradas

1. **Novo módulo secret-bridge** exclusivo para sync.
2. **Estender `lib/connectors/secret-bridge.ts`** com parâmetro `purpose` (`check` \| `sync`).
3. **Worker com token OpenBao** — reabre fronteira fechada pela ADR-0010.

## Decisão

Adotar a opção 2: **estender o bridge existente** com `purpose=sync`, mantendo **um único módulo**
autorizado e testes de ausência de segundo chamador.

### Guardas para `purpose=sync`

Os seis guardas da ADR-0016 aplicam-se, com RBAC trocado:

1. **RBAC** — o chamador tem `connector.sync` (não `connector.check`).
2. **Tenant** — o conector pertence à organização ativa.
3. **Ambiente** — pertence ao ambiente ativo.
4. **Conector** — existe, ativo, tipo Nautobot, não arquivado.
5. **Credencial** — referenciada e do mesmo ambiente.
6. **Allowlist** — endpoint Nautobot autorizado.

**Falhar qualquer uma impede a leitura.** A ordem permanece: guardas antes de resolver.

### Limites do sync

| Limite | Regra |
|---|---|
| Direção Nautobot | **Somente GET** — sem POST, PUT, PATCH, DELETE remoto |
| Onde vive o segredo | Memória, tempo da requisição |
| Worker | GET paginado; descarta credencial ao fim; sem persistência |
| Auditoria | Lote `connector.sync.start` / `finish` com summary sanitizado |
| Conflitos | Eventos individuais `sync.conflict.detected` |

### O que esta decisão NÃO autoriza

- Escrita no Nautobot (Incremento 3B ou ADR futura).
- Segundo módulo de leitura além de `secret-bridge.ts` (conectores) e `devices/secret-bridge.ts`
  (validação — ADR-0019).
- Worker→OpenBao ou worker→PostgreSQL.
- Match automático por IP+site (somente serial; candidatos humanos).

## Consequências

- Teste de contrato atualiza ausências 1B: rota `connectors/[id]/sync` passa a existir.
- `connector-absences.spec.ts` deixa de proibir `sync` nas rotas publicadas.
- Emenda documental na ADR-0016 referenciando `purpose` — registrada em 2026-09-02; guardas de `check` inalterados.

## Rastreabilidade

- FR-005, SR-002 (spec 003)
- ADR-0016 (família secret-bridge)
- ADR-0010 (worker sem cofre)
