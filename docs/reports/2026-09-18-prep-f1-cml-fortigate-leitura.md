# Prep F1 — leitura CML (`.85`) / FortiGate (`.86`) · planejamento

**Data**: 2026-09-18 · **Tipo**: documentação de planejamento (**só docs**)  
**Pipeline**: 2 — Preparar F1 CML/FortiGate  
**Base**: `docs/reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md` (B-038)  
**Status**: **Autorizado pela Política de Autonomia de Laboratório** quando `.85` declarado
na tarefa; esta prep documental **não** executa I/O por si só.

---

## Declaração de VMs (esta entrega)

```text
VMs autorizadas:
  lab-a (10.0.2.82) — redação de documentação neste repositório

VMs proibidas nesta entrega:
  netops-cml-free (.85) — sem conexão / probe / login
  netops-fortigate-lab (.86) — sem conexão / probe / login
  netops-integration (.80), netops-e2e-lab (.81), lab-b (.83),
  netops-services (.84), RB5009 / hardware real / produção
```

**Proibido nesta entrega**: criar aliases OpenBao; tokens/usuários lab; nftables apply;
cadastrar device; AWX; mutação CML/Forti; código; commit/merge/push.

---

## 1. Nomes de incrementos sugeridos

### 1.1 Conferência no repo (2026-09-18)

| Slug | Estado em `specs/` |
|------|--------------------|
| `0045-piloto-lab-routeros-vlan` | **Existe** (piloto RouterOS em curso / B-037) |
| `0046-lab-cml-iosxe-leitura` | **Stub** (`PRODUCT-BRIEF` + `plan`) — I/O aguarda D-CML-01 |
| `0047-lab-fortios-leitura` | **Stub** — I/O aguarda D-F-01 |
| `f1-lab-readiness-common` | Gates SC-CML-R/SC-FTG-R, estados, evidência (2026-09-20) |

Não há conflito com `0046`. Os nomes abaixo são **sugestão PM**; criar `specs/` exige elevação
de escopo (D-CML-01 / D-F-01) e **não** é feito nesta prep.

### 1.2 Sugestão

| Ordem sugerida | Incremento | Escopo F1 | Gate leitura |
|----------------|------------|-----------|--------------|
| 1 | `0046-lab-cml-iosxe-leitura` | Cadastro + validate + discovery **RO** — controller CML e/ou nó IOS-XE no lab `.85` | **SC-CML-R** |
| 2 | `0047-lab-fortios-leitura` | Cadastro + validate + discovery **RO** — appliance FortiOS `.86` | **SC-FTG-R** |

**Notas de naming**

- Sufixo `-leitura` espelha o papel de SC-134-R vs SC-134 (leitura ≠ escrita 3+1).
- F2 (escrita limitada) fica **fora** destes slugs; quando chegar, incrementar
  (ex. `0048-…` / `0049-…`) com gates **≠** SC-CML-R / SC-FTG-R.
- **D-B038-SEQ**: serializar CML vs Forti; não abrir os dois em paralelo com WRITE RouterOS
  (B-037 / D-F-11 **A**).

### 1.3 Pré-condição de abertura (não negociável nesta prep)

| Gate | Critério |
|------|----------|
| Concorrência | **B-037** encerrado ou pausa formal 0045 |
| Escopo PM | Spec aprovada nomeando `.85` e/ou `.86` |
| Decisões | Elevação D-CML-01 / D-F-01 e sessão RO (D-CML-02 / D-F-02) — ver §5 |

---

## 2. Gates de leitura, evidências e critérios de saída F1

### 2.1 IDs sugeridos (D-F-07)

| ID | Lab | Analogia | **Não** confundir com |
|----|-----|----------|------------------------|
| **SC-CML-R** | CML / IOS-XE lab `.85` | Espelho de SC-134-R (só leitura) | SC-134, SC-134-R, SC-119 |
| **SC-FTG-R** | FortiGate-VM `.86` | Idem | SC-134, SC-134-R, SC-119 |

Gates de **escrita** futura (F2) receberão IDs próprios no spec — **nunca** reutilizar
SC-CML-R / SC-FTG-R para contar meta 3+1.

### 2.2 Critérios de saída F1 (aceite)

Espelho sanitizado de SC-134-R / §2.3 da auditoria B-038 — **zero mutação** no lab.

