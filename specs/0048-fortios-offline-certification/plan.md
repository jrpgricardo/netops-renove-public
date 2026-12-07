# Plano: 0048 certificação offline F2 Forti

## Abordagem

Estender o simulador HTTP local e o classificador puro já usados pelo F2 Address Object. A certificação é uma função sem I/O que combina os resultados já classificados.

Não altera playbooks HW, catálogo ativo, rotas live nem o formulário humano de 2026-09-25.

## Arquivos

- `deploy/compose/tests/simuladores/devices/servidor_fortios_policy.py`
- `deploy/compose/tests/simuladores/devices/test_servidor_fortios_address.py`
- `apps/web/lib/automacao/f2-fortios-address-convergence.ts`
- `apps/web/lib/automacao/f2-fortios-offline-cert.ts`
- `apps/web/tests/unit/f2-fortios-address-convergence.spec.ts`
- `apps/web/tests/unit/f2-fortios-offline-cert.spec.ts`

## Gates

Na `.82`: typecheck, lint da fatia, unit da fatia, pytest do simulador, gitleaks staged.

Coverage na `.80` depois da integração, porque o classificador de runtime mudou.

E2E na `.81` não se aplica: não há mudança de UI.
