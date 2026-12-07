FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS deps
# O workspace inteiro precisa estar declarado ANTES do install: apps/web depende
# de @netops/contracts via `workspace:*`, e o pnpm recusa resolver uma dependência
# de workspace cujo pacote ele não enxerga. Copiar só apps/web/package.json fazia
# o build falhar com ERR_PNPM_WORKSPACE_PKG_NOT_FOUND — defeito que só apareceu
# na primeira construção real da imagem, em 2026-08-27.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
# `--frozen-lockfile` e não `=false`: a imagem é reprodutível ou não é imagem.
# O lockfile passou a estar alinhado ao workspace em T190.
RUN pnpm install --frozen-lockfile

FROM base AS build
# Traz node_modules da raiz e de cada pacote do workspace, com os symlinks que o
# pnpm criou entre eles — copiar pacote a pacote quebraria quando um deles não
# tivesse dependências próprias.
COPY --from=deps /app ./
COPY . .
# O migrador oficial (`db/migrate.ts`) lê `/app/db/migrations` na imagem.
# `COPY . .` já inclui `db/` (`.dockerignore` não a exclui). Este `test` falha o
# build se 0046/0050 ou 0063/0064 sumirem do contexto — evita o workaround de `docker cp` (T1256 / F1).
RUN test -f db/migrations/0046_routeros_https_basic.sql \
  && test -f db/migrations/0050_catalogo_platform_cml.sql \
  && test -f db/migrations/0051_lab_cml_iosxe_vlan.sql \
  && test -f db/migrations/0052_automation_f2_cml_iosxe_write_session.sql \
  && test -f db/migrations/0053_automation_f2_fortios_write_session.sql \
  && test -f db/migrations/0054_lab_fortios_address_object_catalog.sql \
  && test -f db/migrations/0055_f2_cml_write_binding_state.sql \
  && test -f db/migrations/0056_f2_fortios_one_active_session.sql \
  && test -f db/migrations/0057_execution_timeout_at_grant.sql \
  && test -f db/migrations/0058_audit_execution_rollback_action.sql \
  && test -f db/migrations/0059_sc134_one_active_session.sql \
  && test -f db/migrations/0060_audit_catalog_motor_unavailable.sql \
  && test -f db/migrations/0061_execution_cml_ssh_known_host.sql \
  && test -f db/migrations/0062_write_session_expirada.sql \
  && test -f db/migrations/0063_automation_rollback_intent.sql \
  && test -f db/migrations/0064_rollback_intent_leitura.sql \
  && test -f db/migrations/0073_batfish_case_params.sql \
  && test -f db/migrate.ts \
  && test -f apps/web/lib/db/migrate-ledger.ts
RUN pnpm --filter web build

FROM base AS run
ENV NODE_ENV=production
COPY --from=build /app ./
# Revalida no estágio final: camada de build cacheada sem 0046/0050–0064 não chega a run.
RUN test -f db/migrations/0046_routeros_https_basic.sql \
  && test -f db/migrations/0050_catalogo_platform_cml.sql \
  && test -f db/migrations/0051_lab_cml_iosxe_vlan.sql \
  && test -f db/migrations/0052_automation_f2_cml_iosxe_write_session.sql \
  && test -f db/migrations/0053_automation_f2_fortios_write_session.sql \
  && test -f db/migrations/0054_lab_fortios_address_object_catalog.sql \
  && test -f db/migrations/0055_f2_cml_write_binding_state.sql \
  && test -f db/migrations/0056_f2_fortios_one_active_session.sql \
  && test -f db/migrations/0057_execution_timeout_at_grant.sql \
  && test -f db/migrations/0058_audit_execution_rollback_action.sql \
  && test -f db/migrations/0059_sc134_one_active_session.sql \
  && test -f db/migrations/0060_audit_catalog_motor_unavailable.sql \
  && test -f db/migrations/0061_execution_cml_ssh_known_host.sql \
  && test -f db/migrations/0062_write_session_expirada.sql \
  && test -f db/migrations/0063_automation_rollback_intent.sql \
  && test -f db/migrations/0064_rollback_intent_leitura.sql \
  && test -f db/migrations/0073_batfish_case_params.sql \
  && test -f apps/web/lib/db/migrate-ledger.ts
USER node
# 3443 é a escuta mTLS interna (T146). `EXPOSE` documenta a porta para a rede
# do compose; ela continua sem publicação no host.
EXPOSE 3000 3443
CMD ["pnpm", "--filter", "web", "start:all"]
