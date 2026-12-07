# Runbook — piloto SC-004 (descoberta em equipamento real)

**Gate de piloto Renove** — comprova SC-004 no laboratório com hardware real. **Não bloqueia
merge** do Incremento 2. CI e desenvolvimento continuam usando simuladores.

**Escopo deste runbook:** medição, evidências, preparação da VM e critérios go/no-go.
**Fora de escopo:** alterar código, contratos, firewall de produção ou conectar equipamentos
sem matriz e credenciais aprovadas pela Renove.

Artefatos relacionados:

- Template de evidências: [`docs/templates/sc004-evidencias.csv`](../templates/sc004-evidencias.csv)
- Roteiro operacional: [`specs/002-cadastro-validacao-dispositivos/quickstart.md`](../../specs/002-cadastro-validacao-dispositivos/quickstart.md) — Cenário 7
- Falhas de validação: [`dispositivo-indisponivel.md`](dispositivo-indisponivel.md)
- Ambiente Linux: [`ambiente-validacao-linux.md`](ambiente-validacao-linux.md)

---

## Regra oficial de medição SC-004

| Elemento | Definição |
|---|---|
| **Denominador** | Somente dispositivos **reais** com veredito `success`. `host_identity_pending` **não** entra até confirmação explícita via `POST /api/devices/{id}/confirm-host-identity` (`device.host_identity.confirm`). Simuladores, falhas de rede/auth/allowlist e demais vereditos FR-013 ficam **fora**. |
| **Numerador** | Dispositivos do denominador em que a descoberta retornou **fabricante**, **modelo** e **versão de SO** preenchidos. |
| **Taxa** | `numerador ÷ denominador`, expressa em percentual. |
| **Meta** | **≥ 90%** por fabricante **e** no agregado dos quatro fornecedores prioritários. |
| **Amostra mínima** | **3 dispositivos por fabricante**, quando disponíveis no lab. Com menos de 3, registrar a limitação nas observações — a taxa ainda é calculada, mas o go/no-go exige decisão explícita do responsável pelo produto. |

### Fórmula (planilha ou SQL de apoio)

```
taxa_fabricante = COUNT(conta_numerador = sim AND fabricante_descoberto = X)
                  ÷ COUNT(conta_denominador = sim AND fabricante_descoberto = X)

taxa_agregada   = COUNT(conta_numerador = sim)
                  ÷ COUNT(conta_denominador = sim)
```

Use `fabricante_descoberto` para agrupar. Se divergir do declarado e a descoberta estiver
incompleta, use `fabricante_declarado` e registre o motivo em `observacoes`.

**Contagem manual por linha do CSV:**

1. Após validação, anotar `veredito_validacao`.
2. Se `host_identity_pending`, confirmar identidade e **revalidar** até obter `success` ou veredito terminal.
3. Marcar `conta_denominador = sim` somente quando `veredito_validacao = success`.
4. Marcar `conta_numerador = sim` somente quando `conta_denominador = sim` **e** os três campos de descoberta estão preenchidos.
5. Calcular taxas por `fabricante_descoberto` (ou `fabricante_declarado` se divergência não resolvida — documentar na coluna `observacoes`).

---

## Notas de alinhamento com `spec.md` SC-004

A spec (L380–384) define o critério em termos de dispositivos “alcançáveis e autenticáveis” e
meta ≥ 90% no agregado. Este runbook **refina** a medição operacional aprovada pelo produto:

1. **Denominador** restrito ao veredito `success` — exclui `host_identity_pending` até confirmação.
2. **Meta por fabricante** — além do agregado exigido na spec.
3. **Amostra mínima** de 3 dispositivos por fabricante — pré-requisito de piloto, não na spec.
4. **`host_identity_pending`** — tratado apenas na documentação operacional e no runbook de falhas.

Nenhuma alteração em `spec.md` foi feita nesta entrega documental.

---

## Guia de preenchimento do CSV

Copie o template versionado; **não** edite o arquivo em `docs/templates/` — trabalhe numa cópia datada
(por exemplo `sc004-evidencias-2026-09-01.csv` fora do repositório ou em pasta de evidências do piloto).

