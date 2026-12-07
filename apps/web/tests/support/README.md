# Testes de integração — requisito de ambiente

As suítes de integração sobem **PostgreSQL real** via Testcontainers. RLS, os
grants da trilha e a reversão de FR-047 não são demonstráveis contra dublê: um
dublê provaria apenas que o dublê funciona.

## Docker acessível por socket local

Testcontainers procura um socket Unix ou `DOCKER_HOST`. **Contexto SSH do
cliente Docker não é descoberto** — se o seu contexto for `ssh://…`, abra um
túnel antes:

```bash
ssh -f -nNT -o ExitOnForwardFailure=yes \
    -L /tmp/netops-docker.sock:/var/run/docker.sock <host>

export DOCKER_HOST=unix:///tmp/netops-docker.sock
export TESTCONTAINERS_HOST_OVERRIDE=<ip-do-host>   # onde as portas são mapeadas
export TESTCONTAINERS_RYUK_DISABLED=true           # ver abaixo
```

`TESTCONTAINERS_RYUK_DISABLED` é necessário porque o contêiner de limpeza (Ryuk)
não sobrevive ao túnel: ele precisa de uma conexão de volta que o encaminhamento
não oferece. Sem ele, os contêineres não são recolhidos automaticamente — as
suítes daqui param os seus explicitamente em `afterAll`, então o custo é uma
sobra ocasional se um processo for morto no meio.

No CI isso não se aplica: o runner tem socket local e Ryuk funciona normalmente.

## Suíte longa na VM Linux (`coverage:gate`)

Mesmo com socket Docker nativo, o Reaper (Ryuk) pode falhar no meio de
`vitest run --coverage` (centenas de harness). Os runners
`docs/validation/run-gates-vm.sh` e `docs/validation/run-readiness-vm.sh`
exportam `TESTCONTAINERS_RYUK_DISABLED=true` **só** nos gates de integração e
cobertura da VM — não desabilitam teste nem reduzem piso. Os contêineres
continuam parados em `afterAll`.
