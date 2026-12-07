# ADR-0020 — Allowlist de dispositivos em três camadas

**Status**: Aceita · **Data**: 2026-08-31 · **Escopo**: Incremento 2
**Origem**: decisão de produto aprovada em 2026-08-31; estende FR-040 (1A.1) e ADR-0018 (1B)

## Contexto

O Incremento 2 exige restringir **cadastro** e **conexão** a destinos autorizados por ambiente
(FR-024–FR-028, FR-018, SR-005).

O 1B entregou allowlist **estática de instalação** (`CONNECTOR_ALLOWLIST` + `connector-allowlist.conf`
no host) para conectores HTTPS. Isso **não substitui** a lista por tenant que a spec do Incremento 2
promete — as perguntas são diferentes:

| Camada | Pergunta |
|---|---|
| Host (firewall) | O pacote pode **sair** desta bridge para este CIDR/porta? |
| Tenant (`authorized_destination`) | Este **tenant** autorizou este destino para cadastro/conexão? |
| Fixação na conexão | O endereço **efetivamente usado** após resolução DNS ainda está coberto? |

## Decisão

Adotar **três camadas complementares**. Em conflito ou ambiguidade irresolvível: **negar por padrão**
e registrar conflito de política.

### Camada 1 — Firewall do host (existente, estendida)

- Arquivo: `deploy/host-firewall/connector-allowlist.conf` (renomear ou documentar também entradas de
  equipamento: SSH 22, HTTPS API por vendor).
- Formato: `destino <cidr> <porta>` e `dns <ip>`.
- Curinga `0.0.0.0/0` **recusado** na aplicação da política (ADR-0018).
- Política em `INPUT` e `DOCKER-USER` (ADR-0018).

### Camada 2 — `authorized_destination` por par organização+ambiente

- Entidade persistida sob RLS pelo par.
- Entradas: endereço individual, prefixo CIDR, nome de domínio (com curinga DNS conforme FR-024).
- Lista vazia = **nenhum** destino autorizado.
- Serviço de avaliação determinístico conforme contrato FR-040 / `allowlist-extension.md`:
  `covered` | `false` | `indeterminate`; desempate por especificidade; empate persistente → negar +
  `policy_conflict`.
- Permissão **`destination.manage`** (separada de `org.update` — mesma razão de `webhook.manage`).
- CRUD auditado com conteúdo anterior e novo (FR-027).

### Camada 3 — Fixação do endereço resolvido na conexão

- No cadastro: avaliar endereço **declarado**.
- Na validação: resolver DNS **uma vez**, fixar conjunto de IPs aprovados **antes** de conectar; se
  **qualquer** endereço resolvido estiver fora da camada 2, recusar com `alvo_fora_da_faixa` (FR-018).
- Falha de resolução → `indeterminate`, distinto de não coberto.
- A camada 1 deve ser mantida **coerente** com os destinos que a camada 2 autoriza — divergência
  aparece como conector/dispositivo `indisponivel` com causa operacional documentada.

### Relação com `CONNECTOR_ALLOWLIST` (1B)

Permanece para conectores Nautobot/Oxidized. Dispositivos usam camada 2 como fonte de verdade de
tenant; camada 1 é operacional no host. **Não unificar** as listas — unificar perguntas diferentes
produz política que ninguém consegue auditar.

## Consequências

- Migração `authorized_destination` + rotas `/api/authorized-destinations`.
- Testes: cobertura CIDR, DNS multi-A, empate, indeterminate, mutação desligada reprova.
- Runbook: operador mantém camada 1 alinhada quando camada 2 muda.
- B-019 (bridge de dados) permanece backlog separado; não misturar neste ADR.
