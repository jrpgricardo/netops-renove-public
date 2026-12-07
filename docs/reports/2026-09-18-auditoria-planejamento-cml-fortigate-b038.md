# Auditoria sanitizada e planejamento — CML (`.85`) / FortiGate-VM (`.86`) · B-038

**Data**: 2026-09-18 · **Tipo**: auditoria RO + planejamento (**sem I/O de escrita**, sem código, sem commit)  
**Backlog**: **B-038** · Planos irmãos: `2026-09-18-plano-piloto-cml-fortigate.md`, `2026-09-18-plano-integracao-fortios-lab-86.md`  
**Autor da sessão**: agente em `lab-a` (`.82`) com escopo PM explícito para auditoria RO em `.85`/`.86`

---

## Declaração de VMs

```text
VMs autorizadas:
  lab-a (10.0.2.82) — documentação e probes RO leves
  netops-cml-free (10.0.2.85) — auditoria somente leitura (interface/API pública)
  netops-fortigate-lab (10.0.2.86) — auditoria somente leitura (HTTPS/SSH banner; sem login)

VMs proibidas nesta etapa:
  netops-integration (.80), netops-e2e-lab (.81), lab-b (.83), netops-services (.84)
  RB5009 / hardware real / produção
```

**Não feito**: criar credenciais/tokens; cadastrar dispositivos; allowlist/nftables apply; AWX;
VLAN/política/rota/NAT/usuário/certificado/interface; iniciar nós CML; automação; merge/push.

---

## 1. Relatório de auditoria sanitizado

### 1.1 Cisco CML — `netops-cml-free` (`.85`)

| Item | Resultado (sanitizado) |
|------|------------------------|
| Alcance ICMP | **UP** (lab `/24`) |
| Serviços | TCP **22**, **80**, **443** abertos; **9090** (Cockpit Linux guest); **1122** aberta (não caracterizada sem auth) |
| Identidade UI | Título HTML `CML²`; certificado TLS OU = **Cisco Modeling Labs** |
| Product API (sem auth) | `GET /api/v0/system_information` → JSON público; OpenAPI descreve superfície CML 2.10 (paths autenticados) |
| Versão | **`2.10.0+build.13`** |
| Estado controller | **`ready`: true** |
| Features (campo público) | lista vazia neste endpoint |
| SSH pubkey auth (flag API) | `allow_ssh_pubkey_auth`: false |
| Labs / imagens / licensing | `GET /api/v0/labs` e `/licensing` → **401** (exige credencial — **não** obtido) |
| Imagens oficiais / limites de nós / topologias existentes | **Não inventariados** sem login — pendente auditoria humana autenticada RO |
| Edição Free vs Personal | **Não confirmada** via API pública; confirmar no portal Cisco / UI autenticada |
| Validate NetOps vs nó IOS-XE | Worker atual: SSH `ios-xe` (`show version`); playbook VLAN lab hoje fala com **simulador HTTP**, não com nó CML |

**Conclusão CML**: controller CML 2.10 pronto e alcançável; inventário de labs/nós/imagens **bloqueado por auth**. Adequado a F1 após credencial RO no OpenBao + decisão PM.

### 1.2 FortiGate-VM — `netops-fortigate-lab` (`.86`)

| Item | Resultado (sanitizado) |
|------|------------------------|
| Natureza | **Appliance FortiOS** (não host Ubuntu) — confirmado por TLS CN=`FortiGate` / O=`Fortinet Ltd.` |
| Alcance ICMP | **UP** |
| Serviços | TCP **22**, **80**, **443** abertos; **541** aberto (TLS; típico FGFM/Forti-related); **8443/10443** fechados nesta sonda |
| HTTPS | GUI SPA (`FortiGate` / `fos-root`); `HEAD /` → **405**; `/logincheck` → **200** |
| API sem token | `/api/v2/monitor|cmdb/…` → **401** |
| SSH | Banner **não**-OpenSSH — gestão admin Forti, **não** `ubuntu@` |
| Versão FortiOS / licença-eval / VDOM / rotas / interfaces detalhadas | **Não obtidos** — exigem GUI/console autenticada RO (operador humano) ou token RO futuro |
| Isolamento vs produção | L3 no mesmo `/24` lab NetOps; **não** há prova documental de ausência de rota prod — **D-F-09 aberto** |
| Cadastro NetOps / allowlist | Ausentes; AWX Lab allowlist aponta a **simuladores**, não ao appliance |

