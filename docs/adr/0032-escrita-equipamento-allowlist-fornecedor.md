# ADR-0032 — Escrita em equipamento via allowlist e limites por fornecedor

**Status**: ✅ APROVADO — PM Ricardo, 2026-09-11
**Data de proposta**: 2026-09-11 · **Data de aprovação**: 2026-09-11
**Escopo**: Incremento 5 / Corte B
**Origem**: spec `0043-automacao-governada-corte-b`; ADR-0020; ADR-0016; Constitution I

---

## Contexto

ADR-0020 define três camadas para **chegar** ao destino: firewall do host, `authorized_destination`
por par org+ambiente, fixação do endereço resolvido. Isso não responde “**qual classe de escrita**
este fornecedor pode sofrer”.

O PRD §5 distingue leitura e escrita e exige catálogo com plataformas suportadas. Sem limite por
fornecedor, um playbook tipado `acl` em `cisco_ios` poderia ser apontado a um Juniper, ou uma classe
`routing` sairia sem linha de política.

Credencial: Constitution I proíbe valor de segredo fora do cofre. AWX costuma ter credential store
próprio — segundo cofre, fora da trilha NetOps.

Opções de caminho de escrita:

**Opção A — Deny-by-default por fornecedor + classe**, sobre as três camadas ADR-0020:
- `automation_vendor_write_limit`: ausência de linha = negado; empate = `policy_conflict`.
- Playbook só executa se `platforms` ∩ dispositivo ∩ limite `allowed=true`.
- Credencial: OpenBao SoT; secret-bridge na web no launch (ADR-0016); AWX não acumula senha permanente
  (D-5-B-10).

**Opção B — Só as três camadas de destino**:
- Quem alcança o IP escreve qualquer classe.

**Opção C — Credenciais só no AWX**:
- Segundo cofre; trilha NetOps não vê rotação; colide com “aplicação não lê segredo” se a web
  ainda assim precisar lançar jobs.

---

## Decisão

Adotar **Opção A**, com D-5-B-06 (lista fechada de vendors/classes) e D-5-B-10 (launch via OpenBao).

Regras:

1. Camadas ADR-0020 continuam obrigatórias no pré-check (FR-094). Falha → `alvo_fora_da_faixa`.
2. Camada 4 (este corte): limite por `vendor` + `command_class`. Lista vazia = nenhuma escrita.
3. Ambiguidade → negar + `policy_conflict` (mesmo desempate ADR-0020).
4. Escrita **somente** AWX + playbook catalogado (ADR-0029). Worker não escreve (ADR-0030).
5. Valor de segredo: memória no launch; MUST NOT log, resposta, trilha, extra_vars persistidos.
6. Curinga de destino `0.0.0.0/0` permanece recusado (ADR-0018/0020).
7. Sem IPs de laboratório ou segredos neste ADR.

---

## Decisões PM vinculadas (aprovadas 2026-09-11)

| ID | Tema | Decisão |
|----|------|---------|
| D-5-B-06 | Fornecedores e classes do Corte B | Piloto: `cisco_ios_xe`+`vlan`; `fortios`+`firewall_policy` |
| D-5-B-10 | OpenBao+bridge vs cofre AWX | **A** — OpenBao + secret-bridge no launch |
| D-5-B-07 | Checagens extra em risco alto | **A** — playbook + allowlist + backup recente |

---

## Opções consideradas

| Opção | Vantagem | Desvantagem |
|-------|----------|-------------|
| A — Allowlist destino + limite fornecedor + OpenBao (**proposta**) | Deny-by-default auditável | Catálogo e limites a manter |
| B — Só destino | Menos tabelas | Classe/fornecedor sem política |
| C — Cofre no AWX | Operação familiar a quem já usa AWX | Segundo cofre; foge Constitution I |

---

## Consequências (se aprovado)

- Tabela `automation_vendor_write_limit` com RLS.
- Rotas `/api/automacao/limites-escrita` e célula `automation.vendor_limit.*`.
- Pré-check obrigatório antes do cliente AWX.
- Extensão da allowlist de host (camada 1) para portas de API de equipamento permanece runbook de
  operador — não unificar listas (ADR-0020).

---

## Rastreabilidade

- Spec `0043-automacao-governada-corte-b/spec.md` — FR-094, FR-097, SR-095, US8
- ADR-0020 (três camadas de destino)
- ADR-0016 (secret-bridge)
- ADR-0010 / ADR-0030 (worker sem cofre)
- ADR-0028 (plano aprovado como pré-condição)
- ADR-0029 (AWX)
- ADR-0008 (fail-closed)
- Constitution Princípios I, II, V
- PRD §5, §9
