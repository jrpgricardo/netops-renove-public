# Controlador de laboratório com subset da API Tower v2 (ADR-0033). NÃO é AWX
# upstream nem AAP — ver README.md. Pin de imagem: netops/awx-lab-api:0.1.0
# (D-6-12 A). NUNCA usar esta imagem fora de ambiente de laboratório isolado.
FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# ansible-core + openssh/sshpass para playbooks HW CML IOS-XE (SSH CLI tipada).
# Simuladores HTTP continuam com `connection: local` + `ansible.builtin.uri`.
# Build context = este diretório (`deploy/compose/awx-lab`).
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssh-client sshpass \
 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY tower_api.py ./tower_api.py
COPY ansible.cfg ./ansible.cfg
COPY playbooks ./playbooks
COPY inventory ./inventory

# Usuário não-root, sem home gravável — o contêiner roda `read_only: true` no
# Compose; o único diretório com escrita é o tmpfs `/tmp` montado por fora.
RUN groupadd --system --gid 10101 awxlab \
 && useradd --system --uid 10101 --gid awxlab --no-create-home \
    --shell /usr/sbin/nologin awxlab \
 && chown -R root:awxlab /app && chmod -R g+rX,o-rwx /app

ENV HOME=/tmp \
    ANSIBLE_CONFIG=/app/ansible.cfg \
    ANSIBLE_LOCAL_TEMP=/tmp/.ansible/tmp \
    ANSIBLE_REMOTE_TEMP=/tmp/.ansible/tmp \
    ANSIBLE_RETRY_FILES_ENABLED=False \
    AWX_LAB_PLAYBOOKS_DIR=/app/playbooks \
    AWX_LAB_INVENTORY=/app/inventory/lab.ini

USER awxlab:awxlab
EXPOSE 8080

CMD ["python", "/app/tower_api.py"]
