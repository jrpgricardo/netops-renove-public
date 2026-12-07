# Batfish — workspace offline e motor ausente

**Branch**: `feature/napalm-get-facts`  
**Status**: fatia local. Sem lab, sem motor Batfish live, sem gate obrigatório de mudança.

## Critério

PRD §6 — workspace por escopo, casos de teste iniciais e relatório com limitações explícitas.
Enquanto o motor não estiver disponível no ambiente, a plataforma **não inventa** sucesso/falha de
análise: registra snapshot e tentativa com outcome `motor_ausente`.

## Contrato

- Tabelas `batfish_workspace`, `batfish_snapshot`, `batfish_validation` com RLS org+env.
- Snapshots guardam metadados (rótulo, site, device_ids) — **sem** configuração bruta nem segredo.
- Casos: `reachability`, `rota`, `interface_critica`.
- `batfish.read` / `batfish.snapshot.create` / `batfish.validate`.
- Validar sem motor → `outcome = motor_ausente` + limitações; nunca `sucesso`.
- UI `/batfish` informa cobertura e que resultado positivo (quando houver motor) não substitui revisão.
- Fora: conector Batfish live, parsing real, gate bloqueante de aprovação AWX, retenção de config bruta.
