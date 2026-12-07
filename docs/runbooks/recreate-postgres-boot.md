# Runbook — recreate PostgreSQL com `netops_boot` (B-017 / T750–T753)

**Quando usar**: instalação persistente legada em que `netops_owner` é bootstrap (`oid = 10`) e a
migração 0018 não consegue rebaixá-lo; ou para reprovar/provar o caminho W5 em laboratório.

**Não usar para**: dump ad hoc sem retenção T0; `compose down -v` sem confirmação nomeada; produção
sem decisão PM explícita.

## Pré-checagens

1. Drill B-004 do ciclo corrente com `resultado=pass` (ver `docs/ops/evidence/restore-drill-*.md`).
2. Espaço em disco para dump + volume novo.
3. Confirmação explícita no momento: `NETOPS_RECREATE_CONFIRM=1` (D7 / FR-077).
4. W6 (nftables `data0`) **não** no mesmo dia civil se a ADR-0027 estiver em vigor — divergência lab
   só com pedido PM explícito.

## Procedimento

```bash
# 1) T0 — backup lógico fora do git
cd deploy/compose
./maintenance/backup-logical.sh   # ou o script recreate abaixo

# 2) Recreate (destrutivo — remove volume pgdata do Compose)
NETOPS_RECREATE_CONFIRM=1 \
  ../../db/maintenance/recreate-postgres-boot.sh

# 3) Assert SC-071
#    netops_boot = oid 10 SUPERUSER (só bootstrap)
#    netops_owner NOSUPERUSER NOBYPASSRLS
#    netops_app NOSUPERUSER NOBYPASSRLS
#    netops_admin NOSUPERUSER BYPASSRLS
```

O script `db/maintenance/recreate-postgres-boot.sh`:

1. Faz dump T0 em `/var/tmp/netops-backup-t0/` e marca retenção.
2. Para o serviço `postgres`, remove o volume nomeado, sobe com `POSTGRES_USER=netops_boot`.
3. Restaura o dump (D3 — nunca volume vazio em persistente).
4. Aplica migrações.
5. Assert `pg_roles` e grava stub sanitizado em `docs/ops/evidence/`.

## Rollback

Restaurar a partir do T0 retido (`RECOVERY.md` Caso 1). Não apagar T0 até smoke `/api/health` estável.

## Evidência

Stub sanitizado: `docs/ops/evidence/recreate-postgres-boot-YYYYMMDD.md` — sem senhas, sem dump.
