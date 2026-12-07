# ADR-0009 — Ação `user.read` na matriz de permissão

**Status**: Aceita · **Data**: 2026-08-27 · **Escopo**: Incremento 1A.1
**Origem**: divergência D1, levantada na implementação da Fase 3 (US1) e aprovada pelo responsável
pelo produto em 2026-08-27

## Contexto

O contrato de produto `product-api-v1.yaml` publica `GET /api/users` — "lista usuários da organização
ativa". A matriz de permissão, porém, não declarava nenhuma ação de leitura de usuários: existiam
`user.create` e `user.deactivate`, ambas restritas a `admin_plataforma`, e mais nada.

Como o motor de RBAC **nega por padrão** (Princípio III, FR-009), uma ação ausente da matriz é negada
para todos os perfis. O efeito prático era um endpoint publicado e inalcançável: qualquer chamada
receberia 403, para qualquer perfil, inclusive o administrador.

A divergência só apareceu na implementação porque o gate de rastreabilidade compara requisitos e
tarefas, não contrato de API e matriz de permissão. Uma rota publicada sem célula correspondente na
matriz passa pelos dois artefatos sem contradição aparente.

## Opções consideradas

1. **Autorizar a listagem por uma ação de escrita já existente** (`user.create` ou
   `membership.assign`). Não exige mudar contrato nenhum, mas passa a governar uma leitura por uma
   permissão de escrita: quem puder ler passa a poder criar, e a matriz deixa de descrever o que
   realmente autoriza o quê.
2. **Remover `GET /api/users` do contrato do incremento.** Mantém a matriz intacta, mas tira do
   administrador a única forma de ver quem tem perfil onde — informação necessária justamente para
   operar FR-008 e FR-011 com segurança.
3. **Declarar `user.read` na matriz**, com os perfis mínimos que precisam da informação.

## Decisão

Adotar a opção 3. A ação `user.read` passa a existir em `contracts/rbac-matrix.md` e em
`packages/contracts/index.ts`, autorizada a **`admin_plataforma` e `gestor`** — os dois perfis que
respondem por composição de equipe e por conformidade. Engenheiro, Analista NOC e Leitor não a
recebem: nenhum fluxo operacional deles depende de saber quem mais tem acesso, e a lista de pessoas
com perfil em um tenant é, ela própria, informação de segurança.

`user.read` é ação de **leitura sem efeito**: não declara campos em `ALLOWED_FIELDS` e não gera evento
de auditoria por si, seguindo o mesmo tratamento de `environment.read`, `unit.read` e `credential.read`
(o teste de contrato T058 foi ajustado para incluí-la nesse conjunto).

A projeção do endpoint não devolve, em nenhuma hipótese, `password_hash` — SR-012 é verificado por
teste dedicado que falha o build se qualquer módulo fora de `lib/auth` projetar a coluna.

## Trade-offs e impacto

- **Segurança**: amplia superfície de leitura em um perfil (Gestor) que antes não enxergava a lista de
  usuários. Em troca, elimina o pior desfecho da alternativa 1 — governar leitura por permissão de
  escrita, que concederia criação a quem só precisava listar. A negativa continua registrada como
  `authz.denied` para os três perfis que não recebem a ação.
- **Desempenho**: nenhum. A consulta já era escopada por RLS sobre o par organização+ambiente.
- **Escalabilidade**: nenhuma.
- **Operação**: o administrador passa a conseguir auditar visualmente perfis por ambiente antes de
  atribuir ou revogar — pré-condição prática de FR-011, que recusa deixar a organização sem
  administrador.

## Compatibilidade

Trata-se de **adição**, não de quebra: nenhum consumidor dependia de `user.read`, e nenhuma célula
existente da matriz foi alterada. Não há nota de migração. Clientes que não conhecem a ação seguem
funcionando sem mudança.

## Consequências

- A matriz de permissão passa a ser verificada contra as rotas publicadas na revisão de contrato. A
  lacuna que originou este ADR não é detectável pelos gates atuais, e o custo de encontrá-la só na
  implementação foi real.
- Fica registrado que **rota publicada sem célula na matriz é rota morta**, por consequência direta do
  negado-por-padrão. Isso vale como critério de revisão para os próximos incrementos.
