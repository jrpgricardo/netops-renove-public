#!/usr/bin/env bash
# Redefine a senha de um app_user existente (Compose / lab-a).
# O segredo só entra pelo TTY do processo Node; este wrapper não o lê.
set +x
set -euo pipefail

if [[ $# -ne 0 ]]; then
  printf '%s\n' "uso: $0" "sem argumentos — o novo segredo só entra pelo TTY" >&2
  exit 2
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT/apps/web"
exec pnpm exec tsx "$ROOT/db/maintenance/reset_user_password.ts"
