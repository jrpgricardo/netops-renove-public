# Roteiro operador — credencial WRITE RouterOS (manual offline) · W4-C / SC-134

**Incremento**: `0045-piloto-lab-routeros-vlan` · **Gate**: **SC-134** (escrita 3+1)  
**Decisão**: D-C-04 **Autorizado (lab)** pela Política de Autonomia de Laboratório —
alias WRITE no OpenBao **separado** da RO; RO permanece (D-B-09 **A**).
**Checklist da sessão**: `docs/runbooks/checklist-sessao-sc-134.md`  
**Par**: roteiro RO — `docs/runbooks/fase-b-cadastro-alias-ro.md`  
**Backup (antes do launch)**: `docs/runbooks/routeros-backup-offline-manual.md`  
**Registro**: `docs/runbooks/sc134-autorizacao-datada-TEMPLATE.md`

> **Autorizado pela Política de Autonomia de Laboratório** com guardas (dual-allowlist,
> playbook HW, sessão T1265, backup, janela). Conta WRITE: origem RouterOS **somente
> underlay `.81`**; RO permanece origem **somente `.82`**.  
> **Proibido**: colar senha em chat/git; reutilizar alias RO; versionar IP.

---

## VMs e fronteiras

| Papel | Hostname | Uso neste roteiro |
|-------|----------|-------------------|
| **Autorizada** | `lab-a` (`.82`) | UI NetOps, OpenBao, secret-bridge, cadastro alias `https_basic`, binding WRITE |
| **Autorizada (AWX Lab)** | `netops-e2e-lab` (`.81`) | **Único** iniciador HTTPS escrita / launches SC-134 — serializar vs `.80` |
| Inventário | `docs/runbooks/topologia-vms-netops.md` | Referência; **não** copiar `.env`/certificados entre VMs |

**Proibidas**: `netops-integration` (`.80` paralelo), `lab-b` (`.83`), `netops-services` (`.84`),
`netops-cml-free` (`.85`), `netops-fortigate-lab` (`.86`), produção; I/O RB5009 fora da janela.

**Origens no box (offline):** RO → somente underlay `.82`/32 · WRITE → somente underlay `.81`/32.  
**Launch:** UI/cofre em `.82`; escrita HTTPS só via AWX `.81`.

**Segredos**: valores vivem **somente** no cofre (OpenBao) após cadastro na UI. A plataforma
**não** cria senha RouterOS via API — criação no box é **offline** (operador local).

---

## Nomenclatura sugerida (planejamento)

| Onde | Exemplo | Nota |
|------|---------|------|
| Grupo no RouterOS | `netops-write` | Política mínima para escopo bridge/VLAN lab |
| Usuário REST no box | `netops-write` (ou padrão local acordado) | Distinto do usuário RO |
| Alias OpenBao / apelido UI | `b5009-lab-write` | **Não** reutilizar alias RO (`b5009-lab-ro`, `netops-ro`, etc.) |

Ajustar nomes na sessão se o PM registrar outros apelidos — manter **sempre** RO e WRITE separados.

---

## Parte A — Equipamento (offline, sem NetOps)

Executar **no lab**, Winbox/CLI local ou console. **Não** colar usuário/senha gerados em chat,
git, ticket ou evidência.

1. Confirmar que a sessão SC-134 está **autorizada** (formulário arch dual-VM + janela + papéis)
   e SC-134-R **verde**.
2. Confirmar que a credencial RO existente **permanece** (sem revoke para “trocar” por WRITE);
   restringir origem RO no RouterOS a **somente underlay `.82`/32**.
3. Criar **grupo** dedicado à escrita limitada (ex. `netops-write`):
   - Incluir permissões REST/API necessárias ao piloto bridge/VLAN lab (modelo ADR-0038).
   - **Escopo mínimo**: alterações coerentes com playbooks **HW** (T1271 — HTTPS `:443`; **não**
     o par simulador HTTP:8490) — bridge, portas tagged/untagged, VLAN **3000–3010**;
     **sem** abrir escopo de produção, firewall amplo ou fora do plano homologado.
   - **Não** conceder `write` ao usuário/grupo RO existente (D-B-03 / A3 da Fase B).
