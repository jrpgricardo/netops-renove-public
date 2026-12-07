# Roteiro operador — credencial WRITE FortiGate lab (UI) · SC-FTG-W

**Gate:** **`SC-FTG-W`** (≠ `SC-FTG-R`)  
**Operação tipada:** `address_object` — escopo **somente** Address Object lab  
**Alias WRITE:** `fortigate-lab-write`  
**Alias RO (retido):** `fortigate-lab-ro` — **não** reutilizar / **não** elevar  
**Runbook fases:** `docs/runbooks/sc-ftg-w-address-object.md` (Fase A prep · Fase B opcional)  
**Params de objeto:** `docs/runbooks/sc-ftg-w-address-object-human-decision.md`

> **Humano via UI.** Este checklist **não** cria token automaticamente, **não** cola
> segredo em Git/chat/evidência e **não** autoriza I/O na appliance `.86`.  
> **Não inventar** object name, subnet/IP, VDOM, policyid nem token.

---

## VMs e fronteiras

| Papel | Hostname | Uso neste roteiro |
|-------|----------|-------------------|
| **Autorizada** | `lab-a` (`.82`) | UI NetOps, OpenBao, cadastro alias `api_token` WRITE |
| **Autorizada (AWX Lab)** | `netops-e2e-lab` (`.81`) | Launch futuro (Fase B) — **não** neste cadastro |
| Appliance lab | `netops-fortigate-lab` (`.86`) | FortiOS — **sem** Git/Compose/OpenBao na appliance (D-F-04) |
| Inventário | `docs/runbooks/topologia-vms-netops.md` | Referência; **nunca** copiar `.env`/certificados entre VMs |

**Proibidas:** produção; equipamento não declarado lab; misturar RO e WRITE no mesmo alias;
colar token em chat/git; `kv get` / export de cofre para evidência.

---

## Checklist humano — cadastrar `fortigate-lab-write`

### 1. Pré-condições

- [ ] `SC-FTG-R` PASS (F1) + host identity TLS confirmada
- [ ] Alias RO `fortigate-lab-ro` **ativo** e **distinto** do WRITE a criar
- [ ] Janela / ownership acordados (quem cria, quem aprova, validade/expiry)
- [ ] Escopo confirmado: **Address Object lab only** — sem policy / NAT / rota / interface / VDOM edit

### 2. Cofre / UI (`.82` — nunca na `.86`)

1. Autenticar na instalação local (UI NetOps nesta VM).
2. Abrir **Credenciais** → **Cadastrar credencial**:
   - **Apelido:** `fortigate-lab-write` (exclusivo; **≠** `fortigate-lab-ro`).
   - **Método:** `api_token` com papel **WRITE** (mínimo coerente com Address Object).
   - **Valor do token:** informar **uma vez** na UI; confirmar; **não** copiar para clipboard
     compartilhado, chat, ticket, Git ou evidência.
3. Sucesso: apelido visível na lista; segredo **não** reexibido.
4. Opcional: confirmar auditoria `credential.create` (sem eco de valor).

### 3. Separação RO ↔ WRITE

- [ ] Alias WRITE **≠** alias RO
- [ ] Token WRITE **≠** token RO (material distinto no cofre)
- [ ] Device permanece em **RO** até binding **temporário** na Fase B
- [ ] **Não** binding persistente WRITE fora de sessão SC-FTG-W

### 4. Escopo, VDOM, ownership / expiry

| Campo | Regra | Valor (só se conhecido) |
|-------|--------|-------------------------|
| Escopo mutação | Address Object lab **only** | ☐ confirmado |
| VDOM | Preencher **somente** se factual (`confirmed:…` ou `N/A`) — **nunca** inventar | |
| Ownership | Solicitante / aprovador (SoD strict) | |
| Expiry / TTL metadata | Validade do alias ou janela de uso (sem segredo) | |
| Revogação | Plano de revogar WRITE após janela / incidente | ☐ |

### 5. O que **não** fazer

- [ ] Colar token, PEM, JWT ou fingerprint completo em Git, chat ou evidência
- [ ] Criar WRITE via script/argv/env/API NetOps sem UI humana acordada
- [ ] Reutilizar `fortigate-lab-ro` como WRITE
- [ ] Inventar object name, subnet, VDOM ou policyid neste cadastro
- [ ] Aplicar allowlist, criar sessão F2 ou mutar `.86` só porque o alias existe
- [ ] Declarar `READY_FOR_EXECUTION` sem operação tipada **e** alias **e** sessão

### 6. Após o cadastro (metadata only)

- [ ] Confirmar na UI/lista: alias `fortigate-lab-write` presente (status ativo)
- [ ] Atualizar checklist prep: WRITE metadata **PRESENT**
- [ ] UX esperado após gates técnicos verdes: `PRECHECK_READY` (ainda **sem** execução real
      sem sessão dedicada)
- [ ] Se alias continuar ausente: manter `PENDING_WRITE_CREDENTIAL`

**Segredos:** vivem **somente** no OpenBao. A plataforma **não** devolve o valor em painel,
log, API de listagem nem evidência.

---

## Relação com as fases SC-FTG-W

| Fase | Com este checklist |
|------|--------------------|
| **A — Prep/preflight** | Cadastro metadata WRITE via UI; UX `PENDING_WRITE_CREDENTIAL` → `PRECHECK_READY` |
| **B — Sessão real (opcional)** | Binding temporário + sessão + create/delete — **fora** deste roteiro até autorização |

Referências: `docs/runbooks/sc-ftg-w-f2-prep-checklist.md` ·
`docs/runbooks/cml-iosxe-write-credential-manual.md` (padrão análogo CML).
