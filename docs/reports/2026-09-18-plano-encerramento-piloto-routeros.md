# Plano de encerramento — piloto lab RouterOS VLAN (0045)

**Data**: 2026-09-18 · **Tipo**: planejamento / runbook operacional (somente documentação)  
**Incremento**: `specs/0045-piloto-lab-routeros-vlan`  
**Status**: executar **após** SC-134 (escrita 3+1) ou decisão explícita de abortar/pausar o
piloto com cleanup. Encerramento (revoke RO/WRITE, trap final) é passo de produto deliberado —
não confundir com Autonomia de Laboratório para desenvolvimento/validação.

> **Escopo deste documento**: registrar a sequência de fechamento, evidências e decisões de produto.  
> **Fora de escopo agora**: revoke de aliases, apply/remove de firewall, I/O no equipamento, commits de evidência com endereços sensíveis.

---

## 0. Pré-condições e paradas

| Condição | Nota |
|----------|------|
| SC-134 (escrita) / **T1261** | **Bloqueada** — D-C-01 **B** + D-C-07 **B**; meta 3+1 **não** iniciada. Encerrar sem escrita exige auth PM de aborto/pausa explícita |
| Sessão WRITE | **D-C-01 B**, **D-C-02 B**, **D-C-07 B** (2026-09-18) — este plano **não** substitui auth escrita nem nomeação de papéis/janela |
| ADR-0039 (`sod_policy`) | Código T1266–T1270 feito; `lab_rbac` **só** RouterOS VLAN — **não** autoriza encerramento nem I/O enquanto D-C-* = **B** |
| Gate server-side (**T1265**) | Decisão **A** (futuro `409` em HW); **não implementar** até D-C-01 **A** + modelo de sessão — permanece diferido neste plano |
| Retenção RO | **D-B-09 A** — RO permanece até encerramento; não revogar como “limpeza” pós SC-134-R |
| Produção / promoção | B-017, T781, T639 inalterados — encerramento de **piloto lab** ≠ promoção da plataforma |

**VMs (referência topologia oficial):**

```text
VMs autorizadas (encerramento piloto RouterOS, quando PM autorizar execução):
  lab-a (10.0.2.82) — revoke OpenBao, UI destinos/credenciais, evidências
VMs proibidas (salvo escopo novo explícito):
  netops-integration (.80), netops-e2e-lab (.81), lab-b (.83),
  netops-services (.84), netops-cml-free (.85), netops-fortigate-lab (.86)
```

Limpeza **offline** no equipamento lab: operador local no box — **sem** IP de bancada neste plano versionado.

---

## 1. Objetivos do encerramento

1. Remover superfície de credencial (aliases OpenBao RO e WRITE) de forma auditável.
2. Garantir remoção **offline** dos usuários REST criados para o piloto (RO e WRITE), espelhando **D-B-10 A** — a plataforma **não** apaga usuário REST no RouterOS via API/write AWX nesta fase.
3. Remover allowlists / regras **temporárias** aplicadas durante SC-134 (trap) — nada permanente sem D-7-11.
4. Arquivar evidências **sanitizadas** (SC-134-R, SC-134, encerramento).
5. Registrar decisão PM: **promover** aprendizados do piloto (spec/runbooks/catálogo) vs **arquivar** trilha lab sem reuso imediato.

---

## 2. Sequência proposta (ordem)

### Fase E0 — Gate PM

- [ ] PM registra **autorização de encerramento** (texto datado, distinto de D-B-01 leitura e de D-C-01 escrita).
- [ ] Confirmar que não há sessão WRITE ou allowlist apply **em andamento**; se houver aborto, executar **trap** (§4) antes de revoke.

### Fase E1 — Trap allowlist / nftables (temporárias)

Aplicável se, durante SC-134, PM elevou **D-C-02** a apply nomeado (checklist `docs/runbooks/checklist-sessao-sc-134.md`).

| Passo | Ação | Evidência |
|-------|------|-----------|
| E1.1 | Verificar política host / allowlist device ainda ativa | sim/não + hostname VM |
| E1.2 | **Remover** entradas temporárias (mirror do apply documentado na evidência SC-134) | horário UTC, operador |
| E1.3 | Reexecutar smoke: worker **não** alcança destino lab se política exigir negação pós-piloto | pass/fail sanitizado |

**Regra trap**: remove **sempre** em sucesso, falha ou aborto de sessão escrita — nunca deixar allowlist “só mais um teste”.

Referência placeholders (sem valores): `docs/runbooks/fase-b-allowlist-propostas-rb5009-ro.md`.

### Fase E2 — Revoke aliases OpenBao (RO e WRITE)

**Somente após** PM autorizar encerramento (**não** executar durante prep W4-C).

| Alias | Decisão origem | Ação encerramento |
|-------|----------------|-------------------|
| RO (`https_basic`) | D-B-02 **A**, retenção D-B-09 **A** | Destroy / revogar versões no OpenBao; invalidar vereditos (Inc 2) |
| WRITE (`https_basic`, separado) | D-C-04 **A** | Idem, após último launch SC-134 ou se piloto abortado antes de escrita |

- Registrar **nome lógico** do alias e `device_id` — **nunca** usuário/senha.
- NetOps **não** altera config do box via write remota neste passo.

Runbooks relacionados: `docs/runbooks/fase-b-cadastro-alias-ro.md`, `docs/runbooks/routeros-credencial-write-manual.md` (Parte inversa: documentar revoke, não recriar).

