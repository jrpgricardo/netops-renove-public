# Evidência — status aliases RO CML/Forti (sem valores)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-20 |
| vm | `lab-a` (.82) |
| tip_repo | compose web/openbao/postgres up (lab) |
| escopo | verificação **somente metadata** — aliases RO F1 |
| resultado | **aliases F1 ausentes** → gates permanecem `PENDING_AUTH` |
| proibido_neste_ciclo | criar alias · auth `.85`/`.86` · allowlist · `kv get` / secret-bridge read · push |

> **Não contém** senha, token, JWT, PEM, FP completo, `.env`, path completo de cofre com valor, nem dump de KV `data/`.

---

## 0. Declaração de VMs

```text
Autorizadas (consulta): lab-a (.82) — Compose + OpenBao + Postgres
Lab alvo (NÃO autenticado neste ciclo):
  — netops-cml-free (.85)
  — netops-fortigate-lab (.86)
Proibidas: produção · cliente · Internet · apply allowlist · criação de alias
```

Compose observado: `openbao` healthy · `postgres` healthy · `web` up · `worker` up.

---

## 1. Aliases sob verificação

Variantes **documentadas** (prep F1 / specs 0046–0047 / runbooks / stubs PENDING):

| Alias lógico | Gate / sub-alvo | Método esperado (docs) |
|--------------|-----------------|------------------------|
| `cml-controller-ro` | SC-CML-R · controller `.85` | JWT sessão (`authenticate`) |
| `cml-iosxe-lab-ro` | SC-CML-R · nó IOS-XE | `ssh_password` ou `ssh_key` |
| `fortigate-lab-ro` | SC-FTG-R · appliance `.86` | `api_token` RO |

Probes extras (não canônicos; só para evitar falso negativo de nomenclatura):
`cml-controller-ro-lab`, `cml-lab-ro`, `fortigate-lab-ro-api`, `fortios-lab-ro`.

---

## 2. Veredicto por alias

| Alias | Status | PENDING_AUTH |
|-------|--------|--------------|
| `cml-controller-ro` | **ausente** | **sim** — confirmado |
| `cml-iosxe-lab-ro` | **ausente** | **sim** — confirmado |
| `fortigate-lab-ro` | **ausente** | **sim** — confirmado |
| variantes extras acima | **ausente** | N/A (não canônicas) |

Nenhum alias F1 em estado `existente_ativo`. Nenhum caso `indeterminado` (DB e metadata OpenBao responderam de forma inequívoca).

---

## 3. Evidência — como descobriu (sem valores)

### 3.1 Plataforma / banco (`credential` — alias, kind, status)

Consulta metadata-only em Postgres (Compose `.82`), filtro por nome:

- `SELECT alias, auth_method, status … FROM credential WHERE alias IN (…F1…) OR alias ILIKE '%cml%' OR …'%forti%'`
- **Resultado F1:** `0` linhas.
- Credenciais presentes no escopo (não F1): `b5009-lab-ro` (`https_basic`, **ativa**); `rb5009-lab-write` (`https_basic`, **revogada**).
- Device vinculado: apenas `rb5009-lab-ro` → credencial `b5009-lab-ro` (RouterOS lab) — sem CML/Forti.

`audit_log`: ações `credential.create` / `credential.revoke` existem (RouterOS); **0** hits de `params_masked` contendo os três aliases F1.

UI/API: a tela `/credenciais` expõe só alias / método / status / versão (SR-008) — alinhado à consulta SQL; **não** foi necessário secret-bridge.

### 3.2 OpenBao — list / metadata (nunca `data` / `kv get`)

- Mount `secret/` (KV) presente; `bao status` → Initialized, unsealed, **Storage Type = inmem**.
- `bao list secret/metadata` → vazio (`No value found` / `{}`).
- `bao kv list -mount=secret org/<org>/env/<env>/credential` → vazio.
- `bao kv metadata get -mount=secret …/credential/<alias>` para cada alias F1 (e para `b5009-lab-ro` de controle) → **`No value found`** (exit ≠ 0). Tokens root e app usados só para LIST/metadata; **nenhum** `kv get` / GET `secret/data/*`.

Nota operacional: referências `vault_path` de credenciais RouterOS existem no PG, mas o KV inmem atual **não** tem metadata correspondente — reforça que o cofre vivo desta instância não carrega os aliases F1 (e não foi feita reconstituição/leitura de valor).

### 3.3 Docs / stubs já versionados

| Artefato | Estado documental |
|----------|-------------------|
| `docs/ops/evidence/sc-cml-r-leitura-PENDING.md` | `resultado=PENDING_AUTH`; `credential_alias_ro` bloqueado até alias |
| `docs/ops/evidence/sc-ftg-r-leitura-PENDING.md` | `resultado=PENDING_AUTH`; bloqueio até `fortigate-lab-ro` |
| `docs/ops/evidence/f1-ro-session-preflight-checklist-20260920.md` | pré-voo: alias ainda não marcado como criado |
| Specs 0046/0047 PRODUCT-BRIEF | alias RO **ausente** até criação no cofre |

---

## 4. Confirmações negativas (este ciclo)

| Ação | Feito? |
|------|--------|
| Criar alias / escrever KV | **não** |
| Auth / probe login `.85` ou `.86` | **não** |
| Apply allowlist / nftables | **não** |
| `kv get` / secret-bridge read / revelar valor | **não** |
| Push / merge remoto | **não** |

---

## 5. Conclusão para o integrador

Sessões **SC-CML-R** e **SC-FTG-R** continuam bloqueadas em `credential_pending` / **`PENDING_AUTH`** até criação dos aliases RO no OpenBao da VM Linux (via UI; valor só no cofre) + auth datada D-CML-02 / D-F-02.

Próximo passo humano (fora deste artefato): criar aliases na UI de Credenciais → revalidar metadata (`alias`+`status=ativa`) → só então preflight de sessão RO.