**Conclusão Forti**: appliance FortiGate vivo na gestão; integração NetOps **não iniciada**; inventário de licença/versão/VDOM **pendente** sessão humana RO.

### 1.3 O que **não** foi registrado

Senhas, tokens, cookies de sessão, PEM de certificado, dumps de config, MACs completos, nomes de labs, conteúdo de topologias, serial Fortinet, IPs além do inventário oficial `.85`/`.86`.

### 1.4 Inventário de capacidades **já no produto** (repo — reuso)

| Capacidade | Estado | Paths |
|------------|--------|-------|
| Par piloto `(cisco_ios_xe, vlan)` | Homologado (simulador) | `lab_iosxe_vlan.yml` + rollback; `simulador_iosxe_vlan` |
| Par piloto `(fortios, firewall_policy)` | Homologado (simulador) | `lab_fortios_fw_policy.yml` + rollback; `simulador_fortios_policy` |
| Worker FortiOS RO | Existe | `apps/worker/netops_worker/devices/fortios.py` (`api_token` + TLS pin) |
| `sod_policy` ADR-0039 | `lab_rbac` **somente** `lab_routeros_vlan`+(routeros,vlan) | CML/Forti permanecem **`strict`** |
| Stack NetOps em `.86` | N/A | OpenBao/web em `.82`/`.81` (D-F-04) |

---

## 2. Plano F1 — leitura CML/Cisco e FortiGate

**Objetivo**: cadastro + validate + discovery **somente leitura** nos labs, espelhando SC-134-R (sem escrita AWX).

### 2.1 Pré-condições (gates)

| Gate | CML (`.85`) | Forti (`.86`) |
|------|-------------|---------------|
| Escopo / incremento | Spec/tarefa nomeando `.85` (Autonomia lab) | **D-F-01/02 Autorizados (lab)** |
| Concorrência | Preferir **B-037** antes de F1 pesado | **D-F-11** recomendado |
| Auth sessão **leitura** | Distinta de escrita futura | Distinta (D-F-02 lab) |
| Isolamento NIC/CIDR | Confirmar lab-only | Fechar **D-F-09** |
| Licença/versão | UI CML autenticada RO | Fechar **D-F-08** (GUI RO humana) |
| Allowlist | Mínima + trap sob Autonomia | **D-F-03** lab |
| OpenBao | Cofre instalação Linux (`.85` ou `.82`) | **Nunca** na appliance; **D-F-04** |

### 2.2 Sequência F1 (por lab)

1. Decisões PM da §7 elevando leitura.  
2. Operador: inventário humano RO (CML UI / Forti GUI) → preencher evidência sanitizada.  
3. Proposta allowlist (sem apply até decisão).  
4. Criar **apenas** aliases **RO** no OpenBao (sem WRITE).  
5. Cadastrar device + `host_identity.confirm` (fingerprint TLS — sem TOFU).  
6. Validate + discovery sanitizada (CML: nós/labs metadados; Forti: monitor status).  
7. Binding `lab_class` **somente leitura** (ex. futuro `lab_cml_iosxe_ro` / manter simulador até HW).  
8. Evidência: IDs, vereditos, hashes públicos — **zero** segredo.  
9. Gates: unit/contract em `.82`; isolation em `.80` **só** quando autorizado; E2E `.81` serializado.

### 2.3 Critérios de aceite F1

- Validate verde com fingerprint pinado.  
- Discovery sem campos proibidos (ADR sanitização).  
- Nenhuma mutação em lab (nós CML inalterados; Forti sem mudança de config).  
- RBAC: só `device.*` leitura / validate; **sem** `automation.plan.execute` nesta fase.  
- SoD: N/A para F1 (sem approve/execute de escrita).

---

## 3. Plano F2 — escrita limitada (futuro)

Só após F1 verde + auth de sessão **escrita** distinta.

### 3.1 Cisco IOS-XE VLAN (via CML)

| Item | Proposta |
|------|----------|
| Par | `(cisco_ios_xe, vlan)` — já no piloto de simulador |
| Alvo | Nó IOS-XE **dentro** do CML (não o controller CML como device de VLAN) |
| Playbooks | Reusar `lab_iosxe_vlan.yml` / `rollback_iosxe_vlan.yml` (hashes em `CONTENT_HASHES.md`) após pin vs nó real |
| `lab_class` | Novo (ex. `lab_cml_iosxe_vlan`) — **≠** `lab_routeros_vlan` |
| `sod_policy` | **`strict`** (ADR-0039: `lab_rbac` não se aplica) |
| Pré-check | Espelhar Corte B simulador + limites faixa VLAN **lab** (definir no spec; não reusar 3000–3010 RouterOS sem decisão) |
| AWX | `.81` apenas; serializar vs `.80` |
| Meta sugerida | 3 idas + 1 rollback (espelho D-7-04) com gate ID próprio (**≠ SC-134**) |

