# Roteiro operador — validação somente leitura (T1250 / T1251)

**Gate**: SC-134-R · **VM**: `lab-a` · **Auth sessão**: leitura (D-B-01 **A**)  
**Pré**: alias RO já no OpenBao desta instalação · runbook `fase-b-leitura-rb5009.md`

Proibido nesta execução: PUT/PATCH/DELETE/AWX write; apply nftables; outras VMs; commit com IP/senha REST/FP completo.

---

## Ordem

1. **Cadastro (T1250)** — Inventário → MikroTik/RouterOS → org/ambiente **lab** →
   porta de **gerência HTTPS REST** (não deixar default SSH por engano) → associar **alias RO** →
   anotar só `device_id` (UUID).  
   **Nota:** `lab_class=lab_routeros_vlan` é do binding de automação (não há campo no form de
   device) — registrar na evidência como marcação lab / binding quando aplicável.  
   **UI:** comparar fingerprint **na tela**; **não** colar FP completo na evidência git.
2. **Validar #1** — botão Validar (`device.validate`) → registrar veredito.
3. Se `host_identity_pending` → **Confirmar identidade** (`device.host_identity.confirm`) comparando
   fingerprint no console do box; evidência: evento + kind — **nunca** FP completo / PEM.
4. **Validar #2** pós-confirm → aceitar só veredito de sucesso de leitura.
5. **Discovery** — kinds de `/rest/system/resource`: `model`, `os_version`, `serial_number`, `uptime`
   (present/absent). Bridge/port/vlan: **`deferred`** (D-B-06 **B**).
6. Preencher evidência (`sc134r-leitura-rb5009-TEMPLATE` → datado ou PENDING).
7. **Reter** credencial RO (D-B-09 **A**); revoke só no fim do piloto + SOP offline (D-B-10 **A**).

## RBAC

| Ação | Permissão |
|------|-----------|
| Validar | `device.validate` |
| Confirmar identidade | `device.host_identity.confirm` (sem carona) |
| Ler inventário | `device.read` (se aplicável) |

## Abortos (A1–A8)

| # | Condição | Ação |
|---|----------|------|
| A1 | Dúvida de produção | Parar |
| A2 | FP diverge / recusa confirm | `host_identity_untrusted`; sem TOFU |
| A3 | Credencial não RO | Parar até matriz RO |
| A4 | Pedido apply nftables | Parar; só placeholders |
| A5 | Pedido write/AWX/T1241 | Parar; W4-C após SC-134-R |
| A6 | Segredo/IP/dump a ir para git | Reescrever evidência |
| A7 | Auth só de escrita / ausente | Obter auth **leitura** |
| A8 | VM ≠ `lab-a` | Trocar VM |

## Vereditos úteis (ADR-0021)

`success`, `auth_failure`, `insufficient_authorization`, `host_identity_untrusted`,
`unreachable`, `timeout`, `tls_or_cert_error`, `credential_version_unavailable`, …