| Coluna | O que registrar | Regras |
|---|---|---|
| `data_execucao` | Data ISO (`YYYY-MM-DD`) da validação que conta para SC-004 | Uma linha por dispositivo por execução que entra na medição |
| `ambiente_id` | Identificador do ambiente NetOps (par org/ambiente) | Sem segredos |
| `dispositivo_id` | UUID retornado no cadastro | |
| `hostname_cadastro` | Nome declarado no cadastro | |
| `ip_gerencia` | IP ou FQDN de gerência usado | Usar faixa de documentação (`203.0.113.0/24`) apenas em exemplos |
| `fabricante_declarado` | Vendor escolhido no cadastro | `cisco`, `fortinet`, `juniper`, `mikrotik` |
| `fabricante_descoberto` | Vendor retornado na descoberta | Vazio se descoberta não executada |
| `modelo_descoberto` | Modelo retornado | Vazio se ausente |
| `os_version_descoberta` | Versão de SO retornada | Vazio se ausente |
| `veredito_validacao` | Veredito FR-013 da validação | Valores em [`dispositivo-indisponivel.md`](dispositivo-indisponivel.md) |
| `host_identity_confirmado` | `sim`, `nao`, `nao_aplicavel` | `sim` se passou por `confirm-host-identity` antes do `success` |
| `conta_denominador` | `sim` / `nao` | `sim` **somente** com `success` |
| `conta_numerador` | `sim` / `nao` | `sim` somente se denominador e três campos de descoberta preenchidos |
| `operador` | Identificador do operador (login ou iniciais) | Sem credenciais |
| `observacoes` | Notas livres | Divergências, amostra < 3 por fabricante (ex.: `amostra_cisco=2/3`), exceções aprovadas |

**Nunca registrar:** senhas, tokens, fingerprints completos, saída bruta do equipamento, caminhos de
segredo no cofre.

---

## Critérios go / no-go do piloto

### Go (piloto aprovado para SC-004)

- [ ] Matriz fabricante/versão fechada pela Renove (PRD §429)
- [ ] Laboratório com equipamentos reais acessíveis a partir da VM de validação
- [ ] Allowlist camada 1 e camada 2 alinhadas aos IPs do lab
- [ ] Credenciais read-only no OpenBao (SR-001)
- [ ] VM preparada conforme checklist abaixo; gates de regressão verdes **antes** de conectar hardware real
- [ ] **≥ 3 dispositivos por fabricante** testados, quando disponíveis
- [ ] **Taxa ≥ 90%** por fabricante **e** agregado, com denominador/numerador conforme regra oficial
- [ ] CSV de evidências preenchido e arquivado fora do repositório (ou em repositório de evidências aprovado)

### No-go (piloto não comprova SC-004)

- Taxa < 90% em qualquer fabricante com amostra ≥ 3
- Taxa agregada < 90% com amostra ≥ 3 dispositivos no total
- Medições feitas contra simuladores (`172.31.250.0/24`, etc.)
- Dispositivos com `host_identity_pending` contados no denominador sem confirmação
- Ambiente sem isolamento aplicado ou stack inconsistente no momento da medição
- Lacunas de descoberta não investigadas (veredito `success` mas campos vazios sem observação)

---

## Checklist de preparação da VM (antes do piloto)

Executar na VM Linux de validação (`ubuntu@10.0.2.10`). **Não conecta equipamentos reais** —
apenas deixa o ambiente pronto.

### 1. Repositório e Git

O sync via `rsync` **não envia** `.git/`. Se `git log` falhar com worktree apontando para path do Mac,
repare antes de qualquer gate:

**Opção A — clone limpo (recomendado):**

```bash
mv ~/netops ~/netops.bak.$(date +%Y%m%d)
git clone <url-do-repositorio> ~/netops
cd ~/netops
git checkout experiment/cursor-incremento-2   # ou branch aprovada para o piloto
# Restaurar artefatos locais do backup (não versionados):
cp ~/netops.bak.*/deploy/compose/.env deploy/compose/.env 2>/dev/null || true
cp -a ~/netops.bak.*/deploy/compose/pki/. deploy/compose/pki/ 2>/dev/null || true
```

**Opção B — cópia sem worktree quebrado (preserva `.env` local):**

