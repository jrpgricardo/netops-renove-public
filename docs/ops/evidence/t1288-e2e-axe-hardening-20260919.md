# T1288 — E2E Playwright + axe (hardening SC-134) — 2026-09-19

**Resultado:** `pass` (fatia alvo + retries)  
**Harness:** Playwright em `lab-a` (`.82`) com Testcontainers locais  
**AWX Lab `.81`:** catálogo/rebuild T1287 (simuladores); **sem** escrita RB5009  
**B-037:** não executado

## Specs alvo

| Spec | Resultado | Nota |
|------|-----------|------|
| `automacao-sc134-ux.spec.ts` | pass + axe | banner SC-134 / gate fechado |
| `automacao.spec.ts` (Corte A) | pass | 8/8 após retry (2 falharam 1ª vez por **429** login) |
| `credenciais-destinos.spec.ts` | pass + axe | form credencial + destino |

## Gates a11y

axe embutido nos specs SC-134 UX e credenciais/destinos — **pass**.

## Residuais

- 1ª execução acumulou rate-limit de login (`10/60s`) → 429 em testes tardios; retry com cooldown **pass**.
- E2E AWX SC-133 completo na `.81` **não** reexecutado nesta sessão (stack AWX já validada em T1286/T1287; evitar compose paralelo).
