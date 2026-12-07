# Plano de testes — Piloto lab RouterOS VLAN (0045)

**Status**: Planejamento · **Data**: 2026-09-17 · **Versão**: 1.1  
**Origem**: síntese QA + pacote 0045 · D-7 / ADRs 0037–0038 **✅ aprovados**  
**Fase B leitura**: `fase-b-leitura-rb5009.md` · gate **SC-134-R**  
**Base disco em `v6`**: escrita AWX só `cisco_ios_xe`/`vlan` + `fortios`/`firewall_policy`; RouterOS = leitura.  
**Estado waves**: W0–W3 + W4-A (T1240) feitos; W4-B planejamento; W4-C escrita bloqueada.

---

## Premissas

| Caminho | Estado | Pré-condição |
|---------|--------|--------------|
| **A — Simulador VLAN write** | Opcional (D-7-03 **B**); SC-133 / T1240 ✅ | `lab_class` sim + playbooks + limites |
| **B0 — Leitura RB5009** | Gate **SC-134-R**; planejamento W4-B | Auth sessão **leitura** (D-B-01); Inc 2 validate; RO OpenBao; **sem** apply nftables |
| **B — Escrita hardware RB5009** | Evidência principal SC-134; bloqueado até SC-134-R + auth **escrita** | ADR-0037 + P0 + confirmação sessão escrita; meta **3+1** |

---

## Matriz

| ID | Camada | Caminho | Cenário | Gate | Verde sem VM? |
|----|--------|---------|---------|------|---------------|
| U-01 | Unidade | A/B | Par `(routeros,vlan)` no piloto; juniper → `policy_conflict` | `test:unit` | Sim |
| U-02 | Unidade | A/B | Sem `lab_class=lab_routeros_vlan` → `alvo_nao_laboratorio` | `test:unit` | Sim |
| U-03 | Unidade | A/B | Drift hash → `awx_drift`; rollback via `rollback_playbook_id` (T1225) | `test:unit` | Sim |
| U-04 | Unidade | A/B | Pré-check: vlan_id ∉ 3000–3010; bridge ausente; conflito | `test:unit` | Sim |
| U-05 | Unidade | A/B | Audit launch/rollback sem segredo | `test:unit` | Sim |
| U-B01 | Unidade | B0 | Parser `/rest/system/resource` → discovery | unit / worker | Sim |
| U-B02 | Unidade | B0 | Classificação auth / TLS / unreachable | unit worker | Sim |
| C-01 | Contrato | A/B/B0 | Delta códigos + matriz sem `?` | `test:contract` | Sim* |
| C-B01 | Contrato | B0 | `device.validate` / `host_identity.confirm` | `test:contract` | Sim* |
| I-01 | Isolamento | A/B | Org A ≠ B em binding/limites/execução | integração **VM** | **Não** |
| I-B01 | Isolamento | B0 | Org A não valida device B | integração **VM** | **Não** |
| V-01 | Integração | A/B | Migração + seed limites + AWX lab | VM / coverage | **Não** |
| V-02 | Dispositivo | baseline | RouterOS read-only (já existe) | `validar-dispositivo-2.sh` | **Não** |
| V-B01 | Validação | B0 | Cadastro + RO + validate HTTPS + confirm | VM (D-B-04) + auth leitura | **Não** |
| V-B02 | Validação | B0 | Discovery resource + evidência sanitizada | idem | **Não** |
| E-01 | E2E | A | Ida + pós-check + evidência (opcional) | SC-133 | **Não** |
| E-02 | E2E | A | Rollback catalogado (opcional) | SC-133 | **Não** |
| E-B01 | E2E | B0 | Jornada validate + confirm na RB5009 lab | SC-134-R | **Não** + auth leitura |
| E-B02 | E2E | B0 | Evidência sanitizada sem IP/senha REST | SC-134-R / AC-B06 | Revisão + gitleaks |
| E-B03 | E2E | B0 | Revoke OpenBao; device config intacta | SC-134-R / AC-B08 | **Não** |
| E-03 | E2E | B | Ida/rollback RB5009 (**escrita** — 3 idas + 1 rollback) | **SC-134** (não SC-134-R) | **Não** + PM HW escrita |
| G-01 | Gates locais | A/B/B0 | typecheck lint unit contract gitleaks | CLAUDE.md | Sim |
| G-02 | Fechamento | A/B | `coverage:gate` + E2E/axe + VM | CLAUDE.md | **Não** |
| S-01 | Segurança | A/B/B0 | gitleaks + redaction | Constitution I | Parcial local |

