# Instruções permanentes — Plataforma NetOps Multivendor com IA

Este arquivo vale para todo trabalho neste repositório. As regras abaixo já foram aprovadas pelo
responsável pelo produto e não são renegociáveis caso a caso: quando uma delas conflitar com o que
parece mais rápido, ela prevalece.

## Fontes de verdade

Em conflito, a ordem de precedência é:

1. **`.specify/memory/constitution.md`** — princípios permanentes. Violação sem ADR aprovado bloqueia
   a integração.
2. **`docs/product/PRD-NetOps-MVP.md`** — referência estratégica. **Não alterar sem solicitação
   explícita do responsável pelo produto.**
3. **`specs/<incremento>/spec.md`, `plan.md`, `tasks.md`** — o incremento corrente.
4. **`specs/<incremento>/contracts/`** — contratos de API e matriz de permissão.
5. **`docs/adr/`** — decisões arquiteturais.

Uma rota publicada no contrato sem célula na matriz de permissão é rota morta: o RBAC nega por padrão.
Verificar os dois artefatos juntos.

## Autonomia por Subfase

- Trabalhar em uma **subfase ou conjunto de tarefas** alinhado a specs/ADRs e à
  **Política de Autonomia de Laboratório** (abaixo).
- Executar **correções técnicas locais** coerentes com specs e ADRs aprovados **sem pedir
  confirmação individual**. Ajuste de caminho errado no planejamento, defeito de teste próprio,
  quebra que o gate aponta e cuja causa é inequívoca: corrigir e relatar, não perguntar.
- Em **laboratório declarado**, executar desenvolvimento, testes, integrações e escrita
  controlada **sem aprovações PM repetitivas** — ver **Autonomia de Laboratório**.
- Executar os testes, corrigir falhas inequívocas de implementação, atualizar rastreabilidade e
  apresentar **um único relatório final por subfase**.
- **Nunca declarar tarefa concluída sem evidência real**: arquivos no disco, `git diff` e os
  comandos efetivamente executados, com a saída. Ler configuração não é executar; "deveria
  funcionar" não é evidência.

## Autonomia de Laboratório

**Autorizado pela Política de Autonomia de Laboratório**, desde que o alvo esteja **declarado
como laboratório** e os **guardas técnicos** abaixo sejam respeitados. Elimina aprovações
repetitivas de “aguardar PM” para desenvolvimento, testes, integrações e escrita controlada em
labs próprios da Renove.

### Ambientes de laboratório autorizados

| Alvo | Nota |
|------|------|
| RB5009 de laboratório | Bancada lab RouterOS (não produção) |
| `lab-a` `.82` | Desenvolvimento principal |
| `netops-integration` `.80` | Integração / Testcontainers / coverage |
| `netops-e2e-lab` `.81` | AWX Lab, simuladores, E2E |
| `lab-b` `.83` | Segunda trilha independente |
| `netops-services` `.84` | Só se **explicitamente** marcado demo/lab na tarefa |
| Cisco CML `.85` | Lab CML |
| FortiGate-VM `.86` | Appliance FortiOS lab (não Ubuntu) |
| Simuladores, AWX Lab, Compose, Testcontainers, bancos isolados | Isolados da produção |

### Autonomia do agente nestes ambientes

Sem pedido de autorização PM caso a caso, o agente **pode**:

- criar/alterar credenciais RO/WRITE de **laboratório** via fluxo seguro (OpenBao/UI; sem
  versionar segredo);
- cadastrar dispositivos lab;
- aplicar allowlists/firewall **temporários** e removê-los automaticamente (trap);
- criar sessões de escrita server-side (ex.: SC-134);
- executar AWX/playbooks **homologados**;
- criar VLANs lab (faixa homologada), regras de teste e rollbacks catalogados;
- executar validações, migrações, Compose e testes;
- criar backups de laboratório (offline/sanitizados — sem dump no git);
- realizar 3+1, E2E, pós-checks, rollback e evidências sanitizadas;
- **criar commits** após gates verdes, salvo quando o PM pedir revisão manual antes do commit.

