# Evidência — B-037-E3 revogação offline WRITE RouterOS (D-B-10)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-20 |
| reconcilicao_utc | 2026-09-21 |
| item | B-037-E3 |
| metodo | reconciliação documental (sem I/O NetOps/AWX/REST; sem console Winbox nesta sessão) |
| resultado | `PENDING_OFFLINE` |

## Classificação (estrita)

| Estado | Aplicável? | Motivo |
|--------|------------|--------|
| `PASS` | **não** | Ausência de prova factual de remoção/desativação da conta WRITE **no equipamento** |
| `PENDING_OFFLINE` | **sim** | Residual D-B-10 permanece: operador bancada ainda precisa remover/desativar WRITE no box |
| `UNKNOWN` | **não** | Cadeia documental pré-`93959ff` é inequívoca: E3 estava **pendente operador**; o `pass` posterior não acrescentou prova no box |

## Fatos reconciliados (sanitizados)

| Fonte | O que prova | O que **não** prova |
|-------|-------------|---------------------|
| `piloto-routeros-encerramento-20260920.md` (pré-`93959ff`) | E3 = **pendente operador**; encerramento plataforma `partial` | Remoção no equipamento |
| E2 / alias WRITE `rb5009-lab-write` | Revogação no PG + ausência de metadata no cofre pós-reinício OpenBao | Remoção/desativação da conta REST WRITE **no box** |
| Stub E3 introduzido em `93959ff` | Marcação documental `pass` (agora **retratada**) | Inventário Winbox/CLI, checklist D-B-10 com `remocao_offline_write=sim`, nem atestado operador independente |
| Esta sessão (2026-09-21) | Sem console Winbox/CLI autorizado disponível | Estado live da conta no equipamento |

## Escopo residual (sanitizado)

| Ação offline ainda devida | Nota |
|---------------------------|------|
| Conta piloto WRITE (nome lógico lab-write) | Remover ou desativar **no equipamento** (Winbox/CLI local) |
| Grupo lab-write associado | Remover se ainda existir após a conta |
| Contas `admin` / `full` | Não tocar |
| Conta RO lab | **Intacta** — retenção deliberada; E3 **não** revoga RO |

## Proibido (reafirmação)

- Inferir remoção no box a partir de revoke OpenBao/PG.
- Usar NetOps / AWX / REST / API da plataforma para E3.
- Remover conta RO neste residual.
- Inventar verificação Winbox sem console nesta sessão.
- Versionar senha, token, dump, IP/FQDN de bancada, PEM ou saída bruta de console.

## Referências

- Encerramento plataforma: `docs/ops/evidence/piloto-routeros-encerramento-20260920.md`
- Plano: `docs/reports/2026-09-18-plano-encerramento-piloto-routeros.md` (fase E3 / D-B-10)
- Commit que marcou `pass` indevidamente: `93959ff` (`docs(b037): registrar E3 offline de revogação WRITE RouterOS`) — **retratado** por esta reconciliação

## Assinatura

- **Reconciliação:** agente em `lab-a` · **Data UTC:** 2026-09-21
- **Nota:** estado factual = `PENDING_OFFLINE`; `pass` anterior não tinha prova de remoção no equipamento.
