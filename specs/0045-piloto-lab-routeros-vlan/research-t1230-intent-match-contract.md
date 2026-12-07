# T1230 — Design contract: matching NL → bridge-vlan (RouterOS)

**Status**: ✅ Implementado em W3 (T1230) — `apps/web/lib/automacao/routeros-vlan-intent-match.ts`  
**Data**: 2026-09-15  
**Fontes**: `spec.md` US-R1 + SC-131 · `contrato-tecnico-routeros-vlan.md` · `plan.md` W3 · ADR-0037/0038 · `routeros-vlan-precheck.ts` · `pipeline.ts` · delta API v3

---

## 1. Ativação do matching

Matching **determinístico** (sem LLM) só entra se **ambas** forem verdadeiras:

1. **Plataforma RouterOS** — `device.platform_id` normalizado via `normalizarPlataformaRouterOs` / equivalente:
   - `routeros` | `mikrotik` | `mikrotik_routeros` → `routeros`
2. **Palavras-chave VLAN no intent** — regex de ativação (case-insensitive):
   - `/\b(vlan|vlans)\b/i`  
   - PT aceitos como sinônimo de gatilho: `\b(vlan|vlans|bridge[-\s]?vlan)\b/i` (opcional estender; mínimo = `vlan|vlans`)

Se falhar (1) ou (2) → **não** popular bridge-vlan; manter comportamento atual `parameters: {}` (ver §7).

`command_class` implícita do plano = `vlan` quando o match RouterOS+VLAN produzir parâmetros (impacto/action `vlan:routeros:…`).

---

## 2. Extração (regex / padrões) — PT + EN

Após ativação, extrair campos do modelo D-7-05 B. Valores de iface/bridge devem bater `^[A-Za-z0-9_.-]+$` (max 64); `name` `^[A-Za-z0-9_./-]+$`.

| Campo | Padrões (aplicar em ordem; 1º match ganha) | Notas |
|-------|---------------------------------------------|--------|
| **vlan_id** | `/\b(?:vlan\s*)?#?\s*(\d{1,4})\b/i` · `/\bid\s*[:=]?\s*(\d{1,4})\b/i` · `/\bvlan[-\s]?id\s*[:=]?\s*(\d{1,4})\b/i` | Parse → `number`. Faixa lab **3000–3010** validada no chain (§4), não no regex. |
| **bridge** | `/\bbridge\s*[:=]\s*["']?([A-Za-z0-9_.-]{1,64})["']?/i` · `/\bna\s+bridge\s+["']?([A-Za-z0-9_.-]{1,64})["']?/i` · `/\bbridge\s+["']?([A-Za-z0-9_.-]{1,64})["']?/i` | Obrigatório presente e absent. |
| **name** | `/\bnome\s*[:=]?\s*["']?([A-Za-z0-9_./-]{1,64})["']?/i` · `/\bname\s*[:=]?\s*["']?([A-Za-z0-9_./-]{1,64})["']?/i` | Obrigatório se `state=present`. |
| **tagged** | `/\btagged\s*[:=]\s*\[?([A-Za-z0-9_.,\s/-]+)\]?/i` · `/\bportas?\s+tagged\s*[:=]?\s*([A-Za-z0-9_.,\s/-]+)/i` · `/\btagged\s+(?:em|em\s+)?([A-Za-z0-9_.,\s/-]+)/i` | Split `,` / whitespace; trim; max 16. Obrigatório non-empty se present. |
| **untagged** | Mesmos moldes com `untagged` / `portas?\s+untagged` / `acesso` | Default `[]` se omitido. |
| **state** | absent se `/\b(remover|apagar|deletar|excluir|absent|ausente)\b/i`; senão **present** (criar/adicionar/garantir implícito) | Enum `present` \| `absent`. |
| **comment** | opcional `/\bcoment[aá]rio\s*[:=]?\s*["'](.{1,128}?)["']/i` | Só se presente; max 128. |

**Ambiguidade de bridge**: se ≥2 capturas distintas de bridge → **não** inventar merge; falha matching com código `bridge_vlan_ambigua` (conflict `error`) — alinhado ao probe 7 do contrato (ambiguidade de identidade bridge-vlan).

Módulo sugerido: `apps/web/lib/automacao/routeros-vlan-intent-match.ts`  
Assinatura sugerida:

```ts
export type MatchRouterOsVlanResult =
  | { matched: false }
  | { matched: true; ok: true; value: RouterOsBridgeVlanParams }
  | { matched: true; ok: false; codigo: string };

export function matchRouterOsBridgeVlanIntent(
  intent: string,
  platformId: string | null | undefined,
): MatchRouterOsVlanResult;
```

---

## 3. Fail codes (matching + chain validate)

| Código | Quando no matching/chain | HTTP (precheck/API) |
|--------|--------------------------|---------------------|
| `parametro_invalido_lab_routeros_vlan` | Shape incompleto (present sem name/tagged), tipos, chars inválidos, props extras, listas >16 | 422 |
| `routeros_vlan_id_invalido` | `vlan_id` inteiro fora de **3000–3010** (ou não-inteiro tratado como parametro_invalido se não for number) | 422 |
| `routeros_bridge_ausente` | Bridge vazia/ausente após parse | 409 (precheck map) |
| `bridge_vlan_ambigua` | ≥2 bridges distintas no intent **ou** identidade ambígua | 409 |
| `nome_colisao` / `routeros_vlan_conflito` | **Não** do matcher NL; só pré-check I/O / conflito em equipamento | 409 |
| `routeros_interface_ausente` / `interface_fora_da_bridge` | **Não** do matcher; probes REST posteriores | 409 |

