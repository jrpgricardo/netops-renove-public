# Revisão de segurança — laboratório AWX (2026-09-13)

Escopo: evidência na VM `ubuntu@10.0.64.10` + código local. **Sem alteração de firewall. Sem commit.**

## Veredito

Controles de isolamento do lab estão alinhados ao desenho W1/W2. Allowlist T1028/nftables de host **não** foi aplicada. Riscos residuais: callback HTTP sem mTLS (esperado pré-T1043) e bridge lab com `Internal=false` (isolamento por ausência de rede compartilhada com produção, não por flag `internal`).

## 1. Portas só em 127.0.0.1 (18500 / 18470 / 18480)

| Fonte | Evidência |
|---|---|
| YAML | `docker-compose.awx-lab.yml`: `127.0.0.1:${…:-18500}:8080`, `…18470…`, `…18480…` |
| VM `ss -lntp` | `LISTEN … 127.0.0.1:18500`, `:18470`, `:18480` |
| VM containers | `compose-awx-lab-api-1 127.0.0.1:18500->8080`; sims `18470`/`18480` idem |

**OK** — nenhuma publicação em `0.0.0.0`.

## 2. T1028 / nftables / allowlist de host NÃO aplicadas

- `docs/runbooks/awx-lab-allowlist-proposta.md`: cabeçalho **NÃO APLICAR**; rascunhos explícitos.
- YAML lab: "proposta, NÃO aplicada"; "NÃO abre nenhuma porta no firewall persistente do host".
- VM: `grep` em `deploy/host-firewall/*.conf` e `tests/*.conf` → `NO_AWX_IN_HOST_FIREWALL_CONFS`.
- Regras `nft` vistas para `172.31.253` / portas lab são **cadeias Docker** (DNAT/masquerade/`netops-awxlab0`), não patch T1028/`netops-isolation.sh`/`allowlist-validacao-awx-lab.conf`.

**OK** — proposta permanece só proposta.

## 3. Compose lab ≠ produção

- Cabeçalho: SEPARADO de `docker-compose.yml`; **NUNCA** `-f` combinado (D-6-02 A).
- `rg` em `docker-compose.yml` de produção → `NO_MATCH_IN_PROD_COMPOSE`.
- Runtime: projeto/containers `compose-*-awx-lab*` / sims; rede `compose_netops-awx-lab`.

**OK**.

## 4. `.env` lab não versionado; sync protege

- `git check-ignore -v` → `.gitignore:15:.env` cobre `deploy/compose/awx-lab/.env`.
- `git ls-files` → pathspec não conhecido (não versionado).
- `deploy/scripts/sync-to-validation-vm.sh`: `--filter='P deploy/compose/awx-lab/.env'` (+ `.env.*`) e `--exclude 'deploy/compose/awx-lab/.env'`.

**OK**.

## 5. Callback HTTP best-effort sem mTLS

- Código: `tower_api.py::_callback_best_effort` — `urllib` POST JSON, docstring "Sem mTLS".
- Doc: `docs/runbooks/awx-lab-pki-callback.md` — estado W1/W2; rota real exige mTLS + claim; POST atual seria `canal_nao_autenticado` (401). T1043 NÃO implementado.

**Risco residual aceito no corte:** callback não autentica canal; integração ponta a ponta ainda não segura.

## 6. Rede `172.31.253.0/24` isolada no Compose

- YAML: rede `netops-awx-lab`, bridge `netops-awxlab0`, subnet `172.31.253.0/24`; IPs fixos `.10`/`.20`/`.21`.
- VM: `Subnet=172.31.253.0/24`, `Internal=false`, bridge `netops-awxlab0`.
- Isolamento vs produção: **sem** attach a `netops-data`/`netops-edge` (ausência de rede compartilhada), conforme ADR-0033/0036 e allowlist-proposta.

**OK** com nota: `Internal=false` + masquerade Docker → egress host possível; não equivale a attach em redes de produção.

## Riscos residuais (não corrigidos neste corte)

1. Callback lab → web sem mTLS/claim (pré-T1043); se URL apontar para rota interna, falha fechada 401 — se apontar para destino não mTLS, superfície HTTP em claro.
2. Portas só em loopback da VM; acesso remoto depende de SSH/túnel (fora do Compose).
3. Bridge lab não é `internal: true`; isolamento é por topologia Compose, não por bloqueio total de egress.
4. Allowlist host continua pendente de autorização nomeada (D-6-08) se Opção A/B de callback exigir exceção nft.

## Fontes / labels de busca (context-mode)

`compose-ports-yaml`, `vm-ss-ports`, `vm-nft-allowlist`, `vm-network-nft-detail`, `allowlist-proposta`, `pki-callback-doc`, `tower-callback-snippet`, `sync-env-protect`, `compose-prod-no-awx`, `compose-header-isolation`
EOF 2>&1
