# ADR-0015 — Agendamento por lease no PostgreSQL

**Status**: Aceita · **Data**: 2026-08-29 · **Escopo**: Incremento 1A.2, item B-015
**Origem**: lacuna registrada ao entregar a US3, decidida pelo responsável pelo produto em 2026-08-29

## Contexto

A US3 entregou duas rotinas que precisam rodar sozinhas e não rodam:

- **`drenarAlertas`** leva à trilha os alertas emitidos enquanto ela estava indisponível. É
  idempotente, tem teste, e ninguém a chama fora deles.
- **`entregarAlerta`** faz **uma** tentativa por chamada, de propósito: o backoff da ADR-0011 chega a
  16 segundos, e segurar uma transação de banco por esse tempo é pior do que qualquer coisa que a
  retentativa resolve. Quem deveria reagendar pelo `next_attempt_at` também não existe.

A instalação pode ter mais de uma instância da aplicação. Sem coordenação, todas fariam o mesmo
trabalho: a trilha sobreviveria — a idempotência de `event_id` a protege —, mas o custo e o log não.
E há o modo de falha que importa mais: a instância que toma o trabalho e **morre no meio**.

## Opções consideradas

1. **`setInterval` no processo, sem coordenação.**
2. **Advisory lock do PostgreSQL** (`pg_try_advisory_lock`).
3. **Tabela de lease no PostgreSQL**, com `SELECT ... FOR UPDATE SKIP LOCKED`.
4. **Disparo externo** — `systemd timer` ou cron chamando uma rota interna.
5. **Fila dedicada** (Redis), com reentrega e agendamento nativos.

## Decisão

Adotar a opção 3: **tabela `scheduled_job` com lease**.

O trabalho é tomado com `SELECT ... FOR UPDATE SKIP LOCKED` e marcado com `locked_until` e
`locked_by`. Enquanto o trabalho corre, o lease é **renovado**; ao terminar, é liberado com o próximo
`next_run_at`.

### Por que o lease, e não o lock de sessão

**Queda de processo se resolve sozinha.** O lease vence e outra instância assume, sem intervenção
manual. O advisory lock também morre com a conexão, mas não deixa rastro: não dá para consultar o que
rodou, quando, nem por que atrasou. História é exatamente o que se procura quando a drenagem atrasa,
e um mecanismo que a descarta obriga a investigação a começar do zero.

`SKIP LOCKED` e não `NOWAIT`: a segunda instância deve **seguir para o próximo trabalho**, não
falhar. Falhar transformaria concorrência normal em erro registrado, e o log ensinaria a ignorar
erros.

### Por que não os outros

**Sem coordenação** perde a garantia sob a única condição em que ela importa — concorrência. É o
mesmo raciocínio da ADR-0006 sobre `jti` em memória de processo.

**Disparo externo** dá execução única por construção, mas cria configuração fora do Compose que a
instalação precisa manter. Esquecer de instalá-la deixa a drenagem parada **em silêncio**, e o
sintoma aparece semanas depois como uma lacuna na trilha que ninguém sabe explicar.

**Redis** foi **adiado para o Incremento 2** pela ADR-0006, justamente para não pagar um quinto
componente na instalação do cliente antes de haver execução a proteger. Trazê-lo agora para agendar
duas rotinas contradiz aquela decisão sem que nada tenha mudado nas premissas dela.

## Parâmetros

| Parâmetro | Valor | Por quê |
|---|---|---|
| Intervalo do laço | **30 s** | mesma ordem da sondagem de saúde; drenagem não é caminho quente |
| Jitter | **±20% aleatório** | sem ele, N instâncias acordam juntas e disputam o mesmo lease a cada ciclo |
| Duração do lease | **120 s** | maior que o intervalo, com folga para um lote lento |
| Renovação | a cada **30 s** de trabalho | trabalho longo não pode perder o lease e ver outra instância assumir enquanto ainda corre |
| Falhas consecutivas para alertar | **3** | uma falha é transitório; três seguidas são sintoma |

O lease **precisa** durar mais que o intervalo. Se durasse menos, a instância seguinte assumiria o
trabalho enquanto a primeira ainda o executa — exatamente a duplicação que o mecanismo existe para
impedir.

## Consequências

- Uma entidade nova: `scheduled_job` (ver `data-model.md`), **fora da RLS** porque é estado da
  instalação, e com apenas `SELECT` e `UPDATE` para o papel da aplicação. Nenhuma rota de usuário a
  alcança.
- O laço vive no processo da aplicação e sobe junto de `startHealthProbe`, com desligamento limpo.
- **Falha repetida vira alerta**, pelo caminho que a US3 já entregou (`emitirAlerta`, escopo de
  sistema) — e o alerta não pode duplicar por causa da desduplicação por componente enquanto o
  estado permanece `aberto`.
- Toda instância acorda a cada 30 s para descobrir, quase sempre, que não há trabalho. Com poucas
  instâncias é ruído desprezível; se algum dia deixar de ser, o intervalo é parâmetro.

## O que esta decisão NÃO resolve

Execução distribuída de verdade — várias instâncias trabalhando **em paralelo** no mesmo backlog.
Aqui uma instância trabalha por vez, por rotina. Para as duas rotinas do 1A.2 isso é suficiente e
sobra; quando a execução contra equipamento chegar (Incremento 2), o volume muda de natureza e a
decisão precisa ser revisitada — provavelmente junto da que a ADR-0006 adiou.
