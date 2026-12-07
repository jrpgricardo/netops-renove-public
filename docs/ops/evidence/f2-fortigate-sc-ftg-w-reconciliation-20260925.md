# SC-FTG-W · reconciliação TLS/RO/SoD + pré-voo — 2026-09-25

**Veredito final:** **PENDING_RO_CREDENTIAL_RESEED**  
**Secundário:** `PENDING_SOD_EXECUTOR` (executor elegível ausente)  
**TLS:** **REPIN_OK** (drift resolvido)  
**Sessão F2:** **não** executada (fora de escopo)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-25T07:39Z |
| HEAD_inicial | `193faf3` |
| branch | `main` |
| janela_humana | 2026-09-25T12:00Z–14:00Z · **não** expirada · **ainda** fechada às 07:38Z |
| object_name (validação) | `netops-lab-ao-f2-20260925` |
| backup_ref | `lab-sc-ftg-w-ao-preflight-20260925` |

## Subagente A — Re-pin TLS

| Item | Resultado |
|------|-----------|
| Classificação | `EXPECTED_CERTIFICATE_ROTATION` confirmada |
| Mesmo alvo Forti lab | **sim** |
| Re-pin auditável | **REPIN_OK** · reason `expected_certificate_rotation` |
| Drift pós-repin | **não** (`340cd5e8…938e` match) |
| Evidência | `f2-fortigate-tls-repin-20260925.md` |

## Subagente B — OpenBao / RO

| Item | Resultado |
|------|-----------|
| `fortigate-lab-ro` metadata | **ativa** · `api_token` · vault_version **2** |
| Valor operacional (cofre) | **ausente** · probes data versionada/latest → **404** |
| `fortigate-lab-write` | **ativa** · distinta · vault_version **1** · devices **0** |
| Primary device | `fortigate-lab-ro` |

**Código:** `PENDING_RO_CREDENTIAL_RESEED`

### Instrução humana — reseed RO (somente UI/cofre)

1. Abrir credenciais na org/ambiente lab.  
2. Localizar alias **`fortigate-lab-ro`** (não reutilizar WRITE).  
3. **Rotacionar** ou **recriar** o valor `api_token` RO **somente** pela UI NetOps (ponte cofre).  
4. **Nunca** colar token em chat, Git, terminal, argv, env ou script.  
5. Após reseed: validate RO (F1) deve voltar `success` com pin atual.  
6. **Não** tocar `fortigate-lab-write`.

## Subagente C — SoD / executor

| Item | Resultado |
|------|-----------|
| solicitante | `admin@renove.test` (`admin_plataforma`) |
| aprovador | `executor-lab@renove.test` (`admin_plataforma`) |
| executor live | **vazio** no formulário humano |
| usuários lab elegíveis | **apenas** os dois acima |
| SoD policy F2 | `strict` → precisa **terceiro** ator ≠ ambos |

**Código:** `PENDING_SOD_EXECUTOR`

### Instrução humana — criar executor (RBAC mínimo)

1. Criar usuário lab (ex. `sc-ftg-w-executor@renove.test`) **via UI** — sem senha no Git/chat.  
2. Membership: preferir **`gestor`** (tem `automation.plan.execute`) **ou** `admin_plataforma` se política lab exigir.  
3. Preencher §6 do formulário `sc-ftg-w-address-object-human-decision.md` com o login do executor.  
4. Garantir ≠ solicitante e ≠ aprovador sob SoD strict.  
5. **Não** criar usuário/papel automaticamente por agente.

## Subagente D — Pré-voo técnico

**Não executado completo** — A verde; **B e C não verdes** (regra: D só se A∧B∧C).

Checagens de segurança já observadas neste ciclo (sem sessão):

| Check | Estado |
|-------|--------|
| WRITE unbound / RO primary | **ok** |
| Sessões F2 / WRITE devices / tags | **0** / **0** / **0** |
| Janela | não expirada; ainda pré-abertura |
| HI TLS | **repin ok** |
| Pré-check objeto RO | **bloqueado** (cofre RO 404) |
| Hashes/AWX/conectividade | **não** revalidados neste ciclo (sem mudança HW; prévio homologado) |

## Subagente E — Segurança

| Severidade | Achado |
|------------|--------|
| Bloqueador | RO vault 404 → `PENDING_RO_CREDENTIAL_RESEED` |
| Bloqueador | Sem terceiro executor → `PENDING_SOD_EXECUTOR` |
| Info | TLS drift **resolvido** com decisão humana `expected_certificate_rotation` |
| Info | Janela ainda não aberta (12:00Z); não é `PENDING_WINDOW_REAPPROVAL` |

**Sessão real:** **não** autorizada.

## Confirmações

- [x] Sem push · sem sessão F2 · sem WRITE bind · sem allowlist · sem AWX launch  
- [x] Sem create/delete Address Object · sem mutação policy/NAT/rota/intf/VDOM/user/cert Forti  
- [x] Sem kv get / secret-bridge / segredo em evidência  
- [x] `DEVICE_INSTALLATION_ALLOWLIST` / tags = zero  
