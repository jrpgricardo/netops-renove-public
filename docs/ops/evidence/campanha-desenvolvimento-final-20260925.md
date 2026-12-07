# Campanha de desenvolvimento — fechamento (2026-09-25)

**Tipo:** evidência sanitizada de campanha  
**Escopo:** laboratório NetOps · **sem** release remoto · **sem** push  

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25 |
| HEAD_inicial | `1184a6c` |
| HEAD_final | `ce8e0e8` |
| branch | `main` |
| ahead_origin | 193 |
| working_tree | limpa após fechamento |

## Veredito

**Desenvolvimento implementável esgotado no tip** — pendências restantes são **externas/humanas/infra**.

Forti F2 código/sim: **`DEV_READY_PENDING_LIVE_PREREQUISITES`**.

## Subagentes e merges locais

| Agente | Branch | Merge |
|--------|--------|-------|
| A SDD | `feature/sdd-spec-reconciliation` | sim |
| B Forti sim | `feature/f2-forti-simulation-hardening` | sim |
| C Segurança | `feature/f2-security-control-hardening` | sim |
| D UX | `feature/readiness-ux-campaign` | sim |
| E Catálogo | `feature/catalog-contract-hardening` | sim |
| G Docs | `docs/release-readiness-reconciliation` | sim |
| F Coverage | tip `53d7036` em `.80` | N/A |
| H Segurança final | parecer | em curso |
| Integrador | T1421 AWX rebuild `.81` | `29b2c62` |

## Gates

| Gate | VM | Resultado |
|------|-----|-----------|
| typecheck / lint | `.82` | **PASS** |
| test:unit (993) | `.82` | **PASS** |
| test:contract (330) | `.82` | **PASS** |
| worker gates | `.82` | **PASS** |
| trace:check | `.82` | **PASS** |
| hash_playbooks.sh --check | `.82` | **PASS** (`b82039c0` / `75990095`) |
| gitleaks staged (fatia) | `.82` | **PASS** |
| sim pytest address | `.82` | **PASS** (11) |
| coverage:gate | `.80` | **PASS** · 80.52% · 2279 testes · tip `53d7036` |
| E2E/axe | `.81` | **FAIL ambiental** (4) · catálogo UI sem opção `cml` / painel F1 Forti ausente — fora da fatia campanha; UX F2 coberta por unit+contract |
| AWX container hashes | `.81` | **PASS** T1421 |

## Pendências externas (não bloqueiam código)

| Código / item | Owner | Critério de desbloqueio |
|---------------|-------|-------------------------|
| `PENDING_RO_CREDENTIAL_RESEED` | humano / cofre UI | RO vault operacional (sem kv get no chat) |
| `PENDING_SOD_EXECUTOR` | humano | 3º executor SoD + §6 formulário |
| Janela SC-FTG-W | humano | janela UTC válida no pré-voo |
| T1422 `content_hash` PG | `admin_plataforma` | homologar nova versão `75990095…` (não sobrescrever) |
| T1407 live 3+1 | humano+lab | pré-voo GO após RO/SoD/janela |
| B-037-E3 | offline | `PENDING_OFFLINE` |
| iosxe-ro F2 | N/A | permanece `F2_UNSUPPORTED_ON_IOL` |

## Confirmações

- Sem push · sem produção · sem segredo em Git/evidência  
- Sem mutação live Forti/CML/RouterOS não autorizada  
- `.80` e `.81` não em paralelo  
- `.86` não tratada como Linux  
