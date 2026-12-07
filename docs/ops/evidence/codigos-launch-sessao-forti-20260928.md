# Códigos de launch e sessão Forti única — 2026-09-28

Partida `05fa7e2`. Sem I/O live, sem banco persistente, sem leitura de segredo.

## Corrigido

O secret-bridge devolve `sem_permissao`, `credencial_inexistente`,
`credencial_revogada`, `credencial_de_outro_ambiente`, `cofre_indisponivel` e
`segredo_inexistente`. Execute e rollback reemitem esses códigos em HTTP 409.
Eles entram no enum v3, em `CODIGOS_HTTP_AUTOMACAO` e no mapa de mensagem.
A mensagem não contém valor de segredo.

O create Forti não recusava uma segunda sessão `ativa` no mesmo device.
O CML já recusava. A aplicação passa a responder 409
`f2_fortios_sessao_ativa_existente`. A migration `0056` cria o índice único
parcial, sem reescrever a 0053. O migrador efêmero aplicou o arquivo.

O marcador `netops-f2:` do simulador Forti cortava no ponto. `ab.cd` e `ab.ef`
viravam o mesmo token. O token agora aceita ponto e no máximo 64 caracteres,
como o certificado offline.

## Descartado de propósito

A transição CML consumida depois do restore, mesmo sem launch, é o critério
da spec 0049: uma ida que já restaurou RO não faz outro bind.
`inconsistente_bloqueado` continua o desfecho quando o restore falha.
O simulador IOS-XE e o RouterOS não passam a aplicar a política NetOps:
o guard da plataforma é que recusa; o modo `partial` existe para o pós-check
enxergar drift.

## Gates locais

Typecheck, lint, unit 1183, contract 340. Migração efêmera exit 0.
Pytest do ownership Forti: 1 passed.

Coverage em `.80` no tip `ddd8d85`: 248 arquivos passaram, 2 ignorados;
2493 testes passaram, 33 ignorados; statements 82,08%; `lib/automacao` 92,28%.
Sem falha de piso. Log `/tmp/netops-coverage-forti-sessao-20260928.log`.

E2E não rodou: não há componente de browser novo.
