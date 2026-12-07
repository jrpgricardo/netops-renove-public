# Fase B — Leitura RB5009 (planejamento)

**Incremento**: `0045-piloto-lab-routeros-vlan` · **Wave**: W4-B-RosVlan  
**Data**: 2026-09-17 · **Status**: ✅ **APROVADO** (PM Ricardo, 2026-09-17) — D-B-01…10; W4-B **READ** autorizado  
**Gate de leitura**: **SC-134-R** (pré-requisito explícito de SC-134 / T1241)  
**Artefato relacionado**: emenda de planejamento em `docs/adr/0037-bancada-lab-routeros.md` (**✅ APROVADA**)  
**Checklist operador/PM**: `checklists/fase-b-leitura.md`

> **VMs — wave de implementação READ (D-B-01 / D-B-04)**: autorizada só `lab-a`.  
> **Proibidas**: RB5009 / HW sem auth de sessão **leitura**; apply nftables;
> `netops-services` / CML / FortiGate-lab; `netops-e2e-lab` e `netops-integration` para
> validate desta wave; testes pesados simultâneos nas VMs de integração e E2E (serializar).  
> **Escopo**: somente READ (sem PUT/PATCH/DELETE/AWX write). Sem IPs/segredos neste artefato.

---

## 1. Objetivo

Provar que a **RB5009 de bancada é equipamento de laboratório** utilizável pela plataforma
**somente em leitura**, antes de qualquer escrita governada (SC-134 / T1241):

1. **Cadastrar** o device lab (org/ambiente corretos; `lab_class` / marcação de lab).
2. **Validar** HTTPS REST com credencial **`https_basic`** (usuário + senha RO) no OpenBao.
3. **Descobrir** campos de inventário (modelo, versão, serial, uptime; bridge/interfaces
   conforme gap §4).
4. **Confirmar** fingerprint TLS (`host_identity.confirm` — nunca TOFU).
5. **Classificar** falhas com vereditos estáveis do Incremento 2.
6. **Registrar** evidência **sanitizada** (sem IP, senha/usuário REST, dump autenticado).
7. **Auditar** sob RBAC existente (`device.validate`, `device.host_identity.confirm`, …).
8. **Listar** pré-requisitos de allowlist (tenant + host / ADR-0020) **sem aplicar** nftables.
9. **Abortar** limpo se qualquer regra de aborto disparar.
10. **Reter** a credencial RO até o **fim do piloto** (D-B-09 **A**); no encerramento,
    destroy no OpenBao **sem** alterar config via NetOps write; operador remove o usuário
    REST RO no box offline (**D-B-10 A** — SOP obrigatório; plataforma não remove via API).

**SC-134-R não conta** para a meta D-7-04 (3 idas + 1 rollback). Bloqueia T1241; não a
substitui.

---

## 2. Reuso (Incremento 2 — devices)

Não reinventar o circuito de leitura. Reusar o que já existe:

| Capacidade | Onde | Uso na Fase B |
|------------|------|----------------|
| `device.validate` | web + claim worker | Dispara validação HTTPS REST |
| `device.host_identity.confirm` | web API | Aceita fingerprint observado (explícito) |
| Discovery RouterOS | `apps/worker/netops_worker/devices/routeros.py` | GET `/rest/system/resource` → modelo, versão, serial, uptime |
| Classificação de falha | worker `classify` + vereditos ADR-0021 | `auth_failure`, `insufficient_authorization`, `host_identity_untrusted`, `unreachable`, `timeout`, … |
| Sanitização | `devices/sanitize` | Evidência e mensagens sem segredo |
| Secret-bridge device | ADR-0016 / 0019 | Credencial `https_basic` só em memória no caminho de validação; sem leitura geral |
| RBAC Inc 2 | `device.validate`, `device.host_identity.confirm`, `device.read`, … | Sem ações novas na Fase B (salvo decisão UX D-B-08) |

Canal REST RouterOS (D-7-06 / B-034): **HTTPS Basic Auth** (`https_basic` — usuário e
senha de console) — **não** Bearer/`api_token`. Detalhe: `correcao-auth-rest-https-basic.md`.
A Fase B usa o mesmo canal em modo **RO**.

---

## 3. Escopo da Fase B

### Dentro