\* Contrato no Mac; RLS real exige VM.

---

## SC (0045)

| ID | Papel |
|----|--------|
| SC-130 | Planejamento revisável + D-7 + ADRs aprovados |
| SC-131 | Unidade limites/matching/pré-check |
| SC-132 | Isolamento org A/B |
| SC-133 | E2E simulador — **opcional** (D-7-03 B); T1240 ✅ |
| SC-134-R | E2E **leitura** RB5009 (AC-B01…AC-B08) — bloqueia T1241; **não** conta 3+1 |
| SC-134 | E2E **escrita** RB5009 lab — meta **3 idas + 1 rollback** |
| SC-135 | Zero segredo/IP no git |

SC-134 permanece o gate de convergência do piloto de **escrita**; SC-134-R é pré-requisito
explícito. SC-133 não bloqueia. **E-03 cobre só SC-134 (escrita)** — não confundir com E-B0x.

Detalhe AC-B01…AC-B08 e abortos: `fase-b-leitura-rb5009.md`.

---

## Evidência sanitizada

- `docs/ops/evidence/` (padrão ADR-0036)
- Leitura (SC-134-R): veredito, discovery redigida, confirm fingerprint (hash), IDs — **sem** IP/senha REST
- Escrita (SC-134): job_id, status, hash, códigos, contagens D-7-04 (3+1)
- Proibido: senha, `.env`, IP de bancada no git, dumps OpenBao

---

## Não declarar verde sem VM / HW

SC-133/134-R/134, RLS, Compose AWX, nftables, `coverage:gate` completo, qualquer I/O na
RB5009 sem auth de sessão adequada, qualquer escrita na RB5009.

**Pode** verde só local: U-*/G-01/gitleaks/contrato sintético.

---

## Blockers (para W4-B / W4-C)

1. ~~D-B-01…10 pendentes (T1248)~~ — ✅ aprovadas 2026-09-17 (letras A salvo D-B-06 **B**).  
2. ~~Emenda ADR-0037 SC-134-R (D-B-07)~~ — ✅ **A** aprovada; gate antes de T1241.  
3. T1250/T1251 live: alias RO `https_basic` no OpenBao + usuário REST RO criado **offline** no box
   (valores nunca em chat/git); stack devices (web/worker/OpenBao) em `lab-a`; migração `0046`
   na instalação lab (T1256).  
4. B-029 / escrita: HW só com confirmação de sessão **escrita** após SC-134-R.  
5. nftables (D-7-11) sem auth nomeada — listar placeholders (D-B-05 **A**), não apply.  
6. Gap worker GET bridge/port/vlan — D-B-06 **B** / T1254 (diferido W4-C).

---

## Cruzamento decisões PM (QA ↔ D-7 / D-B)

| QA | Decisão |
|----|---------|
| P1 autorizar bancada lab | D-7-01 **B** / ADR-0037 |
| P2 simulador | D-7-03 **B** opcional |
| P3 SC dedicado | SC-133 opcional / SC-134-R leitura / SC-134 escrita |
| P4 meta numérica | D-7-04 = 3+1 (**só escrita**; SC-134-R não conta) |
| P5 janela B-029 | D-7-01 + quickstart P2a/P2 |
| P6 VM / HW | CLAUDE.md + D-B-04 |
| P7 modelo VLAN | D-7-05 **B** bridge-vlan |
| P8 faixa VLAN | D-7-10 = 3000–3010 |
| P9 leitura antes de escrita | D-B-01…10 / SC-134-R |
