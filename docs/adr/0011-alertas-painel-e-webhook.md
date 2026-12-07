# ADR-0011 — Alertas por painel e webhook HTTPS

**Status**: Aceita · **Data**: 2026-08-27 · **Escopo**: Incremento 1A.2
**Origem**: decisão D2 do `research.md` do 1A.2, aprovada pelo responsável pelo produto em 2026-08-27

## Contexto

FR-043 exige alerta na **primeira ocorrência** de indisponibilidade da trilha, apontando um runbook. O
ADR-0008 estabeleceu por que isso importa: com falha fechada (FR-021, SR-006), a disponibilidade da
trilha é o **teto** da do plano de controle — se ela cai, tudo cai.

O requisito diz que a plataforma deve alertar. Não diz **para onde**. Sem essa definição, a tarefa não
teria critério de aceite verificável.

Há também uma restrição que a instalação impõe: o produto roda no ambiente do cliente, possivelmente
**sem saída para a internet**. Qualquer canal que dependa de serviço externo pode simplesmente não
existir na instalação.

## Opções consideradas

1. **Só painel** — o alerta aparece na interface e nada mais.
2. **Integração direta com ITSM, Slack, Teams, e-mail** — um conector por canal.
3. **E-mail via SMTP do cliente.**
4. **Painel mais webhook HTTPS** configurável por organização e ambiente.

## Decisão

Adotar a opção 4: **alerta visível no painel da plataforma E webhook HTTPS configurável por par
organização e ambiente**.

O painel é onde o alerta **nasce** — o operador não depende de canal externo para saber o que está
acontecendo. O webhook é como ele **sai**, para acordar quem não está olhando.

**Integrações diretas com ITSM, Slack, Teams, e-mail, WhatsApp e Telegram ficam fora deste
incremento.** Cada uma traz autenticação própria, formato próprio, limite de taxa próprio e modo de
falha próprio. Seis integrações imaturas valem menos que um webhook maduro — e o cliente que precisa de
Slack liga o webhook a um receptor de Slack.

### Allowlist de destino

O webhook é a **primeira saída de rede iniciada pela plataforma**, e isso merece ser dito em voz alta:
um webhook apontado para qualquer host é exfiltração com outro nome.

- O destino é declarado por par organização+ambiente, e validado contra uma **allowlist da instalação**
  antes de qualquer envio.
- **HTTPS obrigatório.** Um alerta em texto claro na rede do cliente diz a quem escuta qual componente
  caiu e quando.
- Destino fora da allowlist **não é enviado** — falha fechada, como o resto da plataforma.

### Política de tentativa

| Parâmetro | Valor inicial | Configurável |
|---|---|---|
| Timeout por tentativa | 5 s | sim, por endpoint |
| Tentativas | 5 | sim, por endpoint |
| Backoff | exponencial: 1 s, 2 s, 4 s, 8 s, 16 s | não |
| Desistência | após a 5ª falha, estado `desistiu` | — |

Desistir **não apaga o alerta**: ele permanece no painel, com o estado de entrega dizendo que não saiu.
Quem investiga um alerta perdido precisa distinguir "não houve alerta" de "houve e não chegou".

### O que é sanitizado

O payload carrega **metadado de alerta**: componente, severidade, estado, momento da primeira
ocorrência, escopo e referência ao runbook. Passa pela **mesma redação por lista de permissão** que a
trilha usa (FR-013 do 1A.1) — campo não declarado não é enviado.

Nunca carrega: conteúdo de registro de auditoria, valor de segredo, identificador de credencial,
mensagem crua de erro de banco ou de cofre.

`error_kind` no estado de entrega é **categoria** (`timeout`, `rede`, `tls`, `recusado`), nunca o texto
do erro: a mensagem de um destino externo pode conter o que esse destino resolveu ecoar, e isso não
entra no nosso armazenamento.

### Isolamento entre tenants

`webhook_endpoint` fica **sob RLS** pelo par organização+ambiente, como toda entidade de tenant. O
alerta da organização A não alcança o endpoint da organização B — e a garantia é da política do banco,
não de um `where` na aplicação.

Alerta de **escopo de sistema** — indisponibilidade da trilha inteira, por exemplo — não tem
organização, e por isso não sai por webhook de tenant nenhum. Ele aparece no painel administrativo. Um
alerta de sistema entregue ao endpoint de um cliente contaria a ele sobre a infraestrutura que serve
os outros.

### Assinatura

O corpo é assinado com um segredo por endpoint, guardado no cofre e referenciado por `secret_ref` —
nunca no banco. O receptor verifica a assinatura para saber que o alerta veio da plataforma. Trocar o
segredo é rotação, como toda credencial (SR-007 do 1A.1).

## Trade-offs e impacto

**Segurança**: introduz saída de rede onde não havia nenhuma. Mitigado por allowlist, HTTPS
obrigatório, payload sanitizado e assinatura. O risco residual é real e nomeado: um endpoint
comprometido na allowlist recebe metadados de alerta — que dizem *que* um componente caiu, não o que
havia nele.

**Desempenho**: o envio é assíncrono e não bloqueia a detecção. Um webhook lento nunca atrasa o alerta
no painel.

**Escalabilidade**: com um alerta por ocorrência e desduplicação por componente enquanto o estado
permanece `aberto`, o volume é baixo por construção. Um componente que oscila não gera um alerta por
oscilação — gera um, que muda de estado.

**Operação**: o cliente precisa expor um receptor de webhook e mantê-lo. Em troca, escolhe o canal:
ligando o webhook a um receptor de Slack, de ITSM ou de plantão, sem que a plataforma precise conhecer
nenhum deles.

## Consequências

- Três entidades novas: `webhook_endpoint`, `alert` e `webhook_delivery` (ver `data-model.md` do
  1A.2).
- **O alerta de indisponibilidade da trilha não pode depender da trilha** — seria circular. `alert` é
  tabela própria, e o evento de auditoria correspondente entra quando a trilha voltar, com a lacuna de
  tempo evidente, como pede o Edge Case da spec.
- Uma tela nova, `(org)/alertas`, com estado de entrega consultável.
- A allowlist de destino é configuração de **instalação**, não de tenant: um cliente não escolhe
  sozinho para onde a plataforma pode falar.
- Quando ITSM, Slack ou Teams entrarem, entram como **receptores do webhook** ou como novo ADR — não
  como código espalhado pela plataforma.
