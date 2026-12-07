#!/usr/bin/env bash
# Gates do worker, na ordem em que valem a pena falhar (B-012).
#
# Existe para que a execução LOCAL seja a mesma do CI. Enquanto os comandos
# viviam só no workflow, rodá-los localmente dependia de alguém lembrar da
# `working-directory` — e `ruff.toml` e o `files` do `[tool.mypy]` são relativos
# ao diretório de trabalho, então rodados da raiz eles acusam erros que não
# existem e escondem os que existem.
#
# Uso:
#   apps/worker/gates.sh                 # com as dependências instaladas
#   docker run --rm netops-worker-test ./gates.sh
set -euo pipefail

cd "$(dirname "$0")"

echo "== ruff =="
ruff check .

echo "== mypy =="
python -m mypy

echo "== pytest (piso GLOBAL de 90%) =="
python -m pytest -q

# T330 · Piso POR MÓDULO em `connectors`.
#
# O `--cov-fail-under` do pytest é global: ele soma tudo e compara uma vez. Com
# `identity` e `ingest` em ~99%, um módulo novo em 60% passaria sem que ninguém
# visse — o total continuaria acima de 90. Foi exatamente o que a primeira
# tentativa de demonstrar a reprovação mostrou: acrescentar código sem teste em
# `connectors` derrubou o total de 98% para 96%, e o gate aprovou.
#
# Piso que não reprova não é piso. Este segundo relatório recorta o módulo e
# aplica o limiar sobre ele sozinho, reusando os dados que o pytest já coletou.
echo "== piso por módulo: connectors (T330) =="
python -m coverage report --include='netops_worker/connectors/*' --fail-under=90
echo "== piso por módulo: devices (Inc 2) =="
python -m coverage report --include='netops_worker/devices/*' --fail-under=90