- Cadastro do device lab + vínculo a credencial RO no OpenBao.
- Validate + discovery resource + confirm de fingerprint.
- Evidência sanitizada SC-134-R.
- Classificação de falhas e abort rules.
- Documentar placeholders de allowlist (tenant + host) — **listar, não aplicar**.
- Plano de retenção da credencial RO até o fim do piloto (**D-B-09 A**); revoke só no
  encerramento, com SOP offline (**D-B-10 A**).
- Decisões D-B-01…10 — ✅ **aprovadas** (PM Ricardo, 2026-09-17; letras conforme §11).

### Fora (não-objetivos explícitos)

- **Nenhuma** escrita AWX / playbook ida ou rollback na RB5009.
- **Nenhum** T1241 / SC-134 (escrita 3+1).
- **Nenhum** apply de nftables / `DEVICE_INSTALLATION_ALLOWLIST` (D-7-11 permanece).
- **Nenhum** PUT / PATCH / POST mutável / DELETE no equipamento (só GET REST de leitura).
- Produção; outras classes RouterOS; LLM no caminho; WIP demo.

---

## 4. Gaps de discovery (bridge / ports / vlan)

O worker RouterOS hoje, no caminho HTTPS, faz **GET `/rest/system/resource`** e popula
discovery com: vendor, model (`board-name`), `os_version`, `serial_number`,
`uptime_seconds` (e campos correlatos). **Não** há ainda GETs tipados de:

- `/rest/interface/bridge`
- `/rest/interface/bridge/port`
- `/rest/interface/bridge/vlan`
- inventário de interfaces além do que resource expõe (`interface_count` hoje pode
  permanecer `null`)

| Item | Candidato Fase B (implementação de leitura) | Diferir ao pré-check de escrita (W4-C / ADR-0038) |
|------|-----------------------------------------------|--------------------------------------------------|
| GET bridge / ports / vlan (somente leitura) | Estender discovery worker + testes | Pré-check web/playbook já exige bridge+tagged/untagged em escrita |
| Contagem de interfaces | Opcional na Fase B | Pode ficar `partial` / null até escrita |
| Assert de presença VLAN lab | **Fora** da Fase B (é pós-check de escrita) | SC-134 / pós-check |

**Decisão**: **D-B-06 = B** (PM Ricardo, 2026-09-17 / T1254) — **diferir** GET
`/rest/interface/bridge`, `/bridge/port` e `/bridge/vlan` ao pré-check de escrita
(**W4-C**). **Sem implementação** desses GETs na Fase B / W4-B.

Aceite mínimo de SC-134-R **não depende** dos GETs bridge/port/vlan: bastam resource +
fingerprint + validate + evidência. Inventário bridge fica para W4-C.

---

## 5. Critérios de aceite — SC-134-R (AC-B01…AC-B08)

| ID | Critério | Evidência esperada (sanitizada) |
|----|----------|----------------------------------|
| **AC-B01** | Device cadastrado como alvo de **lab** (não produção); org/ambiente corretos; marcação/`lab_class` coerente com ADR-0037 | ID de device (UUID), labels de lab, sem endereço em git |
| **AC-B02** | Validate HTTPS REST com credencial **RO** no OpenBao retorna veredito de sucesso de conectividade | `validation_attempt` / veredito `success`; alias de credencial (não valor) |
| **AC-B03** | Discovery a partir de GET `/rest/system/resource` expõe modelo, versão OS, serial, uptime (bridge/interfaces conforme D-B-06) | Campos de discovery persistidos/redigidos; sem raw autenticado no git |
| **AC-B04** | Fingerprint TLS observado ≠ TOFU: operador confirma com `device.host_identity.confirm` | Evento de confirmação + fingerprint **hash** (não cert completo) |
| **AC-B05** | Falhas classificadas nos vereditos Inc 2 (auth, autorização insuficiente, identidade, unreachable, timeout, …) — sem mensagem com senha/usuário REST ou IP em trilha | Casos negativos documentados ou reexecução controlada |
| **AC-B06** | Evidência SC-134-R em `docs/ops/evidence/` **sem** IP de bancada, senha/usuário REST, `.env`, dump OpenBao ou REST autenticado | Arquivo de evidência revisado (gitleaks limpo no path) |
| **AC-B07** | RBAC: validate e confirm exigem permissões corretas; negativa auditada; auditoria fail-closed | Tentativa negada + registro; sucesso com autor |
| **AC-B08** | Credencial RO **retida** até o fim do piloto (D-B-09 **A**); no encerramento, destroy OpenBao **não** altera config via NetOps; SOP offline no box obrigatório (D-B-10 **A**) | Registro de retenção agora; no encerramento: revoke + limpeza offline |

