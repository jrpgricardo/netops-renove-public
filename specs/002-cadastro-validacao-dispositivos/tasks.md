# Tasks: Cadastro e Validação de Dispositivos (Incremento 2)

**Spec**: [spec.md](./spec.md) · **Plano**: [plan.md](./plan.md) · **Gerado em**: 2026-08-31

## Convenção de numeração

Incremento 2 começa em **T401**. Faixas anteriores: 1A.1 T001–T071, 1A.2 T101–T218, 1B T301–T342.

## Marco único

Oito blocos + convergência. Testes antes da implementação. **Fase A** (Cisco/FortiOS) converge antes de
**Fase B** (Junos/RouterOS) — catálogo e contratos já cobrem os quatro.

---

## Bloco 1 — Decisões, contratos e modelo

- [x] T401 **ADR-0019** em `docs/adr/0019-resolucao-de-segredo-para-validacao-de-dispositivo.md` — (SR-015, FR-010)
- [x] T402 **Emenda à Constitution** — segunda exceção nomeada (validação de dispositivo), Princípio I — (Constitution)
- [x] T403 **ADR-0020** allowlist três camadas — (FR-024–FR-028, FR-018)
- [x] T404 **ADR-0021** estados de validação — (FR-013, SC-006)
- [x] T405 **Atualizar ADR-0006** — ativação Redis Incremento 2 — (FR-031, FR-032, SR-007)
- [x] T406 [P] `data-model.md` — entidades e invariantes — (FR-001–FR-004, Key Entities)
- [x] T407 [P] Matriz em `contracts/rbac-matrix-2.md` + cópia em `packages/contracts/rbac-matrix.md` — (FR-009)
- [x] T408 [P] Registrar ações em `packages/contracts/index.ts` — (FR-009)
- [x] T409 [P] `contracts/product-api-v1-2.yaml` — rotas públicas — (FR-001–FR-023, FR-024–FR-028)
- [x] T410 [P] `contracts/probe-v3.yaml` — fronteira worker — (FR-029–FR-032)
- [x] T411 [P] Campos de auditoria em `apps/web/lib/audit/redact.ts` — (FR-015, SR-002)
- [x] T412 [P] `research.md` — D1–D13 fechados — (Assumptions, SC-002, SC-004)

---

## Bloco 2 — Infraestrutura Redis e catálogo

- [x] T413 Redis no Compose com persistência + health check — (ADR-0006, FR-032)
- [x] T414 Cliente Redis compartilhado app/worker + testes indisponibilidade — (FR-032, SR-007)
- [x] T415 Migração seed catálogo global `0024_catalogo_fabricantes.sql` — quatro vendors, fase A/B — (FR-002)
- [x] T416 Migração `0025_destinos_autorizados.sql` — (FR-024–FR-027)
- [x] T417 Migração `0026_dispositivos.sql` — device (validation_attempt/discovery_* adiados ao Bloco 5–6) — (data-model.md)

---

## Bloco 3 — Testes primeiro (allowlist + cadastro)

- [x] T418 [P] Avaliador allowlist unitário — CIDR, DNS multi-A, empate, indeterminate — (FR-025–FR-026)
- [x] T419 [P] Integração isolamento `device-isolation.spec.ts` — mutação RLS — (SR-001)
- [x] T420 [P] CRUD device — duplicata, allowlist, credencial outro ambiente — (FR-003–FR-005, US1)
- [x] T421 [P] Estados UX `not_validated` vs `validation_required` — (FR-009, CHK022)
- [x] T422 [P] Credencial compartilhada + `rotation-impact` — (FR-009, CHK007)
- [x] T423 [P] Contrato ausências sync/import/backup — (Limites de Escopo)
- [x] T424 [P] CRUD `authorized-destinations` + evaluate — (FR-024–FR-028)

---

## Bloco 4 — Fronteira claim, jti e secret bridge

- [x] T425 Claim enriquecida — device_id, jti, credential_version, device.validate — (FR-029–FR-030)
- [x] T426 Store jti Redis + replay idempotente + teste duas réplicas — (FR-031, SR-007)
- [x] T427 Lock Redis por device_id — validação simultânea — (Edge case spec)
- [x] T428 `lib/devices/secret-bridge.ts` — sete guardas ADR-0019 — (SR-015)
- [x] T429 Integração `device-secret-bridge.spec.ts` — varredura segundo chamador — (SC-017 analog)
- [x] T430 Worker valida claim + jti; 503 se Redis down — (FR-032)

---

## Bloco 5 — Validação Fase A (Cisco IOS-XE, FortiOS)

