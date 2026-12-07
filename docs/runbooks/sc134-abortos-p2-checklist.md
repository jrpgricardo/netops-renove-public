# Checklist de abortos P2 — sessão SC-134 (escrita)

**Status**: arquitetura dual-VM + Autonomia de Laboratório (ADR-0038 / `CLAUDE.md`);  
I/O SC-134 lab **só** com pré-voo verde + sessão T1265.  
**T1261**: meta 3+1 durante sessão lab.  
**Fonte canônica**: `specs/0045-piloto-lab-routeros-vlan/quickstart.md` · D-C-08 **A**  
**Operacional**: `docs/runbooks/checklist-sessao-sc-134.md` §6  
**ADR-0039**: `sod_policy=lab_rbac` **não** isenta abortos P2 (janela, backup, allowlist, pré-check, identidade).

Usar na mesa **durante** a sessão lab. Qualquer **sim** → parar launches;
**trap dual-VM** (`.82` egress + `.81` egress + callback `:3443`) se houver apply;
registrar aborto sanitizado. **Não** marcar “sim/não” sem observação da sessão.

| # | Condição | Disparou? | Ação imediata |
|---|----------|-----------|---------------|
| P2-1 | Dúvida de que o alvo é **produção** | [ ] não [ ] sim | Parar; não launch |
| P2-2 | Fingerprint / identidade host divergente ou recusada | [ ] não [ ] sim | Parar; sem TOFU |
| P2-3 | Pré-check vermelho; `vlan_id` ∉ 3000–3010; conflito VLAN/porta | [ ] não [ ] sim | Parar |
| P2-4 | AWX drift / motor indisponível / hash ≠ catálogo | [ ] não [ ] sim | Parar |
| P2-5 | Operação fora do modelo bridge/VLAN lab homologado | [ ] não [ ] sim | Parar |
| P2-5a | Baseline `bridge-lab` + `ether2` ausente (T1285) — sessão escrita recusada | [ ] não [ ] sim | Parar; provisionar offline (sem auto-create) |
| P2-6 | Pedido de nftables/allowlist **sem** D-C-02 **A** / D-7-11 nomeado | [ ] não [ ] sim | Parar |
| P2-7 | Escrita sem SC-134-R verde **ou** sem sessão escrita ativa (D-C-01 lab) | [ ] não [ ] sim | Parar |
| P2-8 | Risco de versionar segredo, IP de bancada, dump REST, Basic Auth | [ ] não [ ] sim | Parar publicação |
| P2-9 | Janela UTC expirada **ou** backup/operador(es) incompletos (D-C-07) **ou** execute sem `automation.plan.execute` | [ ] não [ ] sim | Parar |
| P2-10 | Backup offline **não** evidenciado | [ ] não [ ] sim | Parar (fail-closed) |

## Pós-aborto

- [ ] Nenhum launch adicional de escrita HW.  
- [ ] Trap **dual-VM + callback** executado **se** houve apply (sucesso/falha/interrupt).  
- [ ] Evidência com `resultado=aborted` + regra P2-#.  
- [ ] Item em `docs/backlog.md` se residual.  
- [ ] RO **não** revogada como “limpeza” (D-B-09) — só via B-037.  
- [ ] T1261 permanece aberta se a meta 3+1 **não** foi concluída (aborto ≠ pass).
