# Contrato técnico — Lab VLAN write RouterOS (RB5009)

**Status**: Planejamento · **Data**: 2026-09-15  
**Origem**: especialista RouterOS + D-7-05 **B** aprovado  
**Alinhamento**: D-7-05 **B** (bridge VLAN filtering); vendor/platform canônico = `routeros`

Escopo: **lab only**. Transporte: HTTPS REST `/rest/...` + **HTTP Basic Auth** (`https_basic`:
usuário/senha no OpenBao; paridade `apps/worker/netops_worker/devices/routeros.py`). Playbook AWX
catalogado apenas — sem CLI/raw.

---

## 1. Parameter schema (JSON Schema sketch)

Modelo **aprovado (D-7-05 B)** = bridge-vlan (L2) com tagged/untagged, alinhado à RB5009.
**Não** usar somente `/interface/vlan` neste piloto.

```json
{
  "$id": "netops.lab.routeros.vlan.v1",
  "type": "object",
  "additionalProperties": false,
  "required": ["vlan_id", "state", "bridge"],
  "properties": {
    "vlan_id": {
      "type": "integer",
      "minimum": 3000,
      "maximum": 3010,
      "description": "Allowlist lab D-7-10; fora da faixa → routeros_vlan_id_invalido"
    },
    "state": { "enum": ["present", "absent"] },
    "bridge": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64,
      "pattern": "^[A-Za-z0-9_.-]+$"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 64,
      "pattern": "^[A-Za-z0-9_./-]+$"
    },
    "tagged": {
      "type": "array",
      "minItems": 1,
      "maxItems": 16,
      "items": { "type": "string", "minLength": 1, "maxLength": 64 }
    },
    "untagged": {
      "type": "array",
      "maxItems": 16,
      "items": { "type": "string", "minLength": 1, "maxLength": 64 },
      "default": []
    },
    "comment": { "type": "string", "maxLength": 128 }
  },
  "allOf": [
    {
      "if": { "properties": { "state": { "const": "present" } } },
      "then": { "required": ["name", "tagged"] }
    }
  ]
}
```

Mutação catalogada (única escrita no modelo bridge):

- **present**: `PUT`/`PATCH` `/rest/interface/bridge/vlan`
- **absent**: `DELETE` após lookup por `bridge` + `vlan-ids`
- `/rest/interface/vlan` (interface L3) = **fora do piloto** (D-7-05 B)

---

## 2. Pré-check (fail-closed, só GET até mutação) — web **e** playbook (D-7-09)

| # | Probe | Fail code |
|---|-------|-----------|
| 1 | lab_class + allowlist + vendor_write | `alvo_nao_laboratorio` / `fora_do_piloto` / `policy_conflict` |
| 2 | `GET /rest/system/resource` Basic (`https_basic`) | `routeros_acesso_admin_falhou` / `unreachable` |
| 3 | Fingerprint TLS | `routeros_host_identity_divergente` |
| 4 | Schema + vlan_id ∈ 3000–3010 | `parametro_invalido_lab_routeros_vlan` / `routeros_vlan_id_invalido` |
| 5 | Bridge existe | `routeros_bridge_ausente` |
| 6 | Ifaces tagged/untagged na bridge | `routeros_interface_ausente` / `interface_fora_da_bridge` |
| 7 | Confirmação no plano + ausência de conflito | `routeros_vlan_conflito` / `nome_colisao` / `bridge_vlan_ambigua` |
| 8 | Backup / playbook homologado | `backup_ausente` / `playbook_nao_catalogado` |

---

## 3. Pós-check (somente leitura)

Fail: `pos_checagem_divergente_routeros_vlan`

1. `GET /rest/interface/bridge/vlan` — present: 1 entry coerente; absent: 0  
2. Bridge ainda habilitada (sem mutar)  
3. Reachability `GET /rest/system/resource`  
4. **Não**: ping, `/tool`, export, script, reboot

---

## 4. Idempotência / conflito

- present + mesmos bridge+vlan-ids+tagged/untagged → noop sucesso  
- present + vlan-id existe com tagged diferente → **não** merge silencioso → conflito  
- absent já ausente → sucesso idempotente  
- absent com tagged além do pedido → conflito (não apagar VLAN compartilhada)

---

## 5. MUST NOT

`/terminal`, SSH raw, reset, reboot, users/certs, firewall/NAT/DHCP/VPN, criar/destruir bridge,
remover uplink/mgmt, `vlan-id=1`, URI fora do catálogo, escrita só via `/interface/vlan`.

---

## 6. Simulador vs hardware

| | Simulador (opcional) | RB5009 lab (evidência principal) |
|--|----------------------|----------------------------------|
| Auth | Basic mock (`https_basic`) | REST TLS + fingerprint |
| Semântica | CRUD flat se existir | bridge-vlan real |
| Pre-check ports | stubs | portas reais na bridge |
| Gate | CI/VM opcional | só com auth HW nomeada; meta 3+1 |

---

## Nota

D-7-05 **B** fechou o modelo: bridge VLAN filtering. Alternativa `/interface/vlan`
não faz parte deste piloto.
