# Roteiro operador — credencial WRITE IOS-XE no CML (manual offline) · F2 prep

**Incremento**: F2 write CML / IOS-XE (fora de `0046-lab-cml-iosxe-leitura` F1)  
**Gate alvo (futuro)**: sessão de escrita no nó IOS-XE — **não** SC-CML-R / **não** SC-CML-IOSXE-R  
**Decisão**: credencial WRITE no OpenBao **separada** da RO (`cml-iosxe-lab-ro`); RO permanece intacta.  
**Par RO**: `docs/runbooks/sc-cml-r-iosxe-node-checklist.md` · `docs/runbooks/sc-cml-r-leitura.md`  
**Day-0 / destino L3**: `docs/runbooks/cml-iosxe-day0-management-network.md`  
**Registro preflight**: `docs/ops/evidence/f2-cml-iosxe-preflight-20260922.md`

> **Autorizado pela Política de Autonomia de Laboratório** somente após auth F2 datada,
> destino de gestão L3 inequívoco, RO **PASS** e guardas de escrita (allowlist, sessão,
> rollback) definidos no incremento F2.  
> **Proibido**: colar senha/chave em chat/git; reutilizar alias ou conta RO; `kv get` / export
> de cofre; criar senha via script, argv, env ou API NetOps.

---

## VMs e fronteiras

| Papel | Hostname | Uso neste roteiro |
|-------|----------|-------------------|
| **Autorizada** | `lab-a` (`.82`) | UI NetOps, OpenBao, cadastro alias `ssh_password` / `ssh_key`, binding WRITE no device `ios-xe` |
| **Autorizada (lab CML)** | `netops-cml-free` (`.85`) | Nó IOS-XE no CML — conta SSH WRITE criada **offline** (console/VNC/CML UI local) |
| Inventário | `docs/runbooks/topologia-vms-netops.md` | Referência; **não** copiar `.env`/certificados entre VMs |

**Proibidas**: produção; equipamento não declarado lab; misturar JWT `cml-controller-ro` com SSH do nó;
iniciar F2 antes de RO + pin SSH + auth PM.

**Segredos**: valores vivem **somente** no cofre após cadastro na UI. A plataforma **não** cria
senha SSH no IOS-XE via API — criação no nó é **offline** (operador local).

---

## Nomenclatura sugerida (planejamento)

| Onde | Valor | Nota |
|------|-------|------|
| Alias OpenBao / apelido UI | `cml-iosxe-lab-write` | **Não** reutilizar `cml-iosxe-lab-ro` |
| Usuário SSH no nó | Distinto do usuário RO (ex. padrão local acordado) | Privilege mínimo para escopo F2 |
| Método catálogo | `ssh_password` **ou** `ssh_key` | Mesmo catálogo que RO; **credencial distinta** |
| Controller CML | `cml-controller-ro` (JWT) | **Não** usar para validate/write SSH do nó |

Ajustar nomes de usuário local se o PM registrar outros apelidos — manter **sempre** RO e WRITE separados.

---

## Parte A — Nó IOS-XE (offline, sem NetOps)

Executar **no lab CML** (console do nó, sessão local ou procedimento offline da equipe). **Não** colar
usuário/senha/chave em chat, git, ticket ou evidência.

1. Confirmar auth F2 / janela de escrita **datada** (incremento F2 — fora deste prep).
2. Confirmar alias RO `cml-iosxe-lab-ro` **ativa** e sessão RO **PASS** (validate + discovery + pin SSH).
3. Confirmar endereço de gestão L3 do **nó** (não o controller) conforme Day-0 / inventário RO.
4. Criar **usuário SSH dedicado** à escrita (distinto do usuário RO):
   - Privilege / role **mínimo** coerente com playbooks e escopo F2 homologado (sem `enable secret` em evidência).
   - **Não** elevar o usuário RO a privilege de config write (mesma regra que D-B-03 no RouterOS).
5. Senha forte ou par de chaves gerados **localmente** (gerenciador de senhas ou procedimento offline).
6. Restringir origem SSH WRITE conforme política lab (ex. underlay AWX / NetOps acordado) — **sem** `0.0.0.0/0`.
7. Validar **offline**: conta RO continua somente leitura; conta WRITE consegue apenas o escopo acordado;
   nenhum segredo anotado em arquivo versionado.
8. **Backup** / snapshot de configuração do nó **antes** de qualquer sessão de escrita F2 (evidência
   sanitizada — sem dump completo com segredos no repositório).

**Abortar** se: dúvida de produção; escopo write mais amplo que o plano F2; pedido para usar API/script
NetOps para definir senha no nó; RO ainda `PENDING_AUTH` / destino L3 ausente.

---

## Parte B — Plataforma NetOps (após offline)

Somente em `lab-a`, org/ambiente **lab**, operador com RBAC adequado
(`credential.create`, binding de credencial no device, perfis da jornada F2 quando existirem).

### B.1 Cadastrar alias WRITE no cofre (UI)

1. Autenticar na instalação local (ex. `http://127.0.0.1:3000/login` nesta VM).
2. Abrir **Credenciais** → **Cadastrar credencial**:
   - **Apelido**: `cml-iosxe-lab-write` (exclusivo; **≠** `cml-iosxe-lab-ro`).
   - **Tipo**: *SSH com usuário e senha* (`ssh_password`) **ou** *SSH com chave privada* (`ssh_key`) —
     conforme o material criado offline; **≠** `api_token` / JWT controller.
   - **Usuário** e **senha** (ou chave): informar **uma vez**; confirmar; **não** copiar para clipboard
     compartilhado.
3. Sucesso: apelido visível na lista; segredo **não** reexibido. Opcional: auditoria
   `credential.create` (sem eco de valor).

### B.2 Associar WRITE ao device IOS-XE lab

1. Inventário → device `cisco` / `ios-xe` já cadastrado na F1 (mesmo destino de gestão do nó).
2. Manter credencial **RO** (`cml-iosxe-lab-ro`) associada para leitura/validate/discovery.
3. Associar credencial **WRITE** (`cml-iosxe-lab-write`) como credencial de **escrita** / role WRITE
   **somente** quando o binding for permitido pela auth de sessão F2 e pelo catálogo.
4. **Não** remover, rotacionar nem reutilizar a RO neste passo.

### B.3 O que não fazer neste roteiro

- Cadastrar WRITE **antes** da auth F2 e do preflight `PENDING_WRITE_CREDENTIAL` → **READY**.
- Gerar ou rotacionar senha/chave via API, script, automação ou chat.
- Copiar `.env`, export de cofre ou certificados entre VMs.
- Usar `cml-controller-ro` ou misturar métodos no mesmo binding de escrita SSH.
- Colar host de gestão, material SSH ou fingerprint completo em evidência F2.

---

## Depois deste roteiro

Atualizar stub `docs/ops/evidence/f2-cml-iosxe-preflight-20260922.md`: credential status
**READY** (metadata PG + confirmação operador UI/cofre — **sem** `kv get`).

Prosseguir apenas conforme incremento F2 (allowlist escrita, sessão server-side, AWX/playbooks
homologados, pré/pós-check, rollback, evidência sanitizada).

Referências: `docs/reports/2026-09-18-prep-f1-cml-fortigate-leitura.md` (aliases conceituais) ·
`docs/reports/2026-09-21-design-leitura-iosxe-cml-f1.md` (F2 fora) ·
`apps/worker/netops_worker/devices/iosxe.py`.