Matching **não** faz I/O. Códigos de acesso/host (`routeros_acesso_admin_falhou`, `routeros_host_identity_divergente`) ficam fora de T1230.

---

## 4. Chain: match → `validateRouterOsBridgeVlanParams`

Fluxo obrigatório em `generateMockPlan` / `actionFor`:

1. `r = matchRouterOsBridgeVlanIntent(intent, device.platform_id)`
2. Se `!r.matched` → `parameters: {}` (sem conflict de schema RouterOS)
3. Se `r.matched && !r.ok` → `parameters: {}` **ou** parcial proibido; preferir: conflict `severity: "error"` com `description` citando `r.codigo` (bloqueia submissão per US-R1)
4. Se `r.matched && r.ok` → **ainda assim** chamar  
   `validateRouterOsBridgeVlanParams(r.value)`  
   (fonte única de verdade W1; evita drift regex↔schema)
5. Se validate `ok: false` → conflict error com `codigo`; **não** gravar params inválidos no plano
6. Se validate `ok: true` → `parameters = r.value` (whitelist: bridge, vlan_id, state, name?, tagged, untagged, comment?)

Não duplicar regras de faixa/padrão fora do validator.

---

## 5. `generatePlan` + `platform_id`

**Hoje** (`pipeline.ts`): `SELECT id, name, management_address, validation_state, archived_at` — **sem** `platform_id`; sempre `parameters: {}`.

**T1230 exige**:

```sql
select id, name, management_address, validation_state, archived_at, platform_id
  from device
 where id = ${deviceId}
```

`DeviceContext.platform_id?: string | null` e uso em `isRouterOs` / `matchRouterOsBridgeVlanIntent`.

---

## 6. Shape `SafePlanParameters` em sucesso

Tipo já em `types.ts` (W1). Sucesso **present** (exemplo canônico):

```json
{
  "bridge": "bridge1",
  "vlan_id": 3005,
  "state": "present",
  "name": "vlan3005",
  "tagged": ["ether2"],
  "untagged": []
}
```

Sucesso **absent** (mínimo):

```json
{
  "bridge": "bridge1",
  "vlan_id": 3001,
  "state": "absent",
  "tagged": [],
  "untagged": []
}
```

`action` sugerida: `vlan:routeros:present id=3005 name=vlan3005` (rascunho L5063).  
`impact_summary`: texto de revisão humana + pré-check AWX (sem config bruta/segredo).

`additionalProperties` efetivo = false no validator (só chaves allowlist).

---

## 7. Non-RouterOS / sem keyword VLAN

| Caso | `parameters` |
|------|----------------|
| Intent sem `vlan`/`vlans` | `{}` |
| `platform_id` cisco_ios_xe / fortios / outro | `{}` **neste incremento** (T1230 = device routeros; não reabrir matching IOS-XE) |
| RouterOS + VLAN + validate OK | objeto bridge-vlan |
| RouterOS + VLAN + validate FAIL | `{}` + conflict error (ou plano sem params tipados) |

Sim: **non-RouterOS permanece `parameters: {}`**.

---

## 8. Exemplos concretos

### Sucesso

1. **Present completo**  
   Intent: `Criar vlan 3005 nome vlan3005 na bridge bridge1 tagged ether2`  
   → `{ bridge:"bridge1", vlan_id:3005, state:"present", name:"vlan3005", tagged:["ether2"], untagged:[] }`

2. **Present com untagged**  
   Intent: `Garantir VLAN 3010 name lab3010 bridge=bridge1 tagged=ether2,sfp1 untagged=ether5`  
   → present com tagged `["ether2","sfp1"]`, untagged `["ether5"]`

3. **Absent**  
   Intent: `Remover vlan 3001 da bridge bridge1`  
   → `{ bridge:"bridge1", vlan_id:3001, state:"absent", tagged:[], untagged:[] }`

### Falha (matching/chain)

4. **vlan fora da faixa**  
   `Criar vlan 42 nome x bridge bridge1 tagged ether2`  
   → `routeros_vlan_id_invalido`

5. **present sem tagged**  
   `Criar vlan 3005 nome vlan3005 bridge bridge1`  
   → `parametro_invalido_lab_routeros_vlan`

6. **sem bridge**  
   `Criar vlan 3005 nome vlan3005 tagged ether2`  
   → `routeros_bridge_ausente`

7. **duas bridges**  
   `Criar vlan 3005 bridge bridge1 e também bridge bridge2 tagged ether2 nome vlan3005`  
   → `bridge_vlan_ambigua`

8. **plataforma errada**  
   Device `cisco_ios_xe`, intent com vlan 3005…  
   → `parameters: {}` (sem match RouterOS)

9. **sem keyword vlan**  
   RouterOS, `ajustar porta ether2`  
   → `parameters: {}`

---

## 9. Lacunas atuais (baseline)

- `pipeline.ts`: sem parse; sem `platform_id` no SELECT.  
- Rascunho histórico só extraía vlan_id/name/state — **insuficiente** para D-7-05 B (falta bridge/tagged/untagged + chain validator).  
- T1230 ainda `[ ]` em `tasks.md`; W3 bloqueado operacionalmente até wave explícita.

---

## 10. Knowledge-base labels

`T1230` · `routeros-vlan-intent-match` · `matchRouterOsBridgeVlanIntent` · `validateRouterOsBridgeVlanParams` · `SafePlanParameters` · `D-7-05-B` · `bridge_vlan_ambigua` · `parametro_invalido_lab_routeros_vlan` · `routeros_vlan_id_invalido` · `W3-RosVlan` · `SC-131`
