# Runbook operador — Fase B leitura RB5009 (SC-134-R)

**Incremento**: `0045-piloto-lab-routeros-vlan` · **Gate**: **SC-134-R**  
**Tasks**: T1253 (este runbook) · T1252 (evidência sanitizada)  
**Doc de planejamento**: `specs/0045-piloto-lab-routeros-vlan/fase-b-leitura-rb5009.md`  
**Checklist**: `specs/0045-piloto-lab-routeros-vlan/checklists/fase-b-leitura.md`  
**Template de evidência**: `docs/ops/evidence/sc134r-leitura-rb5009-TEMPLATE.md`  
**Roteiro alias RO (manual)**: `docs/runbooks/fase-b-cadastro-alias-ro.md`  
**Roteiro T1250/T1251**: `docs/runbooks/fase-b-validacao-leitura-t1250-t1251.md`

> **SC-134-R ≠ SC-134.** Esta fase é **somente leitura**. Não conta para a meta 3+1
> (D-7-04). Bloqueia T1241; não a substitui.

---

## VMs desta operação

| Papel | Hostname | Nota |
|-------|----------|------|
| **Autorizada** | `lab-a` | Única VM para execução de leitura RB5009 lab nesta fase |
| Inventário | `docs/runbooks/topologia-vms-netops.md` | Consultar hostnames; **não** copiar endereços para evidência |

**Proibidas nesta operação**: `netops-integration`, `netops-e2e-lab` (não improvisar validate
fora de `lab-a`), `netops-services`, `netops-cml-free`, `netops-fortigate-lab`;
qualquer apply de nftables; qualquer escrita AWX / playbook na RB5009.

---

## 1. Pré-requisitos (não iniciar sem todos)

1. **Decisões D-B-01…D-B-10** respondidas e registradas (checklist §A). Em especial:
   - **D-B-01 A** — auth de sessão **leitura** nomeada (distinta da auth de escrita).
   - **D-B-07 A** — emenda ADR-0037 (SC-134-R) aprovada por escrito.
   - **D-B-09 A** — credencial RO **retida** até o fim do piloto (revoke só no encerramento).
   - **D-B-10 A** — limpeza offline do usuário REST RO no equipamento **obrigatória** após revoke
     na plataforma; NetOps **não** remove via API (ver §6).
2. Execução **somente** em `lab-a`.
3. Usuário REST **somente leitura** criado **offline no equipamento** (Winbox/CLI local),
   com grupo `read`+`rest-api` conforme **D-B-03** (sem `write` no box).
4. Org/ambiente de **lab**; marcação / `lab_class` coerente com ADR-0037
   (`lab_routeros_vlan` ou equivalente de bancada — **não** produção).
5. Operador com RBAC: `device.validate`, `device.host_identity.confirm` (e leitura de
   inventário se aplicável).
6. Canal de evidência acordado: copiar o TEMPLATE para um arquivo datado **ou** preencher
   o stub `PENDING` — **sem** colar segredo, endereço de bancada ou fingerprint completo.

**Proibido no pré-voo**: colar usuário/senha em chat, ticket, commit ou este runbook; apply de
allowlist/nftables; abrir Automação / AWX write.

---

## 2. Passos operacionais (leitura)

Ordem fixa. Abortar (§5) se qualquer regra disparar.

### 2.1 Criar credencial na UI (OpenBao)

1. Em Credenciais / cofre da plataforma, criar alias com tipo **`https_basic`** (usuário + senha RouterOS REST).
2. Informar usuário e senha **somente** nos campos da UI de criação (uma vez).
3. Confirmar que o alias ficou referenciável; **não** reexibir nem copiar os valores para fora.
4. **Nunca** colar credencial em chat, evidência, issue ou terminal compartilhado.

Recomendação de planejamento (D-B-02): alias **RO** separado do futuro alias de escrita
(W4-C). Não reutilizar credencial de escrita nesta fase.

### 2.2 Cadastrar o dispositivo

1. Inventário → novo dispositivo (ou reutilizar cadastro já marcado como lab).
2. Fabricante / plataforma: **MikroTik / RouterOS**.
3. Associar o **alias** da credencial RO (não o valor).
4. Garantir org/ambiente de lab e marcação de lab (`lab_class` / labels).
5. Anotar na evidência apenas o **`device_id`** (UUID) — sem endereço de gerência.

### 2.3 Validar (primeira passagem)