| ID | Critério | Evidência sanitizada (o que entra no git) |
|----|----------|-------------------------------------------|
| AC-F1-01 | Device(s) lab cadastrado(s) no par org/ambiente ativo; tags/`lab_class` de leitura explícitos | `device_id`, org/env, tags — **sem** IP além do inventário oficial se política local restringir |
| AC-F1-02 | Alias OpenBao **RO** distinto; `credential_kind` alinhado ao método oficial (§3) | alias + kind + versão cofre — **nunca** valor |
| AC-F1-03 | `host_identity.confirm` explícito (TLS e/ou SSH conforme alvo) — **nunca TOFU** | `fingerprint_kind` + hash truncado/política local — **sem** PEM/cert completo |
| AC-F1-04 | Validate → `success` com fingerprint pinado | veredito + `validation_attempt` id |
| AC-F1-05 | Discovery sem campos proibidos (sanitização ADR / worker) | hostname reportado, model, os_version (quando houver); **sem** dumps de config, tokens, cookies |
| AC-F1-06 | Nenhuma mutação observável no lab | CML: nós/labs inalterados; Forti: sem mudança de config/policy/interface |
| AC-F1-07 | RBAC: apenas ações Inc 2 de dispositivo/credencial (§4); **sem** `automation.plan.execute` | IDs de audit create/validate/confirm/secret_access |
| AC-F1-08 | SoD de escrita **N/A** (sem approve/execute AWX nesta fase) | nota explícita na evidência |
| AC-F1-09 | Allowlist: se apply autorizado por decisão **nomeada**, trap remove + evidência status antes/depois; senão proposta-only | status nftables / env allowlist — **sem** expor regras completas se sensíveis |

### 2.3 Template de evidência (futuro — não criar arquivo até PM pedir)

Sugestão de path (ainda **não** materializado):

- `docs/ops/evidence/sc-cml-r-leitura-PENDING.md`
- `docs/ops/evidence/sc-ftg-r-leitura-PENDING.md`

Campos mínimos (espelho `sc134r-leitura-rb5009-PENDING.md`): `data_utc`, `resultado`,
`vm_hostname` NetOps (`.82`/`.81` — **não** appliance), `auth_sessao_leitura`, `device_id`,
`credential_alias`, `credential_kind`, checklist AC-F1-*, cleanup allowlist se houver.

### 2.4 Abortos F1 (espelho §6.2 B-038)

Parar e escalar PM se: dúvida de produção / fingerprint diverge / TOFU; allowlist apply sem auth;
credencial RO usada para escrita; WRITE criada cedo demais; pedido de `sod_policy=lab_rbac` para
CML/Forti; segredo/IP sensível a versionar; overlap com SC-134 WRITE RouterOS sem B-037.

### 2.5 Gates de produto locais (quando F1 executar — fora desta prep)

| Camada | Onde | Nota |
|--------|------|------|
| Unit / contract / typecheck / lint | `.82` | Fatia alterada |
| Isolation / coverage pesado | `.80` | Só com autorização; **não** paralelo a `.81` |
| E2E / AWX | `.81` | F1 **não** exige execute; serializar se houver sessão |

---

## 3. Métodos oficiais de autenticação (espelho do código / API produto)

**Somente documentação.** Nenhum token/usuário é criado nesta etapa.

### 3.1 Cisco CML — controller (`.85`)

| Item | Valor oficial (produto CML 2.x) |
|------|----------------------------------|
| Superfície | HTTPS Product API CML (`/api/v0/…`) |
| Auth | **JWT** obtido via `POST /api/v0/authenticate` (corpo username/password da sessão RO) |
| Uso do JWT | Header `Authorization: Bearer <jwt>` nas rotas autenticadas (`/labs`, `/licensing`, imagens, etc.) |
| Sem auth (já sonda B-038) | `GET /api/v0/system_information` — metadados públicos; **não** substitui inventário autenticado |
| NetOps hoje | **Não** há worker/conector CML dedicado no repo; F1 controller = inventário humano RO **ou** integração futura sob spec — **não** inventar método paralelo |

**Aliases conceituais (não criar agora)** — §4 B-038:

| Alias | Alvo | Método | Uso F1 | Proibido |
|-------|------|--------|--------|----------|
| `cml-controller-ro` | controller `.85` | JWT sessão RO (authenticate) | Listar labs/imagens/licensing RO | Start/stop nós; editar labs |

### 3.2 Cisco IOS-XE — nó dentro do CML (alvo de validate NetOps Inc 2)

| Item | Valor oficial (código) |
|------|------------------------|
| Worker | `apps/worker/netops_worker/devices/iosxe.py` |
| Métodos | Catálogo: `ssh_password` / `ssh_key` — **`api_token` → `method_incompatible`** |
| Comando discovery | `show version` (somente leitura) |
| Identidade | Fingerprint **SSH** pinado; confirm via `device.host_identity.confirm` |

| Alias | Alvo | Método | Uso F1 | Proibido |
|-------|------|--------|--------|----------|
| `cml-iosxe-lab-ro` | nó IOS-XE no CML | `ssh_password` ou `ssh_key` | Validate + discovery | Config write / AWX |
| `cml-iosxe-lab-write` | mesmo nó | Credencial **distinta** | **Só F2** | Reusar RO |