**Leitura aceita** = AC-B01…AC-B08 verdes sob confirmação de sessão **de leitura** (D-B-01),
com D-B-07 (emenda ADR) aprovada. Só então T1241 pode ser desbloqueado por auth **de escrita**
separada.

---

## 6. Regras de aborto (Fase B — leitura)

| # | Condição | Ação |
|---|----------|------|
| A1 | Dúvida de que o alvo seja **produção** ou fora da bancada lab | Abortar; não cadastrar / não validar |
| A2 | Fingerprint TLS diverge do registrado / operador recusa confirm | Abortar; veredito `host_identity_untrusted`; sem reintento TOFU |
| A3 | Credencial não é RO / papel no equipamento permite escrita indevida (D-B-03) | Abortar até matriz de grupo corrigida |
| A4 | Allowlist/host policy pedida como **apply** sem D-7-11 / D-B-05 | Abortar; apenas documentar placeholders |
| A5 | Qualquer pedido de PUT/PATCH/DELETE/AWX write / T1241 nesta fase | Abortar; redirecionar a W4-C após SC-134-R |
| A6 | Segredo, IP de bancada ou dump autenticado prestes a ir para git/chat | Abortar publicação; reescrever evidência sanitizada |
| A7 | Auth de sessão é só a de **escrita**, ou está ausente (D-B-01) | Não iniciar I/O; obter confirmação de **leitura** |
| A8 | VM inadequada ou testes pesados em conflito (integração ∥ E2E-lab) (D-B-04) | Serializar / trocar VM; não improvisar |

---

## 7. Allowlist — pré-requisitos sem apply

Conforme ADR-0020 e D-7-11 / **D-B-05 A**:

### Placeholders a listar (documentação apenas — **não** aplicar)

| Camada | Placeholder (lógico) | Estado nesta fase |
|--------|----------------------|-------------------|
| Tenant / org | org de lab do piloto | listar |
| Ambiente | ambiente de lab (não produção) | listar |
| Host lógico / destino | hostname lógico do device lab na plataforma | listar |
| Instalação | `DEVICE_INSTALLATION_ALLOWLIST` (host policy) | **não** editar runtime |
| Rede host | regras nftables de isolamento / allowlist de egresso | **não** apply |

Regras **exatas propostas** (ainda não aplicadas): ver
`docs/runbooks/fase-b-allowlist-propostas-rb5009-ro.md` (tenant host +
`DEVICE_INSTALLATION_ALLOWLIST` + `destino <CIDR> 443`).

- **Não** editar `DEVICE_INSTALLATION_ALLOWLIST` em runtime de host.
- **Não** aplicar nftables.
- Apply só após decisão nomeada **D-7-11**.

A Fase B pode **falhar fechada** se o destino ainda não estiver autorizável pela política
já existente no ambiente — isso é diagnóstico, não autorização para abrir firewall.

---

## 8. Credencial RO e revoke

### Cadastro (após D-B-02 / D-B-03)

- Usuário REST **somente leitura** no equipamento (grupo RouterOS conforme D-B-03) +
  senha; método plataforma **`https_basic`**.
- Segredo só no OpenBao; alias referenciado pelo device; secret-bridge no validate.
- Nunca colar usuário/senha em chat, evidência ou ticket.

### Retenção e revoke / remoção (AC-B08 · D-B-09 **A** · D-B-10 **A**)

| Passo | Quando | Onde | Altera device via NetOps? |
|-------|--------|------|---------------------------|
| Reter alias RO + usuário REST no box | Até o **fim do piloto** | OpenBao + equipamento | Não |
| Destroy / rotação da versão no OpenBao | Encerramento do piloto | Plataforma | Não |
| Invalidação de vereditos da versão antiga | Após destroy | Plataforma (Inc 2) | Não |
| Remoção offline do usuário REST RO no equipamento | **Após** revoke OpenBao | Operador no box (Winbox/CLI local) | Fora do caminho NetOps write — **obrigatório (D-B-10 A)** |

A plataforma **não** remove o usuário REST da RB5009 via API nesta fase. SOP: operador limpa
offline depois do destroy no cofre.

