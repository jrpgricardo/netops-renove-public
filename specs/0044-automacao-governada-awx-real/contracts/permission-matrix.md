# Permission matrix — Automação Governada AWX Real lab (API v3)

**Status**: Rascunho · **Data**: 2026-09-13 · **Versão**: 0.1
**Contrato**: `api-automacao-governada-v3.yaml`
**Papéis**: RBAC NetOps 1A.1.

> **Negado por padrão**. Rota publicada sem célula = **rota morta**. **Zero células `?`**.
> Células do Corte B (v2) **permanecem**; este arquivo declara só o que o v3 acrescenta
> e republica a matriz completa para revisão.

Herdado (inalterado): `automation.catalog.read|publish`, `automation.plan.*`,
`automation.execution.read|cancel|rollback`, `automation.window.*`,
`automation.vendor_limit.read|manage`. Segregação D-5-B-02 **B** continua **exceto** no
piloto lab RouterOS (0045 / SC-134), onde prevalece **ADR-0039**.

---

## Permissões novas

| Permissão | Papéis autorizados | Descrição |
|-----------|--------------------|-----------|
| `automation.awx.health.read` | `admin_plataforma`, `gestor` | Ler saúde/alinhamento da instância (sem segredo) |
| `automation.catalog.align.read` | `admin_plataforma`, `gestor`, `engenheiro` | Ler resultado de drift |
| `automation.inventory.binding.read` | `admin_plataforma`, `gestor`, `engenheiro` | Ler bindings lab |
| `automation.inventory.binding.manage` | `admin_plataforma` | Criar/desativar binding `lab_class` |

Callback AWX **não** é rota de cookie. Sem célula de papel de usuário.

### Regras (não são células)

| Regra | Origem |
|-------|--------|
| Executor ≠ solicitante | D-5-B-02 **B** (geral); **exceção lab RouterOS** → ADR-0039 |
| Alvo sem `lab_class` → 409 `alvo_nao_laboratorio` | D-6-01 **A** (proposta) |
| Drift → 409 `awx_drift` | D-6-04 **A** (proposta) |
| Piloto vendor/classe | D-5-B-06 |
| Publish catálogo / homologar playbook | D-5-B-05 + D-6-07 **A** |

---

## Matriz rota × papel

| Ação / Rota | `admin_plataforma` | `gestor` | `engenheiro` | `analista_noc` | `leitor` | Nota |
|-------------|:------------------:|:--------:|:------------:|:--------------:|:--------:|------|
| `GET /api/automacao/catalogo/playbooks` | ✔ | ✔ | ✔ | ✔ | ✔ | herdado |
| `GET /api/automacao/catalogo/playbooks/{id}` | ✔ | ✔ | ✔ | ✔ | ✔ | herdado |
| `POST /api/automacao/catalogo/playbooks` | ✔ | — | — | — | — | D-5-B-05 |
| `GET /api/automacao/catalogo/playbooks/{id}/alinhamento` | ✔ | ✔ | ✔ | — | — | novo |
| `POST /api/automacao/catalogo/playbooks/{id}/homologar` | ✔ | — | — | — | — | RBAC `automation.catalog.publish`; trilha `automation.catalog.published` (B-035); D-6-07 |
| `POST /api/automacao/planos/{id}/executar` | ✔ | ✔ | — | — | — | + drift + lab |
| `GET /api/automacao/execucoes` | ✔ | ✔ | ✔ | ✔ | ✔ | herdado |
| `GET /api/automacao/execucoes/{id}` | ✔ | ✔ | ✔ | ✔ | ✔ | herdado |
| `POST /api/automacao/execucoes/{id}/cancelar` | ✔ | ✔ | — | — | — | herdado |
| `POST /api/automacao/execucoes/{id}/rollback` | ✔ | ✔ | — | — | — | herdado |
| `GET /api/automacao/janelas` | ✔ | ✔ | ✔ | ✔ | ✔ | herdado |
| `POST /api/automacao/janelas` | ✔ | ✔ | — | — | — | herdado |
| `GET /api/automacao/sc134-write-sessions` | ✔ | ✔ | ✔ | ✔ | ✔ | T1265 — reusa `automation.window.read` |
| `POST /api/automacao/sc134-write-sessions` | ✔ | ✔ | — | — | — | T1265 — reusa `automation.window.manage` |
| `POST /api/automacao/sc134-write-sessions/{id}/revogar` | ✔ | ✔ | — | — | — | T1265 — reusa `automation.window.manage` |
| `GET /api/automacao/f2-cml-iosxe-write-sessions` | ✔ | ✔ | ✔ | ✔ | ✔ | F2 CML — reusa `automation.window.read` (≠ SC-134) |
| `POST /api/automacao/f2-cml-iosxe-write-sessions` | ✔ | ✔ | — | — | — | F2 CML — reusa `automation.window.manage` |
| `POST /api/automacao/f2-cml-iosxe-write-sessions/{id}/revogar` | ✔ | ✔ | — | — | — | F2 CML — reusa `automation.window.manage` |
| `GET /api/automacao/f2-fortios-write-sessions` | ✔ | ✔ | ✔ | ✔ | ✔ | F2 Forti SC-FTG-W — reusa `automation.window.read` (≠ SC-134 ≠ CML) |
| `POST /api/automacao/f2-fortios-write-sessions` | ✔ | ✔ | — | — | — | F2 Forti — reusa `automation.window.manage`; `backup_ref` obrigatório |
| `POST /api/automacao/f2-fortios-write-sessions/{id}/revogar` | ✔ | ✔ | — | — | — | F2 Forti — reusa `automation.window.manage` |
| `GET /api/automacao/limites-escrita` | ✔ | ✔ | ✔ | — | — | herdado |
| `PUT /api/automacao/limites-escrita` | ✔ | — | — | — | — | herdado |
| `GET /api/automacao/awx/saude` | ✔ | ✔ | — | — | — | novo; sem token |
| `GET /api/automacao/inventario-lab` | ✔ | ✔ | ✔ | — | — | novo |
| `PUT /api/automacao/inventario-lab` | ✔ | — | — | — | — | novo |
| `POST /api/internal/automacao/awx/callback` | — | — | — | — | — | mTLS; não cookie |

Negativa: 403 + evento auditado **antes** da resposta.

`packages/contracts/rbac-matrix.md` só sincroniza **depois** de T1018 (W1/W2).