1. Disparar **Validar** (`device.validate`).
2. Esperar veredito estável do Incremento 2 (ADR-0021).
3. Registrar na evidência: `validation_attempt` / **veredito** e **kind** da falha, se houver.
4. Se `host_identity_pending` → seguir §2.4. Se `success` sem pendência de identidade → §2.5.
5. Se `host_identity_untrusted`, `auth_failure`, `insufficient_authorization`,
   `unreachable`, `timeout`, etc. → classificar (§4), corrigir causa **fora** de escrita
   AWX, e só então repetir. Não improvisar TOFU.

### 2.4 Confirmar identidade do host

1. Comparar o fingerprint **observado** com o esperado **no console do equipamento**
   (fora do git). Na evidência, registrar só: evento de confirmação, **kind**
   (`host_identity_pending` → confirmado) e, se a UI expuser, **hash/resumo** — **nunca**
   o fingerprint completo, certificado raw ou PEM.
2. Com permissão `device.host_identity.confirm`, confirmar explicitamente na UI.
3. **Nunca** auto-aceitar (sem TOFU).

### 2.5 Re-validar

1. Disparar **Validar** de novo após o confirm.
2. Aceite de conectividade: veredito de sucesso de leitura (`success`).
3. Registrar veredito final + `device_id`.

### 2.6 Conferir discovery (somente leitura)

1. Confirmar campos de inventário a partir de GET `/rest/system/resource` (Inc 2):
   modelo (`board-name`), versão de OS, serial, uptime (e correlatos).
2. Bridge / ports / vlan: só se **D-B-06** tiver aprovado extensão nesta fase; caso
   contrário, anotar `deferred` — **não** bloqueia AC mínimo de SC-134-R.
3. Na evidência: kinds/campos presentes (`model`, `os_version`, `serial_number`, …) —
   **sem** dump REST autenticado e **sem** endereço.

### 2.7 Fechar evidência SC-134-R

1. Preencher `docs/ops/evidence/sc134r-leitura-rb5009-TEMPLATE.md` (cópia datada) ou
   atualizar o stub PENDING → resultado.
2. Revisar o arquivo: zero segredo/credencial, zero endereço de bancada, zero fingerprint completo,
   zero `.env` / dump OpenBao.
3. Opcional local: `gitleaks dir docs/ops/evidence --no-banner` antes de propor commit
   (fora do escopo deste runbook se a sessão for só docs).

---

## 3. Fora de escopo (explícito)

| Proibido nesta fase | Por quê |
|---------------------|---------|
| AWX / playbook / Automação write | ADR-0036 / W4-C; gate é SC-134, não SC-134-R |
| Qualquer escrita no equipamento via NetOps | Sem PUT/PATCH/POST mutável/DELETE |
| Apply nftables / `DEVICE_INSTALLATION_ALLOWLIST` | D-7-11 / D-B-05 — só listar placeholders |
| Contar esta leitura como 3+1 | D-7-04; SC-134-R **não** conta |
| Desbloquear T1241 só com esta evidência | Falta auth de sessão **escrita** nomeada |

Placeholders de allowlist (ADR-0020): **listar** na sessão se pedido (D-B-05). **Não** aplicar.
Propostas concretas (sanitizadas, **não aplicadas**):
`docs/runbooks/fase-b-allowlist-propostas-rb5009-ro.md`.

---

## 4. Vereditos — o que anotar

Use os vereditos estáveis do Incremento 2. Na evidência, basta **código do veredito** +
**kind** (e `device_id`). Mensagens: regra, nunca valor.

| Veredito (exemplos) | Ação típica na Fase B |
|---------------------|------------------------|
| `success` | Seguir discovery / fechar AC-B02 |
| `host_identity_pending` | Confirm explícito → re-validar |
| `host_identity_untrusted` | Abortar se operador recusar; sem TOFU |
| `auth_failure` | Revisar alias/versão no cofre; usuário REST offline |
| `insufficient_authorization` | Matriz RO no box (D-B-03); **não** rotacionar às cegas |
| `unreachable` / `timeout` | Rede/lab; sem abrir firewall por impulso |
| `target_out_of_range` | Política/allowlist existente — diagnosticar, não apply |

Detalhe operacional de falhas: `docs/runbooks/dispositivo-indisponivel.md`.

---

## 5. Regras de aborto