---

## 9. Fluxo UX (outline)

1. Operador (com auth de sessão **leitura**) abre Inventário → cadastra device lab RouterOS
   (ou reutiliza cadastro existente se já lab).
2. Associa alias de credencial RO (OpenBao) — sem valor na UI.
3. Dispara **Validar** (`device.validate`) → worker GET `/rest/system/resource`.
4. Se fingerprint novo/divergente: UI pede **Confirmar identidade do host**
   (`device.host_identity.confirm`) — botão gated (D-B-08); nunca auto-aceitar.
5. Exibe discovery (modelo, versão, serial, uptime; bridge/ifaces **diferidos** — D-B-06 **B**).
6. Operador/PM anexa evidência sanitizada SC-134-R.
7. **Mantém** credencial RO até o fim do piloto (**D-B-09 A**); no encerramento: destroy
   OpenBao + remoção offline no box (**D-B-10 A**) — sem write AWX / sem remoção via API NetOps.
8. **Não** há botão de executar playbook / Automação write neste fluxo de Fase B.

Mensagens: código + veredito; nunca senha/usuário REST, nunca IP em cópia para git.

---

## 10. Matriz de testes — Fase B (U / C / I / V / E)

| ID | Camada | Cenário | Gate / ambiente | Notas |
|----|--------|---------|-----------------|-------|
| U-B01 | Unidade | Parser resource → discovery (modelo/versão/serial/uptime) | `test:unit` / worker pytest | Já parcial no Inc 2; regressão |
| U-B02 | Unidade | Classificação auth / TLS / unreachable | unit worker | Sem I/O real |
| U-B03 | Unidade | Sanitização não vaza Basic Auth / senha | unit | Constitution I |
| C-B01 | Contrato | Matriz: `device.validate` / `host_identity.confirm` sem `?` | `test:contract` | Sem ação nova obrigatória |
| I-B01 | Isolamento | Org A não valida/lê device B | integração VM | Serializar com D-B-04 |
| V-B01 | Validação | Cadastro + credential RO + validate HTTPS | `lab-a` (D-B-04 **A**) + auth leitura | T1249 ✅ |
| V-B02 | Validação | Confirm fingerprint + discovery resource | idem | AC-B03/04 |
| V-B03 | Validação | Casos de falha classificada (credencial errada / fingerprint) | lab controlado | AC-B05 |
| E-B01 | E2E leitura | Jornada UX validate + confirm na RB5009 lab | lab físico + auth leitura | SC-134-R |
| E-B02 | E2E evidência | Pacote sanitizado sem IP/senha REST | revisão + gitleaks path | AC-B06 |
| E-B03 | E2E revoke | Destroy OpenBao; device config intacta | lab + SOP D-B-10 | AC-B08 |

**Fora desta matriz**: E-03 / SC-134 (escrita) permanece em W4-C.

---

## 11. Decisões PM (D-B-01…D-B-10) — ✅ APROVADAS

**Status**: ✅ **APROVADAS** — PM Ricardo, **2026-09-17** (T1248).  
Fecham o planejamento; autorizam W4-B **somente READ** em `lab-a` (D-B-01 / D-B-04).  
I/O de leitura ainda exige a confirmação de sessão **leitura** nomeada em cada sessão
operacional; este registro **não** autoriza escrita nem T1241.

### Opções (letra) e escolha

