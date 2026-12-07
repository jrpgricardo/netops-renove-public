# Evidências operacionais (`docs/ops/evidence/`)

Diretório para **metadados sanitizados** de drills e gates operacionais
(Inc 4.1 / B-004 · Incremento 6 / AWX lab · SC-133/134 · B-037/B-038).

## Pode ser commitado

- Stub `restore-drill-YYYYMMDD.md` com: data UTC, duração, `pass`/`fail`, **sha256** do artefato, nome do projeto clone (`netops-drill-*`), placeholder/assinatura do **Operador de Plataforma**, notas sem payload.
- Stub `awx-w3-lab-YYYYMMDD.md` / `awx-lab-TEMPLATE.md`: resultados de callback live, SC-119, D-6-11, T1028 apply/remove, coverage — **sem** tokens, `.env`, claims ou logs brutos.
- Stubs SC-133 / SC-134-R / SC-134 / T1265 / T1271 / B-037 / B-038 (F1): IDs, vereditos, checklists — **sem** credencial, endereço de bancada ou dump.
- README e templates sem segredos.
- Referência a caminho operacional **genérico** (`/var/tmp/…` ou `/tmp/netops-awx-w3-validation` no host), não o conteúdo do dump/`.env`.

## Não pode ser commitado

- Dumps PostgreSQL (`*.dump`, `*.sql.gz`, `*.sql.dump`, `backup-*.sql` / `restore-*.sql` soltos).
- Snapshots/export OpenBao (`*.snap`, raft raw).
- `.env`, `.envrc`, tokens, senhas, connection strings com credencial, header Basic/Bearer.
- JWT controller CML, API token FortiOS, material PKCS#12 / JKS / PEM privados.
- Saída bruta de `psql`/`bao`/Playwright/AWX/REST com dados de tenant ou segredos.
- Certificados privados ou material de Transit exportável (Transit **não** é exportável — ver `RECOVERY.md`).
- Claims JWT de callback ou Bearer AWX.
- Fingerprint TLS **completo**, IP/FQDN de bancada lab, serial Fortinet completo se a política local exigir omissão.
- Conteúdo de backup offline de equipamento (só referência “backup evidenciado: sim”).

## Templates neste diretório

| Template | Uso |
|---|---|
| `restore-drill-TEMPLATE.md` | Drill B-004 |
| `awx-lab-TEMPLATE.md` | AWX W3 / lab genérico |
| `awx-sc133-routeros-vlan-TEMPLATE.md` | SC-133 simulador (≠ hardware) |
| `sc134r-leitura-rb5009-TEMPLATE.md` | SC-134-R leitura |
| `sc134-escrita-lab-TEMPLATE.md` | SC-134 escrita 3+1 (arch dual-VM; sem IP) |
| `piloto-routeros-encerramento-TEMPLATE.md` | B-037 encerramento |
| `b038-f1-leitura-lab-TEMPLATE.md` | B-038 F1 leitura CML/Forti (≠ F2) |
| `sc-cml-r-leitura-PENDING.md` | Stub PENDING_AUTH gate SC-CML-R — spec formal 0046; RO até alias |
| `sc-ftg-r-leitura-PENDING.md` | Stub PENDING_AUTH gate SC-FTG-R — spec formal 0047; RO até alias |
| `campanha-desenvolvimento-final-20260925.md` | Stub fechamento campanha 2026-09-25 (gates TBD Integrador) |
| `campanha-fila-continua-20260925.md` | Checkpoint fila contínua NOW/NEXT/EXTERNAL (não encerra) |
| `campanha-sdd-reconcile-20260925.md` | E1 reconciliação SDD/roadmap pós A–D (sem Phase Spec Kit) |

Modelo de campos (CML controller vs IOS-XE vs Forti appliance):  
`specs/f1-lab-readiness-common/evidence-model-sanitized.md`

## Onde vivem os artefatos reais

| Artefato | Local padrão (fora do git) |
|---|---|
| Dump lógico PG (T0) | `/var/tmp/netops-backup-t0` ou `$NETOPS_BACKUP_DIR` |
| Snapshot OpenBao | mesmo diretório, arquivo separado |
| Evidência completa sanitizada (restore) | `/var/tmp/netops-restore-drill-YYYYMMDD.md` |
| Estado Compose AWX W3 | `/tmp/netops-awx-w3-validation` (`.env`, pki, claim-keys) |
| Estado SC-133 | `/tmp/netops-awx-sc133-routeros` (`STATE_DIR`) |
| Logs de gate AWX W3 | `/tmp/netops-awx-w3-*.log` na VM (não versionar) |
| Stub assinável | este diretório |

Scripts restore: `deploy/compose/maintenance/backup-logical.sh`, `restore-drill.sh`, `restore-drill-standalone.sh`.  
Scripts AWX W3: `deploy/compose/tests/run-awx-w3-validation-gates.sh`, `awx-w3-*-*.sh`.

> **Nota sobre modo standalone**: o campo `openbao` do stub fica como `N/A` quando o drill usa `restore-drill-standalone.sh`, pois esse modo restaura apenas o banco. O snapshot do OpenBao é procedimento separado; documentar o hash caso exista.

## Regra W4 → W5

W5 (recreate de volume persistente / B-017) permanece **bloqueado** até W4 do ciclo corrente com resultado `pass` e T0 retido. Este diretório não autoriza W5 nem hardware real (B-029).
SC-133 **não** autoriza SC-134; SC-134-R **não** autoriza SC-134; F1 (B-038) **não** autoriza F2.
