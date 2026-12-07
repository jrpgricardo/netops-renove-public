# F1 — SSH BatchMode .80/.81 pós-reboot (2026-09-20)

**Origem:** `lab-a` (.82)  
**Alvos:** `netops-integration` (.80), `netops-e2e-lab` (.81)  
**Comando:** `ssh -o BatchMode=yes -o ConnectTimeout=5 ubuntu@<alvo> 'hostname'`

## Resultado

| Alvo | Hostname retornado | BatchMode | EXIT |
|------|--------------------|-----------|------|
| 10.0.2.80 | `netops-integration` | **OK** | 0 |
| 10.0.2.81 | `netops-e2e-lab` | **OK** | 0 |

## Diagnóstico / reparo

Não necessário. Cliente `~/.ssh/config` já adequado após correção prévia; remotes inalterados.

## Liberação operacional

SSH BatchMode verde desbloqueia execução remota de `coverage:gate` em `.80` e E2E em `.81` (sem senha interativa). Esta evidência **não** reexecuta esses gates.

## Proibido neste arquivo

Senhas, tokens, IdentityFile paths com material sensível, fingerprints completos, dump de `~/.ssh`, cópia de chaves.
