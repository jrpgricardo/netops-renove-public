#!/usr/bin/env bash
# Provisiona organização + ambiente + admin_plataforma na instalação Compose.
# O segredo só entra pelo TTY do processo Node; este wrapper não o lê.
set +x
set -euo pipefail

if [[ $# -ne 0 ]]; then
  printf '%s\n' "uso: $0" "sem argumentos — o segredo de acesso só entra pelo TTY" >&2
  exit 2
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT/apps/web"
exec pnpm exec tsx "$ROOT/db/maintenance/provision_demo_org.ts"
