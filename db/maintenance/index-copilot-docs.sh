#!/usr/bin/env bash
# T636 · Reindexa docs/runbooks/*.md em copilot_doc (summary sanitizado).
# Uso: DATABASE_URL=… ./db/maintenance/index-copilot-docs.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
: "${DATABASE_URL:?defina DATABASE_URL (papel com INSERT em copilot_doc)}"

python3 - "$ROOT" <<'PY' | psql "$DATABASE_URL" -v ON_ERROR_STOP=1
import re, sys
from pathlib import Path
root = Path(sys.argv[1]) / "docs" / "runbooks"
print("begin;")
for p in sorted(root.glob("*.md")):
    text = p.read_text(encoding="utf-8", errors="replace")
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    title = next((ln.lstrip("# ").strip() for ln in lines if ln.startswith("#")), p.stem)[:200]
    summary = f"Runbook {p.stem}"
    for ln in lines:
        if ln.startswith("#") or ln.startswith("|") or ln.startswith("```") or ln.startswith(">"):
            continue
        summary = re.sub(r"(?i)(password|token|secret|chave)\s*[:=]\s*\S+", r"\1=***", ln)[:240]
        break
    def esc(s: str) -> str:
        return s.replace("'", "''")
    slug = p.stem[:120]
    path = f"docs/runbooks/{p.name}"
    print(
        "insert into copilot_doc (slug, title, summary, source_path) values ("
        f"'{esc(slug)}', '{esc(title)}', '{esc(summary)}', '{esc(path)}')"
        " on conflict (slug) do update set title=excluded.title, summary=excluded.summary,"
        " source_path=excluded.source_path, updated_at=now();"
    )
print("commit;")
PY
