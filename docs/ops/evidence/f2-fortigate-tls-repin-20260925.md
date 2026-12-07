# SC-FTG-W · re-pin TLS Forti lab — 2026-09-25

**Gate:** `SC-FTG-W` / host identity  
**Classificação:** `EXPECTED_CERTIFICATE_ROTATION` (Cursor Host + decisão humana)  
**Alvo:** mesma appliance Forti lab (`FGVMEVKYAEN3V70D` / VM186) — **sem** troca de alvo  
**Mutação appliance:** **não** (certificado **não** alterado nesta tarefa)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T07:38Z |
| tip_pre | `193faf3` |
| decisão | re-pin manual autorizado · anti-TOFU |
| motivo_auditoria | `expected_certificate_rotation` |
| fonte_classificação | `docs/ops/evidence/f2-fortigate-tls-host-identity-drift-20260925.md` |

## Digests sanitizados (prefix12…suffix4)

| Fonte | Digest |
|-------|--------|
| Pin anterior | `d93cb9036350…6235` |
| Observado (pré e pós) | `340cd5e8065e…938e` |
| Pin após re-pin | `340cd5e8065e…938e` |

**Match pin↔observado após re-pin:** **sim**  
**pending:** limpo  
**validation_state:** `validated`  
**confirmado_em:** ~2026-09-25T07:38Z (recente)

## Fluxo executado (anti-TOFU)

1. Confirmar classificação `EXPECTED_CERTIFICATE_ROTATION` e identidade do alvo (serial/VM inalterados — evidência de drift).  
2. Observar leaf HTTPS :443 **sem** autenticação API (SHA-256 DER) — digest = pré-voo/drift.  
3. Gravar `pending_host_fingerprint` (observação TLS offline; `device.validate` **não** usado — cofre RO 404 / secret-bridge proibido neste ciclo).  
4. Confirmar identidade com as **mesmas mutações** de `confirmarIdentidadeHost` + `audit_log`  
   `action=device.host_identity.confirm` · `outcome=sucesso` ·  
   `params_masked={fingerprint_kind:tls, reason:expected_certificate_rotation}`.  
5. Verificar `known == observado` e `pending IS NULL`.

**TOFU automático:** **não**  
**Alteração de certificado na Forti:** **não**

## Confirmações

- [x] Sem sessão F2 / WRITE bind / allowlist / AWX launch  
- [x] Sem create/delete Address Object  
- [x] Sem fingerprint completo / PEM / token em evidência  
- [x] Sem push  

**Resultado A:** **REPIN_OK** · drift **resolvido**