**SC-134** na RB5009 de laboratório é **executável** sob esta política quando os guardas técnicos
estiverem verdes: WRITE separada, allowlists temporárias `.82`+`.81`, sessão server-side,
playbook HW homologado, pré/pós-check, 3+1, evidência sanitizada e cleanup automático.

### Guardas obrigatórios (mesmo em laboratório)

- Nunca expor ou versionar senhas, tokens, chaves, `.env`, certificados ou dumps.
- Nunca usar produção, clientes, redes produtivas ou equipamentos **não** declarados como lab.
- Manter allowlist mínima, RBAC, auditoria fail-closed, pré-check, pós-check, host identity e
  rollback.
- Nunca CIDR amplo, `0.0.0.0/0`, SSH/Winbox/HTTP quando HTTPS específico for suficiente.
- Cleanup automático de firewall/allowlists temporárias (sucesso, falha e interrupt).
- Documentar ações, evidências e mudanças (stubs sanitizados).

### Paradas obrigatórias (fora da autonomia de lab)

Pausar e pedir decisão **somente** para:

- produção ou rede de cliente;
- exposição pública / Internet;
- apagar/recriar volumes ou bancos **persistentes**;
- `prune`, `git reset --hard`, `git clean`, `docker compose down -v`, reboot de host/VM;
- uso ou revelação de segredos (colar valor, versionar, ler fora das pontes ADR);
- mudança de escopo para além de laboratório;
- ampliar/alterar **ADR, contrato, spec ou modelo de dados** de forma material **fora** do
  incremento lab já aprovado;
- adicionar **dependência relevante** (serviço/runtime/banco novo) não prevista no incremento;
- **merge ou push** — nunca automáticos; commit local após gates verdes é permitido sob esta
  política, salvo pedido de revisão manual;
- prosseguir quando **gates não puderem ser executados** ou houver falha sem correção inequívoca.

Não avançar de fase de produto automaticamente. Lacuna encontrada e não resolvida vai para
`docs/backlog.md` com origem, razão do adiamento e o que precisa acompanhar a entrega.

## Ações destrutivas

Estas exigem **confirmação explícita**, sempre, e a lista é nomeada de propósito: uma regra que
depende de quem lê classificar o comando sozinho falha exatamente sob pressa. Foi o que aconteceu em
2026-08-29 (`docs/incidents/2026-08-29-prune-nao-autorizado.md`).

- `docker system prune`, `docker volume prune`, `docker image prune`, `docker builder prune`,
  `docker container prune` — **qualquer `prune`, em qualquer escopo**, com ou sem `-a` e `--volumes`;
- `docker volume rm`, `docker rm`, `docker rmi`, `docker compose down -v`;
- remover, truncar ou recriar diretório de dados, volume, banco, esquema ou tabela;
- `rm -rf` fora do diretório de trabalho temporário da sessão;
- `git reset --hard`, `git clean`, `git push --force`, reescrita de histórico;
- desligar, reiniciar ou reprovisionar a VM de validação.

**Nenhuma delas é justificada por gate bloqueado.** Um gate que não roda é um resultado a relatar;
não é autorização para limpar o ambiente.

### Disco cheio (`ENOSPC`) — protocolo

`ENOSPC` **não** é sinal para limpar. É sinal para **parar e apresentar**:

1. **Diagnóstico**: `df -h`, uso por diretório e `docker system df` — o que ocupa, e quanto.
2. **Impacto**: o que está bloqueado agora e o que continua funcionando.
3. **Opções**, da mais conservadora à mais agressiva, dizendo o que cada uma **destrói** e o que
   preserva. `docker image prune -f` e `docker builder prune -f` costumam resolver o acúmulo de
   camadas de build da suíte de integração sem tocar em volume nenhum; `--volumes` é outra
   categoria e precisa de autorização que o nomeie.

A VM de validação **não é descartável**: ela carrega o Compose que sustenta a validação ponta a ponta
de mTLS, a PKI da instalação e o banco com as migrações aplicadas. Tratar o ambiente como efêmero
porque o comando é rotineiro em outros contextos é o erro que este protocolo existe para impedir.