```bash
# Na VM macOS do agente, após sync:
bash deploy/scripts/sync-to-validation-vm.sh
# Na VM: confirmar que deploy/compose/.env foi preservado pelo script
cd ~/netops
# Remover apenas o ponteiro .git inválido — NÃO apagar .env nem pki/
rm -f .git
git init
git remote add origin <url-do-repositorio>
git fetch origin experiment/cursor-incremento-2
git checkout -f FETCH_HEAD
```

Confirme: `git log -1 --oneline` deve funcionar. O `.env` e a PKI existentes **não** entram no Git.

### 2. Sincronização de código

Na VM macOS:

```bash
bash deploy/scripts/sync-to-validation-vm.sh
```

Confirme na VM que `deploy/compose/.env` ainda existe.

**Atenção (T474):** o script protege `deploy/compose/.env` e `pki/*.key`, mas **não** protege
`*.crt` nem `ca.*`. Se a PKI existir só na VM e os certificados estiverem ausentes no Mac,
o `--delete` pode removê-los no destino. Após sync, confira `file deploy/compose/pki/*.crt`
antes de subir a stack; restaure do backup local se necessário.

### 3. PKI

```bash
cd ~/netops/deploy/compose/pki
file *.crt *.key                    # devem ser "PEM certificate" / "ASCII text", nunca "directory"
bash issue.sh verify                # OK em app.crt e worker.crt
# Se artefato corrompido (ex.: .crt virou diretório): quarentena com mv — ver ambiente-validacao-linux.md
# Se folhas ausentes:
bash issue.sh issue                 # emite o que faltar; idempotente
# Se folhas inválidas ou expiradas:
bash issue.sh rotate                # re-emite folhas; preserva CA
bash issue.sh verify
```

**Proibido:** `rm -rf deploy/compose/pki/*` ou remoção manual de artefatos PKI. Detalhes em
[`ambiente-validacao-linux.md`](ambiente-validacao-linux.md#recuperação-da-pki).

### 4. Stack e isolamento

```bash
cd ~/netops
export NETOPS_ALLOWLIST_FILE="$(pwd)/deploy/host-firewall/tests/allowlist-validacao-dispositivos.conf"
sudo -E deploy/host-firewall/netops-isolation.sh apply
sudo -E deploy/host-firewall/netops-isolation.sh verify
cd deploy/compose && docker compose up -d
docker ps                           # web, worker, postgres, openbao, redis
```

Para o piloto com IPs reais, substituir a allowlist de **validação** pela allowlist de **operação**
com os CIDRs do lab Renove — somente após aprovação explícita.

### 5. Gates de regressão (simuladores — não SC-004)

```bash
cd ~/netops
gitleaks dir . --no-banner
pnpm --filter web typecheck
pnpm --filter web lint
pnpm --filter web test:unit
pnpm --filter web test:contract
pnpm --filter web test:integration --pool=forks --maxWorkers=1
pnpm --filter web trace:check
pnpm --filter web coverage:gate
docker build --target test -f deploy/compose/worker.Dockerfile -t netops-worker-test .
docker run --rm netops-worker-test ./gates.sh
deploy/compose/tests/validar-dispositivo-2.sh
sudo -E deploy/host-firewall/tests/test_isolation.sh
```

Todos verdes → VM pronta para **iniciar** o piloto quando a Renove liberar matriz e credenciais.

---

## Execução do piloto (equipamento real)

Somente após go nos pré-requisitos Renove:

1. Cadastrar dispositivo (vendor, IP, porta, método de auth, credencial por apelido no cofre).
2. `POST /api/devices/{id}/validate`
3. Se `host_identity_pending` → `POST /api/devices/{id}/confirm-host-identity` → revalidar até `success`.
4. `GET /api/devices/{id}/discovery` — registrar campos no CSV.
5. Repetir para cada dispositivo da matriz (mínimo 3 por fabricante, quando disponível).
6. Calcular taxas e registrar veredito go/no-go neste runbook ou em ata de piloto.

---

## O que nunca fazer neste piloto

- Usar simuladores (`172.31.250.0/24`) como evidência SC-004
- Contar `host_identity_pending` no denominador
- Copiar `.env` ou material de cofre para o repositório
- `docker compose down -v`, `docker system prune` ou qualquer `prune` sem confirmação explícita
- Remover PKI com `rm -rf` — somente `issue.sh verify` / `issue.sh rotate` / `issue.sh issue`