### 3.2 FortiOS `firewall_policy`

| Item | Proposta |
|------|----------|
| Par | `(fortios, firewall_policy)` |
| Alvo | Appliance `.86` |
| Playbooks | `lab_fortios_fw_policy.yml` / rollback `status=disable` |
| `lab_class` | Ex. `lab_fortios_policy` (**D-F-06**) |
| `sod_policy` | **`strict`** |
| Pré-check | Objetos/policy tipados; VDOM explícito; deny-by-default limites vendor |
| Sessão escrita | **D-F-10** (hoje adiado) |
| Meta | 3+1 com gate ID próprio (**≠ SC-119**, **≠ SC-134**) |

### 3.3 Fora de F2

NAT amplo, VPN, DHCP, rotas de produção, novos VDOMs, troca de firmware, scale-out CML, produção.

---

## 4. Requisitos de credenciais RO / WRITE (separadas)

| Alias (conceito) | Lab | Método | Uso | Proibido |
|------------------|-----|--------|-----|----------|
| `cml-controller-ro` | `.85` controller | HTTPS JWT CML RO | Listar labs/imagens/licensing | Iniciar/parar nós; editar labs |
| `cml-iosxe-lab-ro` | nó IOS-XE | `ssh_password` / `ssh_key` (catálogo) | Validate/discovery | Config write |
| `cml-iosxe-lab-write` | nó IOS-XE | Credencial **distinta** | Só F2 AWX | Reusar RO |
| `fortigate-lab-ro` | `.86` | `api_token` **RO** (D-F-05) | F1 monitor/status | Escrita policy |
| `fortigate-lab-write` | `.86` | Token **WRITE** distinto | Só F2 | Reusar RO |

**Regras**

- OpenBao só em VM Linux NetOps (**D-F-04**); never “cofre na appliance”.  
- Secret-bridge em memória; sem valor em audit/API/UI (ADR-0016).  
- Rotação ≠ leitura geral.  
- Revogação destrói versões — processo advertido.  
- **Não criar nenhum alias nesta etapa.**

---

## 5. Proposta de allowlists temporárias (**sem apply**)

Alinhado a **ADR-0020** (três camadas) e postura **D-F-03 B** / D-C-02 B.

| Camada | CML F1 | Forti F1 |
|--------|--------|----------|
| Instalação (nftables host worker) | Proposta mínima: worker → `.85/32` **TCP 443**; SSH **22** só se PM nomear validate de nó | Proposta mínima: worker → `.86/32` **TCP 443** (sem SSH F1) |
| Tenant / destino autorizado | `authorized_destination` `kind=host` exact | Idem |
| App instalação | `DEVICE_INSTALLATION_ALLOWLIST` (não misturar com `CONNECTOR_ALLOWLIST`) | Idem |
| Runtime / claim | mTLS + claim; sem org solto | Idem |

**TTL / trap**: janela UTC (máx. sugerido 4 h ou fim do ensaio); `remove` em EXIT/INT/TERM; evidência `status` antes/depois.  
**Não incluir**: CIDR produção, `/24` inteiro “por comodidade”, `.80`–`.84`, mesclar CML+Forti na mesma allowlist, portas 80/541 “porque o probe passou”, `0.0.0.0/0`.  
**Apply**: somente após decisão PM **nomeada** (elevar D-F-03 / D-CML allowlist); host do apply = onde roda o worker (**D-F-04**), nunca na appliance.

---

## 6. Aceite, abortos, rollback e evidências

### 6.1 Aceite (resumo)

| Fase | Aceite |
|------|--------|
| Auditoria (esta) | Metadados sanitizados versionáveis; gaps explícitos |
| F1 | Validate+discovery verdes; zero mutação; evidência sanitizada |
| F2 | 3+1 com SoD **strict**; pré/pós/rollback; hashes pinados; janela+backup+papéis |

### 6.2 Abortos (espelho P2 — IDs próprios no spec futuro)