## Relatórios

Ao final de cada subfase, apresentar **apenas**:

- tarefas concluídas;
- arquivos alterados e `git diff --stat`;
- gates executados e resultado;
- cobertura;
- decisões tomadas dentro da autonomia;
- divergências, riscos e itens pendentes;
- sugestão de commit.

Não repetir explicações intermediárias, exceto quando houver **bloqueador**.

Reportar o que aconteceu, não o que se esperava que acontecesse. Teste que falhou, gate que não rodou,
requisito coberto por caminho diferente do planejado — tudo entra. Divergência silenciosa custa mais
caro depois do que a conversa que ela evita agora.

## Segurança

**Segredos**

- Senha, token, chave, certificado e `.env` **nunca** são expostos nem versionados. Segredo vive
  apenas no cofre — nunca em texto claro no banco, no repositório, em log, em tela, em resposta de
  API, em mensagem de erro, em exportação nem como contexto para assistente de IA.
- A aplicação **não tem caminho geral de leitura de valor de segredo.** Não criar função de leitura
  — nem privada, nem comentada, nem "para uso futuro" — salvo **exceção aprovada por ADR**, como o
  secret-bridge de conectores, dispositivos e launch AWX. Cada exceção é **única, nomeada, auditada,
  em memória** e **não devolve o valor** em logs, respostas, banco ou fila. Trocar segredo é
  rotação, nunca leitura fora dessas pontes.
- **Nunca usar segredo real em teste**; gerar valores efêmeros em execução
  (`apps/web/tests/support/secrets.ts`). Não adicionar exceção à varredura de segredos: enfraquecer o
  gate para sempre em troca de conveniência agora é troca ruim.
- Mensagem de erro descreve a **regra**, nunca o valor recebido.
- Revogação de credencial é irreversível, exige confirmação explícita e advertida, e destrói todas as
  versões no cofre. Não existe reativação.

**Auditoria — falha fechada**

- Operações críticas **falham fechadas se a auditoria não puder ser persistida**. O registro é gravado
  na **mesma transação** da operação; falha ao gravar reverte a operação inteira. Não adotar modelo de
  melhor esforço.
- `recordAudit` recebe a transação, nunca um pool.
- A trilha é **somente-adição**. Nenhum caminho de aplicação edita ou remove registro, para nenhum
  perfil. Descarte por retenção é processo administrativo, sob papel separado, fora da aplicação.
- Mascaramento por **lista de permissão por ação**: campo não declarado não chega à trilha. Esquecer
  de declarar omite, nunca vaza.
- Negativa de autorização é evento de segurança e precisa **sobreviver à resposta**: devolver a
  recusa, não lançar exceção, senão o rollback leva o registro junto.

**Isolamento por organização e ambiente**

- Toda entidade persistida carrega organização e ambiente. O escopo é o **par**, não só a organização.
- O isolamento é imposto por **RLS no banco**, não por `where` na aplicação: filtro esquecido devolve
  conjunto vazio em vez de vazar.
- O papel da aplicação **não tem `BYPASSRLS`** e não tem `UPDATE`/`DELETE` na trilha.
- Escopo fixado com `set_config(..., true)`: vale só na transação, nunca vaza para a requisição
  seguinte da mesma conexão do pool.
- Perfil, estado da organização e restrição por unidade vêm **do banco a cada requisição**. Nada de
  perfil vindo de cookie ou cache.
- Toda feature que lê ou grava exige **teste de isolamento** provando que a organização A não enxerga
  nem age sobre dados da B — por identificador direto, busca, filtro, contagem e exportação.
- Operação sobre ambiente que não o ativo é recusada com código próprio, nunca como erro interno.

**Fronteira do worker**

- O **worker não acessa PostgreSQL nem OpenBao**. Sem driver, sem token, sem variável, sem rota.
- Ele valida a cadeia mTLS e a claim interna assinada; nunca aceita `org_id` ou permissão vindos
  soltos no corpo.