4. Criar **usuário** REST (ex. `netops-write`) associado ao grupo write; senha forte gerada
   **localmente** (gerenciador de senhas ou procedimento offline da equipe).
5. Restringir origem WRITE no RouterOS a **somente underlay `.81`/32**; validar offline que
   RO **não** aceita origem `.81` e WRITE **não** aceita origem `.82`.
6. Validar **offline** (sem NetOps): usuário RO continua só leitura; usuário WRITE consegue
   apenas o escopo acordado; nenhum segredo anotado em arquivo versionado.
7. **Backup** de configuração do equipamento **antes** de qualquer launch SC-134 (evidência
   sanitizada — ver checklist; sem dump completo com segredos no repositório).

**Abortar** se: dúvida de produção; grupo write mais amplo que o plano; pedido para usar API
NetOps para definir senha no box; ou ausência de auth de sessão escrita.

---

## Parte B — Plataforma NetOps (após offline)

Somente em `lab-a`, org/ambiente **lab**, operador com RBAC adequado
(`credential.create`, binding de credencial no device, perfis da jornada de automação).

### B.1 Cadastrar alias WRITE no cofre (UI)

1. Autenticar na instalação local (ex. `http://127.0.0.1:3000/login` nesta VM).
2. Abrir **Credenciais** → **Cadastrar credencial** (fluxo existente):
   - **Apelido**: alias WRITE exclusivo (ex. `b5009-lab-write`).
   - **Tipo**: *Usuário e senha por HTTPS (Basic Auth) — RouterOS REST* (`https_basic`).
   - **Usuário** e **senha**: informar **uma vez** os valores criados offline; confirmar; **não**
     copiar para clipboard compartilhado.
3. Sucesso: apelido visível na lista; segredo **não** reexibido. Opcional: auditoria
   `credential.create` (sem eco de valor).

### B.2 Associar WRITE ao dispositivo lab

1. Inventário → dispositivo RB5009 lab já cadastrado na Fase B (mesmo `device_id`).
2. Manter credencial **RO** associada para leitura/validate/discovery conforme desenho do piloto.
3. Associar credencial **WRITE** (apelido do cofre) como credencial de **escrita** / role WRITE
   **somente** quando o binding for permitido pela auth de sessão e pelo catálogo (Corte B).
4. **Não** remover nem rotacionar a RO neste passo (D-C-04 A + D-B-09 **A**).

### B.3 O que não fazer neste roteiro

- Criar alias WRITE **antes** da auth de sessão escrita nomeada.
- Gerar ou rotacionar senha via API, script ou automação NetOps.
- Copiar `.env`, export de cofre ou certificados entre VMs.
- Colar host de gerência, token AWX ou material Basic Auth em evidência SC-134.

---

## Depois deste roteiro

Prosseguir apenas via `docs/runbooks/checklist-sessao-sc-134.md`: pré-check (GETs bridge/port/vlan
transientes no **worker `.82`**), aprovação RBAC (ADR-0039 — `lab_rbac` só RouterOS VLAN),
allowlist **dual** `.82`+`.81` `/32:443` + callback `.81` **somente se** D-C-02 **A** com apply
nomeado (proposta: `sc134-allowlist-dual-vm-proposta.md` — **sem** apply até ordem explícita),
launches AWX **`.81`** com playbook **HW** e hashes **novos** (D-C-06 **revisada** / T1271 — **não**
reusar sim HTTP:8490), pós-check, meta **3+1** (**T1261**).

**T1265:** gate `409` HW **já no código**; criar sessão API **após** pré-voo e **antes** do 1º launch.
Código feito ≠ T1261 desbloqueada (faltam dual-allowlist apply, playbook HW, WRITE, backup, janela).

Referências: `specs/0045-piloto-lab-routeros-vlan/quickstart.md` (Fase P2) ·
`docs/runbooks/sc134-formulario-autorizacao-operacional.md` ·
`docs/runbooks/awx-lab-catalogo-routeros-vlan.md` (sim — não usar no HW) ·
`deploy/compose/awx-lab/playbooks/CONTENT_HASHES.md`.
