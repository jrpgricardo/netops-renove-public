# Feature Specification: Certificação offline F2 Forti Address Object

**Status**: especificação do incremento 0048  
**Data**: 2026-09-27  
**Gate de código**: ciclo simulado PREPARED → PASS/ABORTED  
**Fora deste incremento**: I/O na appliance `.86`, policy, NAT, rota, interface, VDOM real, usuário, certificado, firmware, T1407

## Objetivo

Certificar, por código e simulador local, o ciclo F2 de Address Object:

create convergente → pós-check RO presente → rollback → pós-check RO ausente → cleanup zerado → `F2_PASS`, ou `F2_ABORTED` com causa factual.

A certificação recusa fonte que não seja `simulador`. Não declara sessão live, binding WRITE live nem allowlist live.

## Requisitos verificáveis

1. HTTP 200 com corpo ausente ou não-objeto é `malformed` e não conta como mutação aplicada.
2. O simulador em modo `malformed` responde corpo não-JSON e não persiste o objeto.
3. O simulador em modo `disconnect` corta a conexão e não persiste o objeto.
4. O simulador em modo `delete_error_absent` responde 500 no DELETE e o GET seguinte é 404.
5. `F2_PASS` exige create ok, pós-check presente, pós-check de rollback ausente e cleanup ok.
6. DELETE com erro HTTP e pós-check ausente pode ser `F2_PASS`, com motivo `delete_http_erro_pos_condicao_ausente`.
7. Prefixo diferente de `netops-lab-`, correlação inválida, sessão expirada, create falho, pós-check presente inválido, objeto ainda presente após rollback ou cleanup incompleto produzem `F2_ABORTED`.
8. Nenhuma rota nova executa o ciclo na appliance.

## EXTERNAL_DEFERRED

Permanecem fora e não são tarefas deste incremento:

- `PENDING_RO_CREDENTIAL_RESEED`
- `PENDING_SOD_EXECUTOR`
- janela live expirada
- `PRECHECK_HOST_IDENTITY_DRIFT`
- T1407
- B-037-E3, B-025, B-045c `DEFERRED_SCOPE`

## Matriz

| Item | Estado |
|---|---|
| Classificador 200 sem corpo | NOW neste incremento |
| Modos malformed, disconnect, delete_error_absent | NOW neste incremento |
| Certificação pura do ciclo | NOW neste incremento |
| T1407 e gates humanos live | EXTERNAL_DEFERRED |
