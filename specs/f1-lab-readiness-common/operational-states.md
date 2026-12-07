# Estados operacionais F1 — vocabulário comum

Estados **documentais e de produto** para sessões B-038 / gates SC-CML-R e SC-FTG-R.  
Não implicam coluna de banco neste pacote (sem migração).

Ordem típica (pode ramificar para `blocked_by_policy`):

```text
readiness
  → credential_pending | destination_pending | host_identity_pending
  → (validate) → validate_success | blocked_by_policy
  → (discovery) → validate_success | discovery_partial
  → (cleanup) → cleanup_confirmed
```

---

## Definições

| Estado | Significado | Próximo passo usual |
|--------|-------------|---------------------|
| **readiness** | Lab declarado na tarefa; VMs autorizadas vs proibidas escritas; specs/checklist lidos; **sem I/O** ainda ou só docs | Resolver pendentes abaixo |
| **credential_pending** | Device ou destino definido, mas alias RO OpenBao ausente, kind errado, ou auth PM (D-CML-02 / D-F-02) não datada | Criar alias RO **fora** deste pacote, com auth |
| **destination_pending** | Credencial ok, mas cadastro device incompleto: org/ambiente ativo, tenant destino, vendor/platform, ou nó CML não mapeado ao device Inc 2 | Completar cadastro Inc 2 |
| **host_identity_pending** | Validate bloqueado até fingerprint TLS/SSH **confirmado** (explícito) — recusa TOFU silencioso | `host_identity.confirm` com hash truncado/política local |
| **validate_success** | Probe RO verde com identidade pinada; `validation_attempt` registrado na evidência | Discovery RO |
| **discovery_partial** | Discovery retornou subset aceitável (ex. controller CML sem nó IOS-XE no escopo); **não** equivale a pass de gate se PM exigir inventário completo | Completar escopo ou aceitar partial documentado |
| **blocked_by_policy** | RBAC, allowlist apply não autorizado, overlap SC-134 WRITE, produção, ou aborto § prep F1 | Escalar PM; **não** contornar |
| **cleanup_confirmed** | Trap allowlist executado (se houve apply nomeado); sessão encerrada; stubs atualizados; nenhum WRITE residual | Arquivar evidência sanitizada |

---

## Mapeamento por alvo

| Alvo | Estados mais frequentes antes de validate |
|------|-------------------------------------------|
| Controller CML | `readiness` → `credential_pending` (JWT RO) — device Inc 2 opcional para controller-only |
| Nó IOS-XE | `destination_pending` (device + par lab) → `host_identity_pending` (SSH FP) |
| Forti appliance | `credential_pending` (`api_token` RO) → `host_identity_pending` (TLS) → nunca `destination_pending` por “SSH Ubuntu” |

---

## Campo sugerido em evidência

Incluir `operational_state` final (ou lista de transições) no stub pós-sessão — ver [`evidence-model-sanitized.md`](./evidence-model-sanitized.md).

**Pass de gate SC-CML-R / SC-FTG-R**: `validate_success` + discovery conforme AC-F1 + `cleanup_confirmed` quando allowlist temporária existiu.