O controller CML **não** é o device de VLAN; o par piloto `(cisco_ios_xe, vlan)` aponta ao **nó**.

### 3.3 FortiOS — appliance `.86`

| Item | Valor oficial (código) |
|------|------------------------|
| Worker | `apps/worker/netops_worker/devices/fortios.py` |
| Método preferido F1 (**D-F-05**) | `auth_method == "api_token"` |
| Transporte | `GET https://{host}:{port}/api/v2/monitor/system/status` |
| Header | `Authorization: Bearer {token}` — token vem do secret-bridge (`secret["token"]`), nunca de log/API |
| Identidade | Fingerprint **TLS** (SHA-256 DER); diverge → `host_identity_untrusted` |
| Discovery (campos) | `hostname`, `model`, `version`, `serial`, `uptime` → envelope sanitizado; `raw_redacted` via `sanitizar` |
| Alternativa SSH | Existe no mesmo módulo (`ssh_password`/`ssh_key`) — **não** preferida para F1 lab (D-F-05); SSH admin Forti ≠ `ubuntu@` |

| Alias | Alvo | Método | Uso F1 | Proibido |
|-------|------|--------|--------|----------|
| `fortigate-lab-ro` | `.86` | `api_token` **RO** | Monitor/status validate+discovery | Escrita policy/CMDB |
| `fortigate-lab-write` | `.86` | Token **WRITE** distinto | **Só F2** | Reusar RO |

**Cofre**: OpenBao só em VM Linux NetOps (**D-F-04** — `.82` / `.81` / outro Linux); **nunca** “cofre na appliance”.

### 3.4 Regras permanentes (ADR-0016 / constituição)

- Secret-bridge em memória; valor **não** volta em audit, API, UI, fila ou evidência.
- Rotação ≠ leitura geral; revoke destrói versões (processo advertido).
- **Não criar nenhum alias nesta etapa.**

---

## 4. Modelo RBAC (zero ações novas) + aliases RO/WRITE

### 4.1 Princípio F1

**Nenhuma ação RBAC nova.** Reutilizar a matriz Inc 2 / contratos já publicados
(`packages/contracts/index.ts`, `specs/002-…/contracts/rbac-matrix-2.md`).

Negado por padrão continua valendo: ação ausente da matriz = negada.

### 4.2 Ações suficientes para F1 (leitura)

| Ação | Papel em F1 |
|------|-------------|
| `credential.create` / `credential.read` / `credential.rotate` / `credential.revoke` | Alias RO no cofre (metadados; nunca valor) |
| `device.create` / `device.update` / `device.read` | Cadastro e consulta do device lab |
| `device.validate` | Disparo validate/discovery RO |
| `device.host_identity.confirm` | Aceite explícito de fingerprint (sem carona de validate/update) |
| `destination.read` / `destination.manage` | Destino autorizado (camada tenant) — se apply allowlist for elevação futura |
| `audit.read` | Conferência da trilha |

### 4.3 Explicitamente **fora** de F1

| Ação / capacidade | Motivo |
|-------------------|--------|
| `automation.plan.execute` (+ approve/create de plano de **escrita**) | F2 apenas |
| `automation.execution.rollback` | Escrita |
| `device.raw_output.read` | Evitar unless PM nomear diagnóstico; preferir discovery sanitizada |
| Qualquer ação nova inventada para CML/Forti | Proibido sem ADR + contrato |

### 4.4 SoD / `lab_class` / `sod_policy`

| Item | Postura F1 |
|------|------------|
| `sod_policy` | **N/A** (sem approve/execute de escrita) |
| ADR-0039 `lab_rbac` | **Não** se aplica a CML/Forti — permanece **`strict`** quando F2 existir |
| `lab_class` leitura | Ex. conceitual `lab_cml_iosxe_ro` / manter simulador até HW; Forti HW: **D-F-06** (ex. `lab_fortios_policy` na escrita) |

### 4.5 Aliases RO / WRITE (conceituais — já em B-038)

| Alias | Fase | Método | Lab |
|-------|------|--------|-----|
| `cml-controller-ro` | F1 | JWT CML `/api/v0/authenticate` | `.85` controller |
| `cml-iosxe-lab-ro` | F1 | `ssh_password` / `ssh_key` | nó IOS-XE |
| `cml-iosxe-lab-write` | F2 | SSH distinto | nó IOS-XE |
| `fortigate-lab-ro` | F1 | `api_token` RO | `.86` |
| `fortigate-lab-write` | F2 | `api_token` WRITE distinto | `.86` |

**Regra de ouro**: RO e WRITE **nunca** compartilham o mesmo segredo/alias.

### 4.6 Allowlist (proposta — D-F-03 **B** / D-CML-05)

Mínimo documentado na auditoria (sem apply nesta prep):