| # | Condição | Ação |
|---|----------|------|
| A1 | Dúvida de que o alvo seja **produção** ou fora da bancada lab | Parar; não cadastrar / não validar |
| A2 | Fingerprint diverge / operador recusa confirm | Parar; `host_identity_untrusted`; sem TOFU |
| A3 | Credencial não é RO / papel no box permite escrita indevida | Parar até D-B-03 corrigido |
| A4 | Pedido de **apply** allowlist/nftables sem D-7-11 | Parar; só documentar placeholders |
| A5 | Pedido de PUT/PATCH/DELETE/AWX write / T1241 | Parar; redirecionar a W4-C após SC-134-R |
| A6 | Segredo, endereço de bancada ou dump autenticado a ir para git/chat | Parar publicação; reescrever evidência |
| A7 | Auth de sessão ausente ou é só a de **escrita** | Não iniciar I/O; obter auth **leitura** |
| A8 | VM ≠ `lab-a` ou conflito de testes pesados | Trocar/serializar; não improvisar |

---

## 6. Revoke OpenBao + limpeza offline (AC-B08 · D-B-09 **A** · D-B-10 **A**)

**D-B-09 A**: manter a credencial RO até o **fim do piloto**; **não** destruir no
fechamento imediato de SC-134-R. Documentar retenção na evidência.

**D-B-10 A**: quando houver revoke no OpenBao (encerramento), a remoção do usuário REST RO na
RB5009 é **obrigatória** e **offline** (operador no box). A plataforma **não** remove
credencial via API nesta fase.

| Passo | Onde | Altera config do device via NetOps? |
|-------|------|-------------------------------------|
| 1. Destroy / rotação da versão no OpenBao (alias RO) | Plataforma (só no **encerramento**) | **Não** |
| 2. Invalidação de vereditos da versão antiga (Inc 2) | Plataforma | **Não** |
| 3. **Remoção offline** do usuário REST RO no equipamento | Operador no box (Winbox/CLI local) | Fora do caminho NetOps write — **obrigatório (D-B-10 A)** |

- NetOps **não** apaga o usuário REST no equipamento por escrita remota.
- Durante a Fase B / piloto ativo: registrar `retenção D-B-09` na evidência.
- No encerramento: registrar data do destroy OpenBao + confirmação de remoção
  **offline** no box (sim/não + operador) — **sem** valores de credencial.

---

## 7. Evidência — o que registrar / o que nunca registrar

### Registrar

- `device_id` (UUID)
- Alias de credencial (nome lógico) — **não** o valor
- Vereditos de validate (antes/depois do confirm)
- Kinds de discovery presentes / ausentes / `deferred` (D-B-06)
- Confirmação de host identity: evento + kind (hash/resumo só se a UI já redigir)
- Resultado AC-B01…AC-B08 (`pass` / `fail` / `skip`)
- Revoke OpenBao (sim/não/retenção) + limpeza offline no box (sim/não)
- Operador, data UTC, VM hostname (`lab-a`)

### Nunca registrar

- Usuário, senha, Basic Auth, material de cofre
- Endereço IP / FQDN de bancada
- Fingerprint TLS **completo**, certificado raw, PEM, dump REST autenticado
- Conteúdo de `.env`, export OpenBao, claim JWT
- Saída bruta de UI/API com segredo

---

## 8. Critérios de aceite (mapa rápido)

| ID | Resumo |
|----|--------|
| AC-B01 | Device lab cadastrado; org/ambiente corretos |
| AC-B02 | Validate HTTPS REST + credencial RO → sucesso de conectividade |
| AC-B03 | Discovery resource (modelo/versão/serial/uptime; bridge conforme D-B-06) |
| AC-B04 | Confirm fingerprint explícito (não TOFU) |
| AC-B05 | Falhas classificadas em vereditos Inc 2 |
| AC-B06 | Evidência sanitizada em `docs/ops/evidence/` |
| AC-B07 | RBAC validate/confirm; negativa auditada |
| AC-B08 | Retenção RO (D-B-09 A) até fim do piloto; no encerramento: revoke OpenBao + limpeza offline (D-B-10 A); sem remoção via API NetOps |

Leitura aceita = AC-B01…AC-B08 verdes sob auth de sessão **leitura**. Só então T1241
pode ser desbloqueado por auth de sessão **escrita** separada.

---

## 9. Relação com outras fases

| Fatia | Gate | Estado |
|-------|------|--------|
| W4-A | SC-133 | Simulador (feito) |
| **W4-B** | **SC-134-R** | Este runbook |
| W4-C | SC-134 / T1241+ | Bloqueado até SC-134-R + auth escrita |

---

## 10. O que este runbook **não** autoriza

Conexão sem D-B-* / sem auth leitura; apply de firewall; escrita AWX; T1241; cópia de
`.env`/certificados entre VMs; exposição de credencial, endereço de bancada ou fingerprint
completo em artefatos versionados.