### Fase E3 — SOP remoção offline usuários REST (mirror D-B-10)

**Decisão D-B-10 A**: após revoke no cofre, operador **obrigatoriamente** remove no equipamento **offline** (Winbox/CLI local). Escopo estendido ao piloto completo:

| Usuário REST | Criado em | Remoção |
|--------------|-----------|---------|
| RO (somente leitura) | Fase B / T1250 offline | Remover grupo/usuário REST RO no box **após** destroy alias RO |
| WRITE (escrita limitada) | W4-C offline (Parte A runbook WRITE) | Remover **após** destroy alias WRITE |

**Proibido nesta fase**

- `DELETE` ou write AWX/playbook NetOps para “limpar” usuário no device.
- Colar credencial em ticket, chat ou evidência git.

**Procedimento operador (outline — executar só na sessão autorizada)**

1. Confirmar destroy OpenBao RO (+ WRITE se existiu) registrado na evidência E4.
2. Acesso **local** ao lab RouterOS (console/Winbox na bancada — sem documentar IP aqui).
3. Listar usuários REST do piloto (nomes acordados offline, ex. prefixo `netops-*-lab`).
4. Remover usuário RO; remover usuário WRITE se criado.
5. Verificar offline: REST com credencial revogada **falha**; config bridge/VLAN piloto conforme decisão PM (reverter manualmente se escrita deixou resíduo — fora do caminho NetOps se PM mandar só credencial).
6. Registrar na evidência: `remocao_offline_ro=sim|nao`, `remocao_offline_write=sim|nao|N/A`, operador, data UTC.

Espelho normativo: `docs/runbooks/fase-b-leitura-rb5009.md` §6 · `specs/0045-piloto-lab-routeros-vlan/quickstart.md` (limpeza offline).

### Fase E4 — Evidências sanitizadas a arquivar

| Artefato | Local sugerido | Conteúdo permitido |
|----------|----------------|-------------------|
| SC-134-R (leitura) | `docs/ops/evidence/` (já existente) | IDs, vereditos, AC-B*, retenção D-B-09 |
| SC-134 (escrita 3+1) | `docs/ops/evidence/sc134-escrita-lab-TEMPLATE.md` preenchido | plano/exec IDs, status, allowlist apply/remove, auth sessão escrita (quem/quando) |
| Pacote **encerramento** | `docs/ops/evidence/piloto-routeros-encerramento-YYYYMMDD.md` (criar na execução) | revoke RO/WRITE (sim + data), trap allowlist, offline RO/WRITE, decisão promoção vs arquivo |
| Gates | relatório VM | comandos + pass/fail **sem** segredo |

Checklist pré-arquivo: `gitleaks` no path; sem IP de bancada; sem dump REST autenticado; sem `.env`.

### Fase E5 — Decisão PM: promoção vs arquivar piloto

| Opção | Quando faz sentido | Entregáveis mínimos |
|-------|--------------------|---------------------|
| **Promover** aprendizados | SC-134 verde; runbooks validados; PM quer Inc seguinte (CML/Forti ou AWX-HW) | Atualizar spec/backlog; manter catálogo/playbooks homologados; ADR emenda se modelo mudar |
| **Arquivar** trilha | Piloto abortado, hardware indisponível, ou escopo congelado | Este pacote de evidência + backlog B-037 fechado; **não** apagar histórico git; credencial já revogada |

Registrar decisão no mesmo arquivo de evidência E4 e uma linha em `docs/backlog.md` (B-031 / B-037).

---

## 3. Itens de plataforma (sem executar agora)

| Item | Nota |
|------|------|
| **B-036** | UI `/destinos` sem delete — outro agente; operador pode usar API `DELETE` com cuidado até UX existir |
| Device lab na org | PM decide desativar vs manter cadastro “inativo” (sem credencial) |
| Playbooks bridge-vlan | Permanecem no catálogo lab; não implica hardware ativo |

---

## 4. Riscos

| Risco | Mitigação |
|-------|-----------|
| Revoke antes do trap allowlist | Ordem E1 → E2; checklist SC-134 § cleanup |
| Usuário REST órfão no box | D-B-10 — SOP offline obrigatório |
| Confundir encerramento piloto com W5 produção | B-017/T781 separados |
| Segredo em evidência de encerramento | Template + revisão PM |

---

## 5. Referências

- `docs/reports/2026-09-17-w4c-plano-pos-sc134r.md`
- `docs/reports/2026-09-18-roadmap-routeros-pos-w4c.md`
- `docs/reports/2026-09-18-planejamento-b037-b038-sc134-bloqueada.md`
- `docs/ops/evidence/piloto-routeros-encerramento-TEMPLATE.md`
- `docs/runbooks/checklist-sessao-sc-134.md`
- `docs/runbooks/sc134-autorizacao-datada-TEMPLATE.md` (auth **escrita** — não reutilizar no encerramento)
- `docs/adr/0039-aprovacao-lab-routeros-rbac.md` (`sod_policy=lab_rbac` só RouterOS VLAN)
- `specs/0045-piloto-lab-routeros-vlan/tasks.md` — **T1261** (3+1 bloqueada), **T1265** (409 diferido)
- `specs/0045-piloto-lab-routeros-vlan/fase-b-leitura-rb5009.md` (AC-B08, D-B-09, D-B-10)
- `docs/runbooks/topologia-vms-netops.md`
