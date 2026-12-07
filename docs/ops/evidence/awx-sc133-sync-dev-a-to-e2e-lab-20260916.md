# Evidência — sync SC-133 / 0045 → e2e-lab (.81)

**Data**: 2026-09-16  
**Origem**: lab-a (`/opt/netops/app`, 10.0.2.82)  
**Destino**: `ubuntu@10.0.2.81:/opt/netops/e2e-lab`  
**Chave**: `~/.ssh/lab-a-to-e2e-lab` (`IdentitiesOnly=yes`)  
**Commit/push/merge**: não executados (autorização só sync + validação SSH)

## SSH

```text
$ ssh -i ~/.ssh/lab-a-to-e2e-lab -o IdentitiesOnly=yes -o BatchMode=yes \
    ubuntu@10.0.2.81 'hostname && uptime'
netops-e2e-lab
 19:44:12 up 2 days, 19:09,  4 users,  load average: 0.01, 0.12, 0.13
```

## Método de sync

Script oficial com RSH dedicado:

```bash
export RSYNC_RSH='ssh -i ~/.ssh/lab-a-to-e2e-lab -o IdentitiesOnly=yes -o BatchMode=yes'
bash deploy/scripts/sync-to-validation-vm.sh ubuntu@10.0.2.81:/opt/netops/e2e-lab
```

Resultado: `OK — destino atualizado; segredos e caches locais preservados`  
(`.env` / PKI / `.venv` / `node_modules` protegidos no destino pelo script.)

## Verificação no destino

Presentes (espelham a árvore de trabalho em .82):

- `/opt/netops/e2e-lab/specs/0045-piloto-lab-routeros-vlan/tasks.md`
- `/opt/netops/e2e-lab/specs/0045-piloto-lab-routeros-vlan/test-plan.md`

**Ausentes em .82 e portanto ausentes em .81** (T1240 ainda aberto; harness SC-133 não criado neste working tree):

- `apps/web/playwright.awx-sc133.config.ts`
- `apps/web/tests/e2e/automacao-awx-lab-sc133.spec.ts`
- `deploy/compose/docker-compose.awx-sc133-validation.yml`
- `deploy/compose/docker-compose.awx-lab-sc133-validation.yml`
- `deploy/compose/tests/awx-sc133-validation-env.sh`
- `deploy/compose/tests/awx-sc133-e2e.sh`
- `deploy/compose/tests/run-awx-sc133-e2e.sh`
- `docs/ops/evidence/awx-sc133-routeros-vlan-20260916.md`
- `docs/ops/evidence/awx-sc133-routeros-vlan-TEMPLATE.md`

E2E `run-awx-sc133-e2e.sh` **não** foi executado em .81 a partir desta sessão.

## Restauração harness (mesma data, sessão seguinte)

Artefatos SC-133/T1240 estavam ausentes em `.82` (só restava este arquivo de sync).  
Recriados a partir do desenho da wave (transcripts + overlays SC-133 dedicados) e re-sincronizados:

```text
OK — destino atualizado; segredos e caches locais preservados
```

Verificação remota `.81`: `run-awx-sc133-e2e.sh`, overlays `docker-compose.awx-sc133*.yml` / `awx-lab-sc133`, `awx-sc133-*.sh`, `playwright.awx-sc133.config.ts`, `automacao-awx-lab-sc133.spec.ts`, evidências `awx-sc133-routeros-vlan-*` — **presentes**.

E2E **não** executado; nftables/prune/commit/push **não** executados.
