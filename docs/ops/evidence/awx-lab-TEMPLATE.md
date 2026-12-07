# Template — evidência sanitizada AWX lab

**Data UTC:** YYYY-MM-DD  
**Projeto Compose:** `netops-awx-w3-validation` (ou nome do ensaio)  
**Estado efêmero:** `/tmp/…` (fora do Git)  
**Inventário VM:** `docs/runbooks/topologia-vms-netops.md` — declarar autorizadas/proibidas; **não** colar `.env`.

## Checklist de ensaio

| Ensaio | pass/fail/skip | Nota sanitizada |
|--------|----------------|-----------------|
| Callback live mTLS + claim A | | |
| SC-119 E2E/axe | | |
| D-6-11 (10 idas + 4 rollbacks) | | |
| Worker gates | | |
| coverage:gate | | |
| T1028 apply | | |
| T1028 remove (obrigatório) | | |

## Rede (opcional)

Documentar CIDRs/bridges do ensaio **sem** colar `.env`, material PKI, tokens AWX nem claims.

## Proibido neste arquivo

Segredos, tokens AWX, Bearer, connection strings, claims JWT, dumps OpenBao/PG,
certificados privados / PEM / PKCS#12, `.env`, fingerprint TLS completo, IP de bancada
hardware, saída bruta Playwright/psql/bao com cookie ou dados de tenant.
Este stub **não** autoriza SC-134, RB5009, W5 nem `.85`/`.86`.

## Assinatura

- **Operador de Plataforma:** ________________  
- **Data UTC:** ________  
