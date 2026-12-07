# ADR-0021 — Classificação dos estados de validação de dispositivo

**Status**: Aceita · **Data**: 2026-08-31 · **Escopo**: Incremento 2
**Origem**: FR-013, SC-002, SC-006; mesma família de ADR-0017 (conectores 1B)

## Contexto

O Incremento 2 exige **onze categorias** distintas de desfecho (FR-013). O 1B fixou precedência TLS >
tempo limite para conectores HTTPS (ADR-0017). Dispositivos multivendor (SSH + API) herdam o princípio
e acrescentam categorias que conectores não tinham.

## Decisão

### Categorias de veredito (domínio fechado)

| Código | Rótulo operador | Quando |
|---|---|---|
| `success` | Validado | Todas as etapas de FR-012 passaram |
| `target_out_of_range` | Fora da faixa autorizada | Allowlist camada 2 ou 3 negou |
| `unreachable` | Inalcançável | TCP/rede falhou antes de TLS/auth |
| `protocol_unavailable` | Protocolo indisponível | Porta fechada, sessões esgotadas |
| `tls_or_cert_error` | Erro de TLS/certificado | Handshake ou cert do **equipamento** inválido |
| `auth_failure` | Falha de autenticação | Credencial rejeitada; mensagem uniforme |
| `insufficient_authorization` | Autorização insuficiente | Autenticou, leitura negada |
| `method_incompatible` | Método incompatível | ex.: token API em plataforma só SSH |
| `credential_version_unavailable` | Versão de credencial indisponível | Versão pedida não existe no cofre |
| `host_identity_untrusted` | Identidade do equipamento não confiável | Hostkey/cert mudou desde último sucesso |
| `timeout` | Tempo limite | Excedeu limite após etapas anteriores |

### Precedência (primeira falha vence)

1. Allowlist declarada/resolvida
2. Alcançabilidade TCP
3. Protocolo disponível
4. **TLS/certificado do equipamento** — prevalece sobre tempo limite se falha no handshake
5. Autenticação
6. Autorização de leitura
7. Compatibilidade método/plataforma
8. Tempo limite global da operação

`tls_or_cert_error` **nunca** mapeia para `unreachable` (SR-003, SC-006).

`host_identity_untrusted` é distinto de `tls_or_cert_error`: o segundo é certificado inválido/expirado
no handshake; o primeiro é mudança de identidade **desde a última validação bem-sucedida** registrada.

### Estados de ciclo de vida do dispositivo (distintos do veredito)

| Estado | Significado UX |
|---|---|
| `not_validated` | Nunca houve validação bem-sucedida |
| `validation_required` | Houve veredito válido, mas credencial rotacionou/revogou, vínculo mudou ou frescor expirou |
| `validating` | Job em andamento |
| `validated` | Último veredito `success` na versão corrente da credencial e dentro do frescor |
| `stale` | Último sucesso existe mas excedeu `freshness_limit_hours` |

Rótulos e ações sugeridas **diferentes** entre `not_validated` e `validation_required` (decisão de
produto aprovada).

### Recuperação de validação órfã

Se o processo cair com dispositivo em `validating` além de 2× o tempo limite configurado: transição
para estado anterior (`not_validated` ou `validation_required`), tentativa registrada como
`interrupted`, sem nova sessão no equipamento.

## Consequências

- `validation_attempt.verdict` e `device.validation_state` como enums/check no banco.
- Parsers e classificador no worker espelham ADR-0017.
- Simuladores Compose cobrem as onze categorias; SC-004 continua exigindo equipamento real.
