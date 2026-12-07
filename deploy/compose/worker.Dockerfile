# Worker NetOps — segundo runtime (ADR-0010).
# Não acessa o banco (FR-019) e não alcança o cofre (revisão de isolamento de
# 2026-08-27): nenhuma das duas dependências aparece aqui, nem como cliente.
FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1
WORKDIR /app

FROM base AS deps
COPY apps/worker/pyproject.toml ./
COPY apps/worker/netops_worker ./netops_worker
RUN pip install --no-cache-dir .

# Estágio de teste: lint, tipos e pytest rodam DENTRO da imagem, no mesmo
# Python que roda em produção. Um gate que passa na máquina de quem escreveu e
# falha no contêiner não é gate.
FROM base AS test
COPY apps/worker /app
# Os simulados de conector (T317) entram SÓ neste estágio. A imagem de produção
# não os leva: um servidor que responde 401 e 403 sob demanda dentro do runtime
# seria superfície inventada, e superfície inventada é a que ninguém audita.
COPY deploy/compose/tests/simuladores /app/simuladores
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/* \
 && pip install --no-cache-dir ".[test]" ruff
CMD ["python", "-m", "pytest"]

FROM base AS run
# Usuário não-root, sem shell de login e sem home gravável: o worker fica atrás
# da fronteira autenticada, e um processo comprometido aqui não deve ter para
# onde escalar.
RUN groupadd --system --gid 10001 worker \
 && useradd --system --uid 10001 --gid worker --no-create-home --shell /usr/sbin/nologin worker
COPY --from=deps /usr/local/lib/python3.12/site-packages /usr/local/lib/python3.12/site-packages
COPY --from=deps /usr/local/bin /usr/local/bin
COPY apps/worker /app
RUN chown -R root:worker /app && chmod -R g+rX,o-rwx /app
USER worker:worker
EXPOSE 8443
# Servidor mTLS (T136). O canal exige certificado da CA interna no handshake —
# quem não o tem não chega a alcançar rota nenhuma.
CMD ["python", "-c", "from netops_worker.server import main; main()"]
