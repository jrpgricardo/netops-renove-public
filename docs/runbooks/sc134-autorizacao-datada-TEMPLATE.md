# Template — registro datado de sessão SC-134 (escrita lab)

**Uso:** preencher **por sessão** (stub sanitizado). Sem IP, senha, token, PEM ou dump.

**Status:** **Autorizado pela Política de Autonomia de Laboratório** (`CLAUDE.md`), desde que
o alvo seja RB5009 lab e os guardas técnicos estejam verdes. D-C-01/02/03/04/06/07 cobertos
pela política no lab — não exigem formulário PM repetitivo.

Espelho operacional: `sc134-formulario-autorizacao-operacional.md` · Mesa: `checklist-sessao-sc-134.md`.

---

```text
data_utc: YYYY-MM-DDTHH:MM:SSZ
operador_lab: …
politica: Autonomia de Laboratório
alvo: RB5009 lab (declarado)
ref_evidencia_sc134r: stub-sanitizado-…

Decisões (lab — política):
  D-C-01: Autorizado — sessão escrita (≠ SC-134-R)
  D-C-02: Autorizado — dual allowlist .82+.81 /32:443 + callback + trap
  D-C-03: Autorizado — .82 RO path / .81 AWX writer
  D-C-04: Autorizado — WRITE ≠ RO; RO retida (D-B-09)
  D-C-06: Autorizado — playbook HW (T1271); ≠ HTTP:8490
  D-C-07: Autorizado — janela + backup + operador(es) na evidência

Janela UTC: … → …
Backup ref (sanitizada): …
Sessão T1265 id (sanitizado): …

Playbook HW (hashes no git; homologar no catálogo antes do launch):
  ida: lab_routeros_bridge_vlan_hw
  rollback: rollback_routeros_bridge_vlan_hw

Guardas técnicos (marcar com evidência):
  [ ] dual allowlist + trap
  [ ] WRITE origem .81 / RO .82
  [ ] pré/pós-check
  [ ] 3+1 + evidência sanitizada
  [ ] cleanup allowlist + revoga sessão
```
