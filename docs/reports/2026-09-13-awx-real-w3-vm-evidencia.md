# W3 VM evidência 2026-09-13T20:53Z

- SKIP_PROD=1
- DN lab: `CN=awx-lab,OU=Servico,O=NetOps`

## T1028 apply
```
aplicada: netops-awxlab-callback:permite
aplicada: netops-awxlab-callback:nega
--- status ---
=== DOCKER-USER (filtro awxlab-callback) ===
-A DOCKER-USER -s 172.31.253.0/24 -d 172.31.241.0/24 -p tcp -m tcp --dport 3443 -m comment --comment "netops-awxlab-callback:permite" -j ACCEPT
-A DOCKER-USER -s 172.31.253.0/24 -d 172.31.241.0/24 -m comment --comment "netops-awxlab-callback:nega" -j DROP
```

## Rede-A
- awx-lab-api dual-home: ver inspect acima
- sims fora da edge: ok

## Integração
```

 RUN  v2.1.9 /home/ubuntu/netops/apps/web

 ✓ tests/integration/awx-callback-mtls.spec.ts (5 tests) 132350ms
   ✓ POST /api/internal/automacao/awx/callback (mTLS) > identidade sem awx.callback: 403 690ms
   ✓ POST /api/internal/automacao/awx/callback (mTLS) > aceita callback e ignora org_id do corpo (escopo da claim) 688ms
 ✓ tests/integration/automacao-awx-real-isolation.spec.ts (23 tests) 301371ms
   ✓ T1026/T1070 — isolamento AWX Real (0043): automation_awx_instance > por IDENTIFICADOR DIRETO: A não alcança instância de B 546ms
   ✓ T1026/T1070 — isolamento AWX Real (0043): automation_inventory_binding > por IDENTIFICADOR DIRETO: A não alcança binding de B 334ms
   ✓ T1026/T1070 — isolamento AWX Real (0043): automation_playbook_alignment > por IDENTIFICADOR DIRETO: A não alcança snapshot de alinhamento de B 428ms

 Test Files  2 passed (2)
      Tests  28 passed (28)
   Start at  20:42:08
   Duration  331.73s (transform 6.94s, setup 0ms, collect 22.03s, tests 433.72s, environment 25ms, prepare 6.02s)

```

## Coverage
coverage_skipped_high_load load=7.14