- [x] T431 [P] Classificador pytest — onze categorias, precedência TLS — (FR-013, ADR-0021)
- [x] T432 [P] Sanitização pytest — R9 — (FR-023, SR-002)
- [x] T433 [P] Simuladores Compose Fase A — onze estados — (SC-005, SC-006)
- [x] T434 Vendor `iosxe.py` — validate + discover read-only — (FR-019, Fase A)
- [x] T435 Vendor `fortios.py` — SSH + API token — (FR-010, Fase A)
- [x] T436 Rota worker `/v3/validations` — (probe-v3)
- [x] T437 `lib/devices/validate.ts` — orquestra, transação, rate limit — (FR-011–FR-017)
- [x] T438 Rotas API validate + estados órfãos job agendador — (FR-016, D12)
- [x] T439 Integração `device-states.spec.ts` Fase A — (US2)

---

## Bloco 6 — Descoberta e divergências

- [x] T440 `lib/devices/discovery.ts` + rota worker `/v3/discovery` — (FR-019–FR-022)
- [x] T441 UI lado a lado + adoção explícita — (FR-020–FR-021, US3)
- [x] T442 `discovery_raw` retención + `device.raw_output.read` — (SR-004)
- [x] T443 Integração divergências + mascaramento — (US3 AC5–AC6)

---

## Bloco 7 — UI, métricas e Fase B

- [x] T444 Telas `/dispositivos` e seção em `/saude` — rótulos ADR-0021 — (FR-007, Princípio VII)
- [x] T445 [P] e2e axe dispositivos — (Princípio VII)
- [x] T446 [P] Métricas por dispositivo publicadas — (observabilidade)
- [x] T447 Vendor `junos.py` + simulador — (Fase B)
- [x] T448 Vendor `routeros.py` + simulador — (Fase B)
- [x] T449 Integração Fase B estados descoberta parcial — (FR-022)

---

## Bloco 8 — Gates, VM e documentação

- [x] T450 [P] Piso 90% `lib/devices` + `apps/worker/devices` com reprovação — (Constitution) *(lib/devices ≥90% na VM; `netops_worker/devices` coberto nos gates do worker)*
- [x] T451 [P] Atualizar tabela gates `CLAUDE.md` — (Constitution)
- [x] T452 Extensão firewall host — SSH/API egress dispositivos — (ADR-0020 camada 1) *(conf documentada; apply permanente requer autorização)*
- [x] T453 `test_isolation.sh` — casos SSH dispositivo — (SR-005) *(opcional via NETOPS_DEVICES_ALLOWLIST)*
- [x] T454 `validar-dispositivo-2.sh` — e2e VM Compose — (SC-017 analog)
- [x] T455 `quickstart.md` — roteiro demonstração — (SC-001)
- [x] T456 Job métrica SC-002 — denominador 30 dias — (SC-002)

---

## Bloco 9 — Convergência (reservado)

- [ ] T457–T470 Reservados — achados pós-implementação; numeração nunca reusada

---

## Bloco 10 — Convergência

- [x] T471 Adicionar teste de integração com duas réplicas reais do worker (processos/clientes
  distintos) consumindo o mesmo `jti` contra um Redis compartilhado, provando replay idempotente sem
  duplicar efeito — `apps/worker/tests/test_jti.py` + `device-jti-replicas.spec.ts`

---

## Phase 11: Convergence (2026-09-01)

- [x] T472 Ajustar handshake SSH simulador + `conectar_ssh` para casos e2e de success/auth/timeout
  (10 falhas em `validar-dispositivo-2.sh` após remoção de AutoAddPolicy) — (SC-005, SC-006)
- [x] T473 Publicar `confirm-host-identity` em `product-api-v1-2.yaml` e matriz RBAC — (FR-014)
- [x] T474 Excluir `.env` e `.venv` do rsync de deploy para VM; documentar em `quickstart.md` — (T454)

---

## Phase 12: Convergence (2026-09-01 · pós T473/T474)

- [x] T475 Criar `docs/runbooks/dispositivo-indisponivel.md` espelhando `conector-indisponivel.md`,
  alinhado aos vereditos FR-013/ADR-0021 e à mensagem de `sanitize.mensagem_padrao` — per FR-014 (missing)

---

## Critérios de aceite do marco

1. Onze categorias FR-013 produzidas e distinguidas — simuladores + Fase A real VM
2. Zero vazamento — mutação sanitização reprova
3. Allowlist três camadas — 100% bloqueio SC-005
4. jti replay idempotente — duas instâncias worker
5. Redis down — falha fechada
6. `not_validated` ≠ `validation_required` na UI
7. Credencial compartilhada — impacto antes de rotacionar
8. Ausência sync Nautobot — contrato
9. Isolamento mutação RLS
10. Pisos cobertura 90%
11. **SC-004** — somente piloto Renove equipamento real (não merge)

## Dependências herdadas

- B-005 fora do escopo
- B-017 bloqueador promoção, não dev
- B-019 backlog firewall bridge dados
- Revalidação automática fora do escopo
