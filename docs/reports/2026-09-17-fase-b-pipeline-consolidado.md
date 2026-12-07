# Relatório consolidado — pipeline Fase B prep (`lab-a`) · 2026-09-17

**VM autorizada**: `lab-a` · **Proibidas**: demais VMs NetOps · **Sem**: RB5009 I/O, T1250/T1251 live, nftables, commit/push  
**Subagentes**: segurança, roteiros RO, UX, plano W4-C, backlog (exploração)

---

## 1. Auditoria da stack

| Check | Resultado |
|-------|-----------|
| Compose web/worker/postgres/redis/openbao | Up / healthy |
| `/api/health` | HTTP 200 (`status: vivo`) |
| `/login` | HTTP 200 |
| OpenBao | Initialized, Sealed=false |
| Portas host | Só `:3000` publicada (`0.0.0.0` — ver B-033); 5432/8200/6379/3443/8443 **não** no host |
| `.env` | presente, mode 600, gitignored |
| PKI keys | mode 600; `worker.key` uid 10001; gitignored |
| `claim-keys` | só `.pub` |
| Volumes | `compose_pgdata`, `compose_redisdata` (locais) |
| Redes | `compose_netops-data`, `compose_netops-edge` |

## 2. Risco do arquivo bootstrap

| Item | Valor |
|------|--------|
| Path | `/home/ubuntu/.lab-a-bootstrap-secret` |
| Stat | existe · mode **600** · owner ubuntu · fora do repositório |
| Conteúdo | **não lido / não exibido** (bloqueio explícito PM) |
| Classificação | **B-033** — hardening lab; não bloqueia cadastro RO se VM restrita |
| Recomendação | Após cofre operacional: rotacionar senha admin; apagar arquivo **com auth PM**; nunca commitar |

WARN adicional: OpenBao `-dev` pode imprimir Root Token em `docker logs` — não despejar logs em tickets.

## 3. Gates executados

| Gate | Resultado | Nota |
|------|-----------|------|
| `typecheck` | PASS | |
| `lint` | PASS | |
| `test:unit` | PASS (635) | 1ª corrida falhou 2 casos `device-redis-dns` por `REDIS_URL=redis://…` no shell do host; reexecução com env limpo PASS |
| `test:contract` | PASS (309) | |
| `trace:check` | PASS | |
| fatia RouterOS + host-identity UI | PASS (24) | matching/precheck/hashes/D-B-08 |
| `gitleaks` | PASS | Falha inicial: artefato `pki/awx-lab.key` fora do allowlist de caminho; **corrigido** em `.gitleaks.toml` (mesmo padrão app/worker) |

Sem integração/coverage completo (VM pesada / fora do pedido). Sem worker `gates.sh` (código worker intocado).

## 4. Preparação da leitura RO

Criados:

- `docs/runbooks/fase-b-cadastro-alias-ro.md`
- `docs/runbooks/fase-b-validacao-leitura-t1250-t1251.md`
- Links no runbook mestre + PENDING atualizado

**Próximo passo humano**: cadastrar alias RO e destino tenant pelo painel
(`docs/runbooks/fase-b-cadastro-alias-ro.md` — `/credenciais` e `/destinos`) → avisar sessão
(sem token) → autorizar D-7-11 + T1250/T1251.

## 5. Melhorias / documentação

| Artefato | Uso |
|----------|-----|
| `docs/reports/2026-09-17-ux-jornada-leitura-routeros.md` | Proposta estados UX (sem mudança de UI) |
| `.gitleaks.toml` | Inclusão `awx-lab.(crt\|key)` como artefato PKI |
| `docs/backlog.md` | B-032 atualizado; **B-033** novo; tabela Lab RouterOS |

**Dependência UI reportada (sem código)**: painel mostra `managementAddress` + fingerprint pendente completo (`dispositivos-painel.tsx` ~1069–1093); confirm gated por `podeConfirmarIdentidade` (D-B-08 OK). Mudar redação do FP exige OK PM.

## 6. Plano W4-C

`docs/reports/2026-09-17-w4c-plano-pos-sc134r.md` — pré-check, allowlist (D-7-11), 4 olhos, AWX, pós-check, rollback, 3+1; GETs bridge na W4-C (D-B-06 **B**).

## 7. Backlog priorizado (proposta)

| Classe | Itens |
|--------|-------|
| Bloqueador produção | B-017 / T781 / T639 / B-013 (inalterados) |
| Pré-requisito leitura RB5009 | **B-032** (alias RO manual) |
| Hardening lab `.82` | **B-033** |
| Próximo marco RouterOS | W4-C / SC-134 / D-7-11 / discovery bridge |
| Pós-MVP | B-001, W6-Inc41, B-020–022, LLM, … |

## 8. Decisões que exigem aprovação PM

1. Autorizar T1250/T1251 após cadastrar alias RO (confirmação de sessão).
2. Hardening B-033: bind `127.0.0.1:3000`? rotacionar/apagar bootstrap-secret?
3. UX: implementar jornada de badges? redigir FP na UI?
4. Quando SC-134-R fechar: auth **escrita** + D-7-11 + VM do ensaio W4-C.
5. Commit deste pacote docs + `.gitleaks.toml` (mensagem sugerida abaixo).

**Sugestão de commit** (quando pedir):  
`docs(inc7): preparar roteiros SC-134-R e hardening lab dev-a`

**Não feito**: commit, merge, push, RB5009, firewall, T1250/T1251.
