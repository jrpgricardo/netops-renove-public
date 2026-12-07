# Runbook — PKI e callback mTLS do laboratório AWX

**T1023 / T1043.** ADR-0033, ADR-0035 (callback), ADR-0030, ADR-0010.

Decisões PM (2026-09-13), travadas para W3:

1. **Claim Opção A** — claim exclusiva de callback: `purpose=awx_callback`,
   audiência própria (`AWX_CALLBACK_CLAIM_AUDIENCE`, **nunca** `CLAIM_AUDIENCE`
   do worker), bind obrigatório a `execution_id`, TTL **35 min**
   (`TTL_AWX_CALLBACK_SEGUNDOS = 2100`).
2. **Rede-A** — só `awx-lab-api` dual-home em `netops-edge0`; simuladores
   permanecem apenas em `netops-awx-lab` (`172.31.253.0/24`).
3. **T1028** — allowlist temporária tagged (ver `awx-lab-callback-allowlist.sh`
   e atualização em `awx-lab-allowlist-proposta.md`).

## Fluxo ponta a ponta (W3)

1. Launch NetOps: INSERT `automation_execution` → `emitirClaimAwxCallback` →
   Tower `launch` com `callback_claim` + `execution_id` em memória do job.
2. Job termina no lab → `tower_api._callback_best_effort` faz `POST` **HTTPS**
   com mTLS (`AWX_LAB_CLIENT_{CERT,KEY,CA}`) e header `x-service-claim`.
3. Rota `/api/internal/automacao/awx/callback`: identidade mTLS
   (`awx.callback`) **e** `verificarClaimAwxCallback` (purpose, audiência,
   bind `execution_id`). Claim de worker é rejeitada.

## PKI

```bash
# Na VM, a partir de deploy/compose/pki (CA já existente da instalação):
bash issue.sh
# SERVICES inclui awx-lab:awx-lab → awx-lab.crt / awx-lab.key
```

DN esperado (`service_identity.subject_dn`, RFC 2253):

```
CN=awx-lab,OU=Servico,O=NetOps
```

`authorized_actions` deve incluir **somente** (ou ao menos) `awx.callback`.
Seed na VM de validação — não versionar certificado/chave.

Compose monta as folhas em `awx-lab-api` (RO). **Não** publicar 3443 no host.

### Dual-VM (T1278 · Rede-C)

Quando AWX está na `.81` e o web na `.82`, Rede-A (dual-home same-host) **não** alcança o web remoto. Usar:

- Allowlist temporária no **`.82`**: `sc134-callback-cross-vm.sh` (DNAT underlay `/32` → IP edge do `web`, sem Compose publish).
- Overlay: `docker-compose.awx-lab-dual-vm-callback.yml` (`extra_hosts` + `AWX_LAB_CALLBACK_URL=https://web:3443/...`).
- Leaf `awx-lab.key` na `.81` com dono **10101:10101** (uid do contêiner); CA alinhada à instalação do web — sem versionar nem copiar `.env`.
- Runbook: `docs/runbooks/t1278-callback-cross-vm.md`.

## Variáveis

| Variável | Papel |
|---|---|
| `AWX_CALLBACK_CLAIM_AUDIENCE` | Audiência da claim de callback (≠ `CLAIM_AUDIENCE`) |
| `AWX_LAB_CALLBACK_URL` | URL HTTPS do web na edge (ex. `https://web:3443/.../callback`) |
| `AWX_LAB_CLIENT_CERT/KEY/CA` | Caminhos no contêiner (defaults Compose) |

## Evidência esperada

- Callback com claim worker → 401/motivo de purpose/audiência.
- Callback com claim correta + mTLS → 2xx e execução atualizada.
- Replay / `execution_id` divergente → recusa.
- Sims **sem** IP em `netops-edge0`.
