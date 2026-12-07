# Runbook — acesso e bootstrap do primeiro administrador

**Quando usar**: instalação nova ou reinstalação em que ainda não existe administrador da organização; ou para relembrar o caminho canônico de saúde e login (Incremento 4.1 / W1).

**Não usar para**: restore de volume, drill de backup, recreate PG ou mudança de firewall — ver [`deploy/compose/maintenance/RECOVERY.md`](../../deploy/compose/maintenance/RECOVERY.md) e o [quickstart 4.1](../../specs/0041-hardening-producao-acesso/quickstart.md).

---

## Sequência mínima de instalação

Use esta ordem em uma instalação limpa. Cada etapa é pré-requisito da seguinte.

| Passo | O que fazer | Onde |
|---|---|---|
| 0 | Compose no ar: PG, OpenBao, web | `deploy/compose/` |
| 1 | Migrações aplicadas com papel **dono** | `pnpm --filter web db:migrate` na raiz (o script define `NODE_PATH=./node_modules` para o `tsx` achar o pacote `postgres` de `apps/web`) |
| 2 | Confirmar saúde rasa (`/api/health` ok) | §Saúde abaixo |
| 3 | Executar bootstrap admin | §Bootstrap admin abaixo |
| 4 | Validar login pós-bootstrap | §Login abaixo |

Se qualquer passo falhar, **não avançar** para o seguinte antes de diagnosticar. Ver §Problemas conhecidos.

### Ledger da `0024` em banco que já a aplicou

Antes do passo 1 num banco existente, ler `schema_migrations` da versão `0024_catalogo_fabricantes.sql`. Esta leitura não declara o banco pronto para deploy.

- Checksum ausente: o migrador sela o arquivo atual. Isso não comprova qual texto histórico foi executado.
- Checksum igual ao arquivo atual: a verificação normal segue.
- Checksum preenchido e diferente: a migração para. A `0045` não corrige essa divergência.
- Diante da divergência, interromper o deploy e preservar a evidência. Não limpar, substituir nem recalcular o checksum no banco. Não repor automaticamente uma versão histórica do arquivo.
- Reconciliar exige identificar a versão realmente aplicada e aprovar um procedimento específico.

---

## Saúde (web)

Rota canônica da aplicação **nesta instalação lab (`lab-a`)**: o Compose publica a
web **somente em loopback** (`127.0.0.1:3000` — B-033). Não use `0.0.0.0:3000`.

```bash
# Na própria VM
curl -fsS "http://127.0.0.1:3000/api/health"
```

### Túnel SSH (acesso remoto ao painel)

Com o bind em loopback, o painel **não** responde pela interface LAN. De uma estação
confiável:

```bash
ssh -N -L 3000:127.0.0.1:3000 <usuario>@<hostname-ou-endereço-da-vm-dev-a>
```

Depois, no browser/local: `http://127.0.0.1:3000/login`. Encerrar o túnel ao terminar
(Ctrl+C no `ssh -N`). **Não** reabrir `0.0.0.0:3000` por conveniência.

- **Não** usar `/api/healthz` na web (caminho morto / SC-006).
- Probe do **worker** permanece `/healthz` no contrato do worker — não confundir com a web.
- Persistência (banco/cofre/trilha): `GET /api/health/components` com sessão — detalhe em `RECOVERY.md`.

Resposta esperada: JSON com `status` saudável (ex. `vivo` / `ok`). Qualquer 5xx ou timeout indica que o processo não está saudável; não prosseguir para o bootstrap.

---

## Bootstrap admin

Fora da UI. Script administrativo (sem argumentos; segredo só no TTY):

```bash
# Raiz do repositório; stack e migrações já aplicados
./db/maintenance/provision_demo_org.sh
```

| Artefato | Papel |
|---|---|
| `db/maintenance/provision_demo_org.sh` | Wrapper bash; sem argumentos |
| `db/maintenance/provision_demo_org.ts` | Implementação TypeScript invocada pelo wrapper |

**Não**: passar senha em argv; versionar senha; colar segredo em log/ticket/evidência/IA.

### Verificação pós-bootstrap

Após o script terminar sem erro:

1. O script **não deve ter impresso** o valor do segredo — apenas confirmação de criação.
2. Guardar login + senha no cofre operacional **fora do repositório** antes de qualquer outra ação.
3. Validar login via §Login abaixo — se o POST retornar `401`, o provisionamento não foi concluído corretamente.

---

## Login (contrato D1)

```
POST /api/auth/login
```

| Cliente | Resposta |
|---|---|
| Navegador (`Accept: text/html` ou `X-NetOps-Client: browser`) | `303` + `Location` (1 / N / 0 pares → escopo, seletor ou `/sem-escopo`) |
| API / programático | `204` sem corpo; cookie de sessão; **sem** depender de `Location` |

Proibido: `204` + `Location` como redirect de browser. Zero pares com credencial válida ≠ `401` de credencial; a sessão é criada e o usuário fica em `/sem-escopo` (D2).

Contrato completo: `specs/0041-hardening-producao-acesso/contracts/product-api-v1-41-auth.yaml`.

---

## Problemas conhecidos

| Sintoma | Causa provável | Ação |
|---|---|---|
| `curl /api/health` retorna 5xx ou timeout | Processo web não iniciado ou migrações não aplicadas | Verificar logs do Compose; aplicar migrações (passo 1) |
| Bootstrap falha com erro de permissão de banco | Papel `dono` não disponível ou migrações pendentes | Confirmar que `db:migrate` rodou com o papel correto antes do wrapper |
| Login retorna `401` após bootstrap | Script finalizou com erro silencioso | Verificar saída do script; executar novamente com TTY limpo |
| Worker aparece em `GET /api/health/components` como indisponível | mTLS ou variável de ambiente do worker incorreta | Verificar configuração do Compose do worker; este runbook cobre só a web |

---

## Ver também

- [Quickstart 4.1](../../specs/0041-hardening-producao-acesso/quickstart.md)
- [RECOVERY.md](../../deploy/compose/maintenance/RECOVERY.md)
- [ADR-0027 — bootstrap PostgreSQL sem superusuário runtime](../../docs/adr/0027-bootstrap-postgresql-sem-superusuario-runtime.md)