| ID | Tema | A | B | Escolha |
|----|------|---|---|---------|
| **D-B-01** | Auth sessão **leitura** RB5009 | Autorizar **somente** sessão nomeada de leitura (sem escrita) | Adiar / não conceder | **A** |
| **D-B-02** | Aliases OpenBao RO vs write | Duas aliases (RO nesta fase; write futura só W4-C); usar **apenas RO** agora | Uma alias compartilhada | **A** |
| **D-B-03** | Grupo RouterOS do usuário REST RO | Grupo mínimo REST **somente leitura** (`read`+`rest-api`; Basic Auth) | Reutilizar grupo com write | **A** |
| **D-B-04** | VM do cadastro/validate | `lab-a` (única); demais VMs NetOps **proibidas** nesta wave | Usar outra VM do inventário | **A** |
| **D-B-05** | Allowlist / ADR-0020 | Só placeholders/documentação; **não** apply nftables/allowlist até D-7-11 | Aplicar allowlist/nftables nesta wave | **A** |
| **D-B-06** | GETs bridge/port/vlan no worker | Estender discovery na Fase B | Diferir ao pré-check de escrita (**W4-C**) | **B** |
| **D-B-07** | Emenda ADR-0037 (SC-134-R) | Aprovar emenda + SC-134-R como gate **obrigatório** antes de T1241 (Status APROVADO original **permanece**) | Rejeitar emenda | **A** |
| **D-B-08** | UX confirm identidade | UI deve respeitar `device.host_identity.confirm` (botão gated; sem carona) | Não polish / carona de validate\|update | **A** |
| **D-B-09** | Credencial RO pós-baseline | **Manter** RO até o **fim do piloto**; revogar no encerramento | Revoke imediato na plataforma pós-baseline SC-134-R | **A** |
| **D-B-10** | Limpeza usuário REST RO no equipamento após revoke | SOP **obrigatório**: operador remove usuário REST na RB5009 após revoke OpenBao; plataforma **não** remove via API | Limpeza no box opcional | **A** |

### Tabela-resumo das decisões

| ID | Decisão aprovada |
|----|------------------|
| **D-B-01** | **A** — sessão nomeada de **leitura** autorizada (sem escrita); wave READ só em `lab-a`; distinta da auth de escrita (T1241). Sem ela, sem I/O. |
| **D-B-02** | **A** — duas aliases OpenBao (RO nesta fase; write só em W4-C); nesta fase usar **apenas** a RO. |
| **D-B-03** | **A** — grupo mínimo REST somente leitura (`https_basic`); write proibido no grupo RO. |
| **D-B-04** | **A** — cadastro/validate pontual em `lab-a`; demais VMs NetOps proibidas para esta wave de leitura. |
| **D-B-05** | **A** — somente placeholders/documentação; **não** apply (`DEVICE_INSTALLATION_ALLOWLIST` / nftables) até D-7-11. |
| **D-B-06** | **B** — diferir GET bridge/port/vlan ao W4-C; **sem** implementação desses GETs em W4-B (T1254). |
| **D-B-07** | **A** — emenda ADR-0037 (SC-134-R) **aprovada** como gate obrigatório antes de T1241; status APROVADO da decisão original de bancada **inalterado**. |
| **D-B-08** | **A** — UI respeita `device.host_identity.confirm` (botão gated; sem carona de validate/update). |
| **D-B-09** | **A** — manter a credencial RO até o **fim do piloto**; revogar no encerramento (não no fechamento imediato de SC-134-R). |
| **D-B-10** | **A** — SOP obrigatório: após revoke no OpenBao, operador remove o usuário REST RO na RB5009 offline; a plataforma **não** remove via API nesta fase. |

Checklist de partida: `checklists/fase-b-leitura.md`.

---

## 12. Relação com W4-A / W4-C

| Fatia | Gate | Estado |
|-------|------|--------|
| W4-A | SC-133 / T1240 | Feito (simulador) |
| **W4-B** | **SC-134-R** | ✅ Planejamento aprovado (D-B-* / T1248–T1249); **impl. READ** autorizada em `lab-a` |
| W4-C | SC-134 / T1241+ | **Bloqueado** até SC-134-R + auth escrita nomeada; GETs bridge (D-B-06 **B**) entram aqui |

---

## 13. Rastreabilidade

- Spec US-R0 · SC-134-R · tasks T1247–T1254  
- ADR-0037 (emenda Fase B **✅ APROVADA** 2026-09-17) · ADR-0020 · ADR-0016/0019 · ADR-0021  
- Inc 2: `device.validate`, `host_identity.confirm`, discovery RouterOS  
- Constitution I (segredos) · V (lab) · CLAUDE.md (HW / VM / abortos)  
- D-B-01…10 ✅ (PM Ricardo, 2026-09-17)

---

## 14. O que este documento autoriza / não autoriza

**Autoriza**: planejamento fechado; implementação W4-B **somente READ** em `lab-a`
após auth de sessão **leitura** nomeada (D-B-01); SC-134-R como gate obrigatório antes
de T1241.

**Não autoriza**: escrita AWX / T1241; apply de firewall; GETs bridge/port/vlan nesta
wave (D-B-06 **B**); cópia de `.env`/certificados entre VMs; exposição de IP/senha REST em
artefatos; commit/merge/push sem pedido explícito do PM.
