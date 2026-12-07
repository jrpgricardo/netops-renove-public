# Recreate PG boot — 20261129

Evidência **sanitizada** (SR-070). Dump **não** versionado.

| Campo | Valor |
|---|---|
| data_utc | 20261129T171422Z |
| ambiente | lab-a lab · Compose `postgres` |
| resultado | pass_already_boot |
| artefato_sha256 | d1881b6f530be888b0ec94ad87be1dc8f33ec380b8c9270d735dfee0133583cf |
| artefato_ref | `/var/tmp/netops-backup-t0/` · T0 `/var/tmp/netops-t0-retention-20261129.txt` |
| pg_roles | ver saída do assert (boot oid 10; owner NOSUPERUSER/NOBYPASSRLS) |
| notas | Runbook `docs/runbooks/recreate-postgres-boot.md`. Sem senhas no stub. |
