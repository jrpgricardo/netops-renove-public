# Checklist — Fase B leitura RB5009 (operador / PM)

**Incremento**: `0045-piloto-lab-routeros-vlan` · **Data**: 2026-09-17  
**Doc mestre**: `../fase-b-leitura-rb5009.md` · **Gate**: SC-134-R  
**Proibido neste checklist**: anotar IP, senha, usuário REST, hostname de bancada, dumps OpenBao.  
**Auth REST RouterOS**: método plataforma **`https_basic`** (Basic Auth; sem Bearer/`api_token`).

> Decisões **D-B-01…D-B-10** ✅ **aprovadas** (PM Ricardo, 2026-09-17).  
> I/O de leitura só com auth de sessão **leitura** (D-B-01 **A**) em `lab-a`.

---

## A. Decisões PM (bloqueiam implementação de leitura)

- [x] D-B-01 — Auth sessão **leitura** (separada da escrita) — **A** concedida; wave READ só `lab-a` (2026-09-17)
- [x] D-B-02 — Aliases OpenBao — **A** duas (RO nesta fase; write futura); usar só RO (2026-09-17)
- [x] D-B-03 — Matriz de grupo RouterOS para usuário REST RO (`https_basic`) — **A** mínimo `read`+`rest-api` (2026-09-17)
- [x] D-B-04 — VM de validate — **A** `lab-a`; demais VMs NetOps proibidas (2026-09-17)
- [x] D-B-05 — Placeholders allowlist; apply **não** pedido — **A** (2026-09-17)
- [x] D-B-06 — GETs bridge/port/vlan — **B** diferir ao W4-C (2026-09-17 / T1254)
- [x] D-B-07 — Emenda ADR-0037 (SC-134-R) — **A** aprovada; gate antes de T1241 (2026-09-17)
- [x] D-B-08 — UI respeita `device.host_identity.confirm` — **A** (2026-09-17)
- [x] D-B-09 — Credencial RO — **A** manter até o **fim do piloto**; revoke no encerramento (2026-09-17)
- [x] D-B-10 — SOP limpeza usuário REST RO no equipamento — **A** obrigatória após revoke OpenBao; plataforma não remove via API (2026-09-17)

---

## B. Artefatos de planejamento

- [x] `fase-b-leitura-rb5009.md` revisado (D-B aprovadas; letras A salvo D-B-06 **B**)
- [x] Emenda em `docs/adr/0037-bancada-lab-routeros.md` alinhada a D-B-07 **A** (**✅ APROVADA**)
- [x] `spec.md` (US-R0 + SC-134-R), `plan.md`, `test-plan.md`, `quickstart.md`, `tasks.md` atualizados
- [x] T1249 — spec/plan/ADR emenda aprovados para **implementação de leitura**

---

## C. Pré-voo operacional (sem apply de firewall; sem escrita)

- [x] Confirmação de sessão **leitura** registrada — PM Ricardo, 2026-09-17 (D-B-01 **A**; esta wave)
- [x] VM autorizada e VMs proibidas declaradas na sessão (D-B-04 **A** = `lab-a`; demais VMs NetOps fora)
- [ ] Org/ambiente de lab corretos; device será marcado como lab (não produção)
- [ ] Alias de credencial RO (`https_basic`) preparado no cofre (usuário/senha **nunca** colados aqui)
- [x] Placeholders ADR-0020 / allowlist **apenas listados** (D-B-05 **A**); nftables intocado
- [ ] Operador com `device.validate` + `device.host_identity.confirm` (e leitor se aplicável)
- [x] Canal de evidência sanitizada acordado (`docs/ops/evidence/sc134r-leitura-rb5009-*`)

---

## D. Execução de leitura (após T1249 + auth)

- [ ] Cadastro device lab + vínculo credencial RO `https_basic` (T1250) — bloqueado: alias RO no cofre + `0046` (T1256)
- [ ] Validate HTTPS REST (Basic Auth) + discovery `/rest/system/resource` (T1251)
- [ ] Confirm fingerprint TLS (não TOFU)
- [ ] Vereditos de falha amostrados / compreendidos (AC-B05)
- [x] Evidência SC-134-R — template + stub PENDING (T1252); completar após T1251
- [x] Runbook operador Fase B (T1253) — `docs/runbooks/fase-b-leitura-rb5009.md`
- [x] D-B-06 / T1254 resolvido por escrito — **B** diferir bridge/port/vlan ao W4-C
- [x] Retenção RO até fim do piloto (D-B-09 **A**) documentada; no encerramento: revoke + SOP D-B-10 **A**

---

## E. Abortar se…

- [ ] Qualquer dúvida de produção (A1)
- [ ] Fingerprint recusado / divergente sem caminho de confirm (A2)
- [ ] Pedido de apply nftables ou write AWX (A4/A5)
- [ ] Risco de vazar segredo/IP em git (A6)

---

## F. Saída para W4-C (escrita)

- [ ] SC-134-R (AC-B01…AC-B08) verde com evidência
- [ ] Auth de sessão **escrita** ainda **não** confundida com a de leitura
- [ ] T1241 permanece bloqueado até auth escrita nomeada + SC-134-R
- [ ] Credencial RO ainda retida (D-B-09 **A**) até encerramento do piloto

---

**Não marcar SC-134 (3+1) como feito por esta checklist.** SC-134-R ≠ SC-134.