**Validação**

- **Nunca assumir que uma configuração funciona.** Validar no ambiente apropriado, com o comando
  executado e a saída registrada. Uma garantia que nunca rodou onde vale é uma afirmação.

## Ambientes

- **Mac local**: planejamento, código, testes de unidade e contrato, lint, tipos, `gitleaks`.
- **Laboratório declarado** (VMs `.80`–`.86` lab, RB5009 lab, simuladores, AWX Lab, Compose,
  Testcontainers, bancos isolados): **Autonomia de Laboratório** — Docker/Compose/nftables/mTLS/
  escrita controlada **sem** pedir “ligue a VM e confirme” a cada tarefa, desde que o alvo esteja
  na tabela de labs e os guardas técnicos sejam respeitados.
- **Produção / cliente / host não declarado**: **proibido** sem decisão PM explícita.

### Topologia oficial de VMs

Inventário completo e regras operacionais: `docs/runbooks/topologia-vms-netops.md`. Em conflito com
IPs citados em relatórios ou evidências antigas, **esta tabela prevalece**.

| VM | IP | Função |
|---|---|---|
| `netops-integration` | `10.0.2.80` | integração, RLS, Testcontainers e coverage |
| `netops-e2e-lab` | `10.0.2.81` | Compose AWX Lab, simuladores, mTLS, Playwright/E2E e axe |
| `lab-a` | `10.0.2.82` | desenvolvimento principal |
| `lab-b` | `10.0.2.83` | segunda trilha independente |
| `netops-services` | `10.0.2.84` | demonstração/piloto — lab só se marcado demo/lab |
| `netops-cml-free` | `10.0.2.85` | laboratório Cisco CML |
| `netops-fortigate-lab` | `10.0.2.86` | laboratório FortiGate-VM |

Regras permanentes desta topologia:

- desenvolvimento RouterOS **lab** ocorre tipicamente em `lab-a` (`.82`) + AWX em `.81`;
- testes pesados **não** rodam simultaneamente em `netops-integration` (`.80`) e
  `netops-e2e-lab` (`.81`) — serializar;
- cada VM mantém Git clone, `.env`, Compose, volumes, redes, bancos e PKI **próprios**;
- **nunca** copiar `.env`, credenciais, volumes ou certificados entre VMs;
- antes de Docker/Compose/migrações/firewall, declarar VMs **autorizadas** (lab) vs **proibidas**
  (produção / não declaradas);
- RB5009 de **laboratório** e labs `.80`–`.86` (com a nota de `.84`) cobertos pela Autonomia de
  Laboratório; equipamento **não** declarado como lab permanece proibido;
- SC-134 (escrita) ≠ SC-134-R (leitura): sessões distintas; evidência só stub sanitizado.

- Para **planejamento, documentação, lint, typecheck e testes unitários locais**, não é necessário
  solicitar VM.
- Docker Desktop e OrbStack **não são homologados** para a garantia de isolamento por IP; servem só a
  desenvolvimento.
- Se a VM lab estiver **indisponível**, relatar e parar — não inventar dublê e chamar de validação
  equivalente.

## Estratégia de Gates e Eficiência

- Durante a implementação, rodar **apenas** gates locais e testes da **fatia alterada**.
- Antes de commit ou merge, executar `coverage:gate` completo, E2E/axe, gates do worker e as
  validações de VM aplicáveis.
- **Não** executar `test:integration` completo em separado quando o `coverage:gate` completo passar
  no mesmo fechamento: a cobertura já executa a integração.
- Rodar integração isolada **somente** para diagnosticar falha da cobertura ou um critério de aceite
  específico.
- **Não** reduzir pisos, pular testes, reutilizar containers entre specs, usar banco pré-migrado nem
  aumentar timeout global para acelerar.
- Testes pesados, Compose, migrações e firewall na VM **continuam serializados**.
- Paralelizar **somente** trabalho independente: revisão, contratos, UX, documentação, testes
  unitários e planejamento.

## Git e Qualidade

Rodar os gates aplicáveis **antes** de commit, e apresentar os resultados no relatório:

