# Roadmap — RouterOS lab pós prep W4-C (0045)

**Data**: 2026-09-18 · **Nota**: ordem de próximos passos sob **Autonomia de Laboratório**
(`CLAUDE.md`). Produção / prune / revelação de segredo / merge-push continuam fora.  
**Arch dual-VM**: `.82` web/OpenBao/secret-bridge/worker RO · `.81` AWX único writer ·
allowlist dual `/32:443` · playbook HW próprio.

---

## Ordem recomendada

| # | Marco | Responsável / gate | Nota |
|---|--------|-------------------|------|
| 1 | **SC-134-R** fechado (leitura) | Evidência sanitizada verde; RO retida (D-B-09) | — |
| 2 | **B-036** | UX delete em `/destinos` | Opcional |
| 3 | **Guardas SC-134** | Checklist dual-VM + Autonomia de Laboratório (D-C autorizados no lab) | Sem formulário PM repetitivo |
| 4 | Prep WRITE + playbook HW | T1258 WRITE (origem `.81`); **T1271** homologar catálogo | Lab |
| 4b | Gate server-side HW (**T1265**) | Código feito — criar sessão API após pré-voo | Dual-allowlist + HW + WRITE + backup + janela |
| 5 | **SC-134** — escrita **3+1** | Checklist; launches só `.81`; abortos P2; trap | Executável no lab |
| 6 | **Encerramento piloto** | Plano encerramento; trap dual + revoke RO/WRITE + SOP D-B-10 | Após 3+1 ou abortar |
| 7 | **CML / FortiGate** F1 | Specs formais **0046** (SC-CML-R) ∥ **0047** (SC-FTG-R); código paralelo; I/O autenticado **serializado**; RO até alias; **F2 fora** | B-037 plataforma feito; **B-037-E3** **PENDING_OFFLINE** |

---

## Estado atual (2026-09-20)

- **Política**: Autonomia de Laboratório adotada em `CLAUDE.md` / `netops.mdc` / ADRs.
- **0045 / B-037** plataforma: encerrado (2026-09-20); **B-037-E3** **PENDING_OFFLINE** (2026-09-21; `pass` indevido retratado).
- **F1 B-038**: specs formais `0046` / `0047` (W0); gates SC-CML-R / SC-FTG-R; evidências
  `PENDING_AUTH` (sessão RO **bloqueada até alias**).
- **Paralelismo F1**: implementação de **código** CML ∥ Forti; **I/O autenticado serializado**;
  **F2 write fora**.
- **Distinção**: controller CML ≠ nó IOS-XE ≠ FortiGate appliance.

---

## Sequência canônica

```text
RouterOS SC-134 lab (feito) → B-037 plataforma (feito) → B-037-E3 offline (PENDING_OFFLINE 2026-09-21)
  → F1 specs 0046 ∥ 0047 (W0 formal) → código paralelo → I/O RO serializado (até alias)
  → F2 limitado (fora; cisco_ios_xe/vlan · fortios/firewall_policy; sod_policy=strict)
```

### Classificação de dependências

| Classe | Itens |
|--------|--------|
| **Guardas técnicos** | Alias RO; host identity; allowlist PROPOSED; secret-bridge; evidência sanitizada |
| **Próximo operacional F1** | D-CML-02/D-F-02 + alias → SC-CML-R / SC-FTG-R (sessões serializadas) |
| **Fora de autonomia** | Produção; Internet; prune/`down -v`; revelação de segredo; merge/push |
| **Pós-MVP / F2** | Escrita HW CML/Forti; produção além do lab |