| Lab | Proposta mínima (worker → alvo) |
|-----|----------------------------------|
| CML F1 | `.85/32` TCP **443**; TCP **22** só se PM nomear validate de nó |
| Forti F1 | `.86/32` TCP **443** (sem SSH F1) |

Não incluir `/24` inteiro, portas “porque o probe passou”, mesclar CML+Forti na mesma allowlist,
nem CIDR produção.

---

## 5. Decisões PM abertas

### 5.1 Ratificadas (permanecem — bloqueiam I/O F1)

| ID | Estado | Efeito |
|----|--------|--------|
| **D-F-01** | **B** | Não abrir incremento Forti |
| **D-F-02** | **B** | Sem sessão RO Forti autenticada / cadastro |
| **D-F-03** | **B** | Allowlist só proposta |
| **D-F-10** | Adiado | Sem auth escrita F2 |
| **D-F-11** | **A** | B-037 antes do piloto Forti |
| **B-038** | Espera | CML/Forti pós-RouterOS |

### 5.2 Abertas (fechar antes de F1 / criação de `specs/0046`–`0047`)

| ID | Tema | Opções / notas | Bloqueia |
|----|------|----------------|----------|
| **D-CML-01** | Abrir incremento/spec CML `.85`? | A = abrir `0046-lab-cml-iosxe-leitura` · B = manter só docs | Spec 0046 |
| **D-CML-02** | Auth sessão leitura CML | Texto datado (quem, RO, escopo controller vs nó) | SC-CML-R |
| **D-CML-03** | Free vs limites de nós / imagens IOS-XE | Portal Cisco + UI autenticada RO | Inventário F1 |
| **D-CML-04** | OpenBao em `.85` vs só `.82` | Isolamento por VM | Cadastro credencial |
| **D-CML-05** | Allowlist apply CML | Proposta → apply **nomeado** | Validate live se host worker exige |
| **D-CML-06** | Faixa VLAN lab no CML | Não copiar 3000–3010 sem decisão | **F2** (não F1) |
| **D-F-04** | Onde rodam validate/OpenBao | A `.82` · B `.81` · C outro Linux — **não** `.86` | SC-FTG-R |
| **D-F-05** | Método RO Forti | Preferência prep: só `api_token` | Alias `fortigate-lab-ro` |
| **D-F-06** | `lab_class` HW Forti | Ex. `lab_fortios_policy` | F2 (tag F1 pode ser só leitura) |
| **D-F-07** | IDs de gate produto | Confirmar **SC-CML-R** / **SC-FTG-R** ≠ SC-134/SC-119 | Specs |
| **D-F-08** | Licença/versão FortiOS | GUI RO humana | AC inventário |
| **D-F-09** | Isolamento vs CIDR prod | Antes de afirmar “sem produção” | Narrativa de risco |
| **D-F-12** | Inventário Forti humano RO | Versão/licença/VDOM/interfaces | Pré-F1 |
| **D-B038-SEQ** | Ordem CML vs Forti | Serializar; evitar overlap WRITE | Cronograma |

### 5.3 Próximo passo recomendado (ainda sem I/O `.85`/`.86`)

1. Manter **espera** até **B-037** (ou pausa formal 0045).  
2. PM: sessão humana RO Forti (**D-F-12**) + UI CML autenticada (**D-CML-03**).  
3. Fechar D-F-04/07/08/09 e D-CML-01…03.  
4. Elevar D-F-02 / D-CML-02 e só então autorizar criação de `specs/0046` / `0047` + execução F1.

---

## 6. Fora de escopo desta prep

- Criar secrets, aliases, devices, allowlist apply  
- Conectar ou probear `.85` / `.86`  
- Código, migrações, playbooks novos  
- Commit / merge / push  
- F2 (escrita VLAN / `firewall_policy`)

---

## Referências

- `docs/reports/2026-09-18-auditoria-planejamento-cml-fortigate-b038.md`  
- `docs/reports/2026-09-18-plano-piloto-cml-fortigate.md`  
- `docs/reports/2026-09-18-plano-integracao-fortios-lab-86.md`  
- `docs/runbooks/topologia-vms-netops.md`  
- `docs/runbooks/fase-b-leitura-rb5009.md` (padrão SC-134-R)  
- `docs/ops/evidence/sc134r-leitura-rb5009-PENDING.md` (modelo de evidência)  
- `docs/adr/0016-…` (secret-bridge — via constituição/ADR-0016 no repo)  
- `docs/adr/0020-allowlist-de-dispositivos-em-tres-camadas.md`  
- `docs/adr/0039-aprovacao-lab-routeros-rbac.md`  
- `apps/worker/netops_worker/devices/fortios.py`  
- `apps/worker/netops_worker/devices/iosxe.py`  
- `packages/contracts/index.ts` (matriz de ações)  
- `specs/002-cadastro-validacao-dispositivos/contracts/rbac-matrix-2.md`