| Gate | Comando |
|---|---|
| Tipos | `pnpm --filter web typecheck` |
| Lint | `pnpm --filter web lint` |
| Unidade | `pnpm --filter web test:unit` |
| Integração | `pnpm --filter web test:integration` |
| Contrato | `pnpm --filter web test:contract` |
| Rastreabilidade | `pnpm --filter web trace:check` |
| Cobertura | `pnpm --filter web coverage:gate` |
| Segredos | `gitleaks dir . --no-banner` |
| Worker | `apps/worker/gates.sh` — `ruff check .`, `python -m mypy`, `pytest` e o piso por módulo de `connectors` e `devices`, nesta ordem |
| Conector ponta a ponta | `deploy/compose/tests/validar-conector-1b.sh` — **só na VM**, com Compose e mTLS reais, e **com a política de isolamento aplicada** |
| Dispositivo ponta a ponta | `deploy/compose/tests/validar-dispositivo-2.sh` — **só na VM**, Compose com simuladores de dispositivo e allowlist temporária |
| Isolamento de rede | `deploy/host-firewall/tests/test_isolation.sh` — **só na VM**, `sudo`; casos de dispositivo quando `NETOPS_DEVICES_ALLOWLIST` estiver definido |

Pisos de cobertura: **70% global**, **90%** em `lib/{scope,rbac,audit,vault,identity,retention,alerting,scheduler,connectors,devices}`,
`lib/db/client.ts` e nos módulos do worker (`apps/worker/{identity,ingest,connectors,devices}`). `lib/retention` e
`lib/alerting` entraram na US3 (T108/T178), com o gate correspondente em `vitest.config.ts` — declarar
o piso sem o gate recriaria a assimetria que o próprio texto de T108 condena. `lib/connectors` e
`apps/worker/connectors` entraram no 1B (T330), pela mesma regra: `lib/connectors` guarda a exceção da
ADR-0016, e `apps/worker/connectors` guarda a sanitização que impede credencial e caminho interno de
deixarem o processo Python.

**O piso do worker é aplicado DUAS vezes, e não por zelo.** O `--cov-fail-under` do pytest é global:
com `identity` e `ingest` perto de 100%, um módulo novo em 60% passaria sem que ninguém visse — o
total continuaria acima de 90. Foi o que a demonstração de T330 mostrou. Por isso `gates.sh` roda um
segundo relatório recortando `netops_worker/connectors` e aplicando o limiar sobre ele sozinho. O incremento não
converge abaixo do piso, e reduzi-lo exige a mesma aprovação de uma regressão. `apps/worker/devices` entrou no
Incremento 2 (T450) com o mesmo recorte em `gates.sh`. Piso declarado sem gate
correspondente não é piso.

- **Não marcar tarefa como concluída sem testes e evidências.** Se o caminho ou o arquivo mudou em
  relação ao planejado, atualizar a tarefa e reportar como divergência.
- **Não reduzir cobertura, desabilitar teste nem ignorar `gitleaks`** para fazer o CI passar. O mesmo
  vale para `ruff` e `mypy`: `noqa`, `type: ignore` e afrouxamento de regra não são caminho para
  aprovação — um gate silenciado deixa de ser gate, e a regra desligada volta a valer para sempre.
  `noqa` só com o motivo escrito ao lado e quando a regra estiver de fato errada sobre aquele trecho.
- **Não modificar arquivos fora da subfase/lab em curso** sem explicar a dependência; se a mudança
  for material **fora** do escopo lab, pedir decisão.
- **Commit local** após gates verdes: permitido sob Autonomia de Laboratório, salvo pedido PM de
  revisão manual. **Merge e push** exigem pedido explícito.
- Testes de integração correm contra **PostgreSQL e OpenBao reais**. Duplo de teste apenas para falhas
  controladas — indisponibilidade, timeout, política negada, versão inexistente.
- **Um gate que falha está trabalhando.** Investigar a causa antes de ajustar o teste: várias vezes o
  teste estava certo e o código errado.
