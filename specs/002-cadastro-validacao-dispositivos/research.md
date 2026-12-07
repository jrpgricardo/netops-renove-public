# Research — Cadastro e Validação de Dispositivos (Incremento 2)

**Data**: 2026-08-31 · **Fase 0** do [plan.md](./plan.md)

Decisões aprovadas pelo responsável pelo produto em 2026-08-31. Registra o que foi escolhido, o que
foi rejeitado, e o que permanece dos insumos `4f772e5` (R8, R9, R11).

---

## D1 · Faseamento de fabricantes

**Decisão**: catálogo declara **quatro** vendors desde o início; implementação e validação real
**Fase A** (Cisco IOS-XE, FortiOS), depois **Fase B** (Junos, RouterOS).

**Racional**: reduz risco de merge sem adiar SC-004 do piloto; operador vê catálogo completo na UI.

| Plataforma | Fase | Métodos | Descoberta (read-only) |
|---|---|---|---|
| Cisco IOS-XE | A | SSH senha, SSH chave | `show version`, contagem interfaces |
| FortiOS | A | SSH senha/chave, API HTTPS token | `get system status`, interfaces |
| Junos | B | SSH senha/chave | `show version` |
| RouterOS | B | SSH senha/chave | `/system resource print` |

**Rejeitado**: entregar só dois no catálogo — quebraria FR-002 e UX multivendor prometida.

---

## D2 · Allowlist em três camadas (ADR-0020)

**Decisão**: host firewall + `authorized_destination` + fixação DNS na conexão; negar por padrão.

**Racional**: 1B provou que allowlist só de instalação não responde "este tenant autorizou este /24?".

**Operação**: ao cadastrar destino na camada 2, runbook exige entrada correspondente na camada 1.

---

## D3 · Redis (ADR-0006 ativada)

**Decisão**: quinto serviço com persistência (`appendonly yes`); chaves:

- `jti:{id}` → resultado serializado, TTL ≥ validade da claim
- `lock:device:{device_id}` → TTL = 2× timeout validação

**Falha fechada**: Redis down → worker recusa; saúde + alerta.

**Rejeitado**: PostgreSQL para jti — perfil de carga misturado com trilha (ADR-0006 original).

---

## D4 · Segunda exceção de segredo (ADR-0019)

**Decisão**: `lib/devices/secret-bridge.ts` separado de conectores; sete guardas.

**Rejeitado**: generalizar módulo único — risco de segundo chamador cruzado.

---

## D5 · Classificação de falhas (R8 → ADR-0021)

**Decisão**: onze categorias FR-013; precedência TLS > timeout (herda ADR-0017).

**R8 preliminar**: incorporado. Mensagens acionáveis por categoria em `states.ts`.

---

## D6 · Redação na saída (R9)

**Decisão**: sanitização **na origem** no worker (`sanitize.py`); padrões:

- Cisco: `password`, `secret`, `key`
- FortiOS: `token`, `passwd`
- Junos/RouterOS: equivalentes

Saída bruta: permissão `device.raw_output.read`; retenção curta.

---

## D7 · Estratégia de descoberta (R11)

**Decisão**: descoberta **síncrona** no mesmo job após validação bem-sucedida (não fila separada no MVP).

**Limitação**: combinação Fase B sem parser → campos `unavailable`, veredito conectividade permanece sucesso (FR-022).

**Rejeitado**: varredura de rede / descoberta automática — fora dos Limites de Escopo.

---

## D8 · Claim enriquecida (FR-029–FR-032)

Campos adicionais na claim de validação:

```json
{
  "sub": "<user_id>",
  "scope": { "org_id", "environment_id" },
  "device_id": "<uuid>",
  "credential_version": 3,
  "jti": "<uuid>",
  "actions": ["device.validate"],
  "exp": "<epoch>",
  "correlation_id": "<uuid>"
}
```

Tolerância de relógio: reutilizar `TOLERANCIA_RELOGIO_SEGUNDOS` do 1A.2; teste `clock-drift` estendido.

**Insumo `/v1/validations` (probe-v1)**: **substituído** por `probe-v3.yaml` — v1 depreciado, v2 intacta.

---

## D9 · Integração Nautobot futura (Incremento 3)

**Ganchos deste incremento** (sem implementar sync):

- `inventory_state = pending_reconciliation`
- `origin = manual` (futuro: `nautobot_import`)
- `serial_number`, `reported_hostname` indexáveis
- Conector Nautobot (1B) permanece health-only
- Teste de ausência: sem `/api/devices/sync`, `/import`, `/promote`

---

## D10 · SC-002 — denominador e janela

**Decisão aprovada**:

- **Janela**: 30 dias contínuos por ambiente
- **Numerador**: tentativas com veredito ∈ FR-013 \ { success, interrupted }
- **Denominador**: todas as tentativas concluídas com falha classificada na janela
- **Excluídos**: `interrupted`, recusas de rate limit antes de executar, recusas de allowlist no cadastro

Medição: job agendado ou consulta administrativa — não bloqueia merge; alerta se < 95%.

---

## D11 · Rate limit por dispositivo

Curva idêntica ao login (FR-005): 5 tentativas, backoff 1/2/4/8 min, teto 15 min.

Persistência: contador em PostgreSQL por `(device_id)` ou Redis — preferir Redis para não misturar
com transação de auditoria; fallback PostgreSQL se Redis indisponível **recusa** validação (consistente
com falha fechada).

---

## D12 · Recuperação de validação órfã

Job `validation_orphan_recovery` no agendador existente (1A.2): varre `validation_state = validating`
com `started_at < now() - 2 * timeout`; transição + tentativa `interrupted`.

---

## D13 · Credencial compartilhada

Permitida (N:1). Rotação:

1. Query dispositivos vinculados com contagem
2. UI exige confirmação listando afetados
3. Rotaciona → todos → `validation_required`

Revogação: idem + credencial não selecionável para novos vínculos.
