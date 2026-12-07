# Binding temporário WRITE — F2 CML IOS-XE (`SC-CML-IOSXE-W`)

**Helper**: `apps/web/lib/automacao/f2-cml-iosxe-write-binding.ts`  
**Uso**: Agente D (janela F2) · **≠** mutar nó · **≠** allowlist · **≠** ler cofre

## Por quê

`precheck.ts` exige `credential.alias === 'cml-iosxe-lab-write'` no
`device.credential_id` para slug HW CML. Em repouso o device (`iosxe-ro-lab`)
aponta para `cml-iosxe-lab-ro`. Este binding troca o ponteiro só na janela e
restaura RO depois (sucesso / falha / interrupt).

## Descoberta — update de `credential_id`

| Camada | Caminho | Auditoria |
|--------|---------|-----------|
| UI | `dispositivos-painel.tsx` → PUT `{ credentialId }` | via API |
| API | `PUT /api/devices/[id]` (`device.update`) | `device.update` (params: `device_id`, `host`) |
| Lib | `atualizarDispositivo` | idem; **marca `validation_required`** |

Para F2 **não** usar UI/API/`atualizarDispositivo` — quebraria o pré-check
(`validation_state === 'validated'`). O helper lab troca só o ponteiro.

## API / helper (sem senha em env/argv)

| Função | Efeito |
|--------|--------|
| `bindWrite(tx, escopo, atorId, corrId, deviceId)` | Aponta device → WRITE; devolve `previousCredentialId` (RO) |
| `restoreRo(tx, escopo, atorId, corrId, deviceId, previousCredentialId)` | Restaura RO; fail-closed se alias ≠ RO |
| `withF2CmlIosxeWriteBinding(..., fn)` | **Preferido** — `try/finally` com restore garantido |

Compat (mesma semântica): `bindF2CmlIosxeWriteCredential` /
`restoreF2CmlIosxeRoCredential`.

Constantes: `F2_CML_IOSXE_ALIAS_WRITE` (= `F2_CML_IOSXE_WRITE_ALIAS`),
`F2_CML_IOSXE_ALIAS_RO`, `F2_CML_IOSXE_LAB_CLASS`.

Guardas (fail-closed):

- platform ∈ `{ios-xe, cisco_ios_xe}`
- binding ativo `lab_cml_iosxe_vlan`
- alias WRITE ativo e **≠** RO
- primary pré-bind **é** RO
- update **não** marca `validation_required`
- pós-restore: primary **não** pode ser WRITE

Auditoria: `device.lab_write_binding` + espelho `device.f2_cml_iosxe_write_*`
— só ids/alias/host; **nunca** valor do cofre.

## Como o Agente D usa

Dentro de transação autenticada (`withRequestContext`), **sem** senha:

```ts
import { withF2CmlIosxeWriteBinding } from "@/lib/automacao/f2-cml-iosxe-write-binding.js";

await withF2CmlIosxeWriteBinding(
  tx,
  { orgId, environmentId },
  actorId,
  correlationId,
  deviceId, // iosxe-ro-lab
  async () => {
    // pré-check / launch AWX / 3+1 — device.credential_id = WRITE
  },
);
// primary já voltou para cml-iosxe-lab-ro
```

Manual:

```ts
const bound = await bindWrite(tx, escopo, atorId, corrId, deviceId);
try {
  // … janela F2 …
} finally {
  await restoreRo(tx, escopo, atorId, corrId, deviceId, bound.previousCredentialId);
}
```

## Checklist pós-janela

- [ ] `device.credential_id` → alias `cml-iosxe-lab-ro`
- [ ] Nenhum primary WRITE persistido
- [ ] Eventos bind + restore na trilha
- [ ] Sem senha/token em argv, env, log ou evidência

## Proibido neste artefato

Push · revelar segredo · mutar nó IOS-XE · apply allowlist.
