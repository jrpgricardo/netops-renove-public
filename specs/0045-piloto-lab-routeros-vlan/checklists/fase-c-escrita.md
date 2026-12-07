# Checklist — Fase C escrita RB5009 / SC-134 (operador / lab)

**Incremento**: `0045-piloto-lab-routeros-vlan` · **Atualizado**: 2026-09-19 (SC-134 3+1 + hardening)  
**Doc mestre**: `../quickstart.md` · **Operacional**: `docs/runbooks/checklist-sessao-sc-134.md`  
**Gate**: **SC-134** — **≠ SC-134-R**  
**Proibido**: IP de bancada, senha, token, dump.

> **Autorizado pela Política de Autonomia de Laboratório** (`CLAUDE.md`), desde que o alvo
> seja RB5009 lab e os guardas técnicos estejam verdes.  
> D-C-01/02/03/04/06/07 **autorizados no lab** pela política (sem formulário PM repetitivo).

---

## A. Pré-requisitos duros

- [x] SC-134-R verde  
- [x] RO retida (D-B-09); origem RouterOS planejada **só `.82`** — B-037: RO cadastro retida; WRITE revogada 2026-09-20  
- [x] D-C-01 Autorizado (lab) — sessão escrita ≠ SC-134-R  
- [x] D-C-03 Autorizado (lab) — `.82` worker / `.81` AWX  
- [x] D-C-06 Autorizado (lab) — T1271 YAML no git; homologar catálogo  
- [x] D-C-07 Autorizado (lab) — janela + backup + operador na evidência  
- [x] D-C-02 Autorizado (lab) — dual `/32:443` + callback + trap  
- [x] T1265 código + migração 0048  
- [x] sod_policy T1266–T1270  

---

## B. Prep técnica

- [x] Worker GET transitório (`.82`) — D-C-05 A  
- [x] T1257 live precheck — só com sessão — fechado via T1280  
- [x] T1258 WRITE (origem só `.81`) — evidência SC-134 20260919; B-037: alias WRITE revogada 2026-09-20  
- [x] T1271 playbook/rollback HW YAML + hashes  
- [x] T1272 scripts dual-VM (apply temporário + trap na sessão)  
- [x] UX banner SC-134  

---

## C. Pré-voo (antes do launch)

- [x] Registro de sessão / checklist de guardas preenchido (sem assinatura PM repetitiva) — pré-voo T1279 2026-09-18
- [x] Backup offline evidenciado — T1277 `rb5009-lab-20260919T000417Z` (`docs/ops/evidence/sc134-backup-offline-20260919.md`)
- [x] WRITE origem só `.81` · RO origem só `.82` — alias `rb5009-lab-write` no OpenBao; RO retida (origem box: offline)
- [x] Allowlist: dual + callback Rede-C + trap — apply+remove evidenciado no pré-voo
- [x] Hashes HW ≠ hashes simulador; HTTPS `:443` + `extra_vars.target` runtime
- [x] Ack: target/IP nunca no git / inventário estático / evidência / UI
- [x] Sessão T1265 API **após** este pré-voo e **antes** do 1º launch — criada 2026-09-19 (evidência SC-134 escrita)

---

## D. Execução

- [x] 3 idas + 1 rollback — **pass** 2026-09-19 (`docs/ops/evidence/sc134-escrita-lab-20260919.md`)
- [x] Evidência sanitizada  
- [x] Cleanup allowlist + revoga sessão  

## E. Fora de autonomia

Produção / cliente / Internet / prune / `down -v` / revelação de segredo / merge-push: pedir decisão.
