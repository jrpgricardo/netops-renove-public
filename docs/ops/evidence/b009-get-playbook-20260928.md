# B-009 — GET de playbook do catálogo — 2026-09-28

Partida `4623dd8`. Sem I/O live, sem banco persistente, sem leitura de segredo.

## Lacuna

O contrato v2 publica `GET /api/automacao/catalogo/playbooks/{id}`
(`operationId: getPlaybook`, permissão `automation.catalog.read`).
O arquivo `apps/web/app/api/automacao/catalogo/playbooks/[id]/route.ts` não existia.
A lista e as rotas de alinhamento/homologação existiam.

## Correção

Leitura no par ativo via RLS. Ausência vira 404 `playbook_nao_catalogado`.
UUID inválido vira 400 `requisicao_malformada`. A resposta não inclui
`awx_job_template_id`. O contrato v2 documenta o 400.

O teste `openapi-route-parity.spec.ts` exige `route.ts` para cada caminho
`/api` dos dez contratos publicados. Isolamento: a organização A lê o
próprio playbook e recebe 404 no identificador de B.

## Gates locais

Typecheck, lint, unit 1180, contract 340, trace 7, `hash_playbooks.sh --check`
exit 0, worker gates exit 0 (global 94,31%; connectors 91%; devices 95%).
Integração do arquivo de isolamento AWX: 25 testes, exit 0.

Coverage em `.80` no tip `4178e1f`: 248 arquivos passaram, 2 ignorados;
2490 testes passaram, 33 ignorados; statements 81,93%; `lib/automacao` 91,84%;
`lib/db` 94,28%. Sem falha de piso. Log `/tmp/netops-coverage-b009-20260928.log`.

E2E não se aplica: não há componente de browser novo.