- Dúvida de produção / fingerprint diverge / TOFU  
- Allowlist apply sem auth / drift AWX / motor indisponível  
- Credencial RO usada para escrita / WRITE criada cedo demais  
- `sod_policy=lab_rbac` pedido para CML/Forti (inválido)  
- Segredo/IP sensível a ir para git/chat  
- Overlap com SC-134 WRITE RouterOS sem B-037  

### 6.3 Rollback

- Cisco VLAN: playbook `rollback_iosxe_vlan.yml`  
- Forti policy: `rollback_fortios_fw_policy.yml` (`disable`)  
- Allowlist: trap de remoção  
- Credenciais: revoke no cofre (processo), não “desfazer” trilha  

### 6.4 Evidências (sanitizadas)

IDs plano/execução; `created_by`/`approved_by`/`executed_by`/`sod_policy=strict`; vereditos; hashes públicos; hostname VM NetOps; **sem** dumps/tokens/IPs extras.

Template sugerido (futuro): `docs/ops/evidence/b038-cml-forti-*-TEMPLATE.md` — **não criado** até PM pedir artefato separado.

---

## 7. Decisões — Autonomia de Laboratório (emenda 2026-09-18)

### 7.1 Estado atual

| ID | Estado | Efeito |
|----|--------|--------|
| **D-F-01** | **Autorizado (lab)** | Abrir/usar incremento Forti lab quando declarado |
| **D-F-02** | **Autorizado (lab)** | Sessão RO Forti autenticada / cadastro lab |
| **D-F-03** | **Autorizado (lab)** | Allowlist mínima + trap |
| **D-F-10** | Adiado | Sem auth escrita F2 até wave explícita |
| **D-F-11** | Recomendado | Preferir B-037 antes de F1 pesado |
| **B-038** | Lab sob Autonomia | Declarar `.85`/`.86` na tarefa |

### 7.2 Ainda a fechar na sessão operacional

| ID | Tema | Opções / notas |
|----|------|----------------|
| **D-F-04** | Onde rodam validate/OpenBao | A `.82` · B `.81` · C outro Linux — **não** `.86` |
| **D-F-05** | Método RO Forti | Preferência: só `api_token` |
| **D-F-06** | `lab_class` HW Forti | Ex. `lab_fortios_policy` |
| **D-F-07** | IDs de gate produto CML/Forti | ≠ SC-134 / ≠ SC-119 |
| **D-F-08** | Licença/versão FortiOS | GUI RO humana |
| **D-F-09** | Isolamento vs CIDR prod | Antes de afirmar “sem produção” |
| **D-F-12** | Inventário Forti humano RO | Versão/licença/VDOM/interfaces |
| **D-CML-01** | Abrir incremento/spec CML `.85`? | A/B |
| **D-CML-02** | Auth sessão leitura CML | Texto datado |
| **D-CML-03** | Free vs limites de nós / imagens IOS-XE | Portal + UI |
| **D-CML-04** | OpenBao em `.85` vs só `.82` | Isolamento |
| **D-CML-05** | Allowlist apply CML | Proposta → apply nomeado |
| **D-CML-06** | Faixa VLAN lab no CML | Não copiar 3000–3010 sem decisão |
| **D-B038-SEQ** | Ordem CML vs Forti | Serializar; evitar overlap WRITE |

### 7.3 Próximo passo recomendado (sem I/O)

1. Manter **espera** até **B-037** (ou pausa formal 0045).  
2. PM: sessão humana RO Forti (**D-F-12**) + UI CML autenticada para Free/limites/imagens.  
3. Fechar D-F-04/08/09 e D-CML-01…03.  
4. Só então elevar D-F-02 / D-CML-02 e iniciar **F1** sob spec dedicada.

---

## Referências

- `docs/runbooks/topologia-vms-netops.md`  
- `docs/runbooks/instalacao-cml-free-planejamento.md`  
- `docs/runbooks/instalacao-fortigate-lab-planejamento.md`  
- `docs/reports/2026-09-18-plano-piloto-cml-fortigate.md`  
- `docs/reports/2026-09-18-plano-integracao-fortios-lab-86.md`  
- `docs/reports/2026-09-18-planejamento-b037-b038-sc134-bloqueada.md`  
- `docs/adr/0020-allowlist-de-dispositivos-em-tres-camadas.md`  
- `docs/adr/0039-aprovacao-lab-routeros-rbac.md` (`strict` para não-RouterOS)  
- `deploy/compose/awx-lab/playbooks/CONTENT_HASHES.md`  
- `apps/worker/netops_worker/devices/fortios.py`
