# Qualidade offline — 2026-09-28

Partida `b2d2b2f`. Sem I/O live, sem banco persistente, sem leitura de segredo.

## Corrigido com teste

- `withF2CmlIosxeWriteBindingAutorizado` não tinha teste direto (coverage do arquivo em 50% no gate anterior). Oito casos travam: sem sessão, WRITE em repouso, ciclo execute, mapeamento de WRITE persistente, restore que falha, erro do trabalho, os dois juntos, rollback após execução.
- Catálogo: `lab_only` e `active` fora de true/false devolvem `requisicao_malformada`.
- Saúde AWX pelo `fetch` real: HTTP 200 não coloca o token no resultado nem na auditoria; rede fora vira `indisponivel`.
- Intenção RouterOS: criar+remover é `bridge_vlan_ambigua`; interface tagged inválida não vira parâmetro.

## Sem lacuna que pedisse código novo

- Sessão F2 Forti expirada já é excluída no SELECT (`ends_at > agora`). O helper puro que distingue o código não é chamado pelas rotas; o caminho continua fail-closed como `f2_fortios_sessao_obrigatoria`.
- Migrations 0052/0053 já têm RLS, FORCE RLS e `REVOKE DELETE`.
- `hash_playbooks.sh --check` conferido nesta campanha.
- Skips de E2E AWX e de psql são condicionais de ambiente, não testes quebrados.

## EXTERNAL_DEFERRED

PENDING_RO_CREDENTIAL_RESEED, PENDING_SOD_EXECUTOR, janela live, PRECHECK_HOST_IDENTITY_DRIFT, T1407, B-037-E3, B-025, B-045c.

Sem spec nova: o comportamento já estava especificado em 0049 e no catálogo; faltava teste.

## Contrato

`bindWrite` CML pode devolver `plataforma_nao_iosxe` e `alvo_nao_laboratorio_cml_iosxe`, e o callback AWX devolve `canal_nao_autenticado`, `evento_malformado`, `identidade_recusada`, `claim_invalida` e `escopo_inexistente`. Esses códigos entram no enum v3 e em `CODIGOS_HTTP_AUTOMACAO`. As mensagens de UI dos dois códigos CML descrevem a regra.

Sessão Forti vencida continua fora do SELECT ativo e a execução não começa. O código HTTP permanece `f2_fortios_sessao_obrigatoria`. Dois E2E de rollback em `automacao-awx-lab-sc119.spec.ts` seguem com `test.skip(true)` e não foram ligados.

## Gates

Unit 1179, contract 339, trace 7, `hash_playbooks.sh --check` exit 0, worker gates exit 0. Coverage em `.80` no tip `4d698d3`: 247 arquivos passaram, 2 ignorados; 2487 testes passaram, 33 ignorados; statements 82,11%; `lib/automacao` 91,83%. Sem falha de piso. Log `/tmp/netops-coverage-qualidade-20260928.log`.

E2E não rodou: a mudança de UI é só o mapa de mensagem, sem componente nem rota nova.
