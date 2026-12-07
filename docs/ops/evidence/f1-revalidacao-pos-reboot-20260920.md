# F1 — revalidação pós-reboot: 0050 + health Compose (2026-09-20)

**VM:** `lab-a` (.82) · tip base `b3671e4` (revalidação neste commit)  
**Resultado:** **pass**  
**Escopo:** confirmação de persistência da migração `0050` e saúde Compose após reboot (volumes preservados).

## Pré-condições

| Item | Estado |
|------|--------|
| Working tree | limpa |
| Branch | `main` (ahead origin; sem push) |
| Volumes | preservados (sem `down -v` / prune) |
| `OWNER_URL` / reaplicação migrador | **não necessário** — 0050 já presente |

## Compose / health

| Serviço | Estado |
|---------|--------|
| postgres | Up · healthy |
| openbao | Up · healthy |
| redis | Up · healthy |
| web | Up · `GET /api/health` → `vivo` |
| worker | Up · processo OK |

## `schema_migrations`

| Verificação | Resultado |
|-------------|-----------|
| Contém `0050_catalogo_platform_cml.sql` | **sim** |
| Contagem total | **50** |
| Sequência | `0001` … `0050` — nenhuma versão inesperada |
| Reaplicação via `pnpm db:migrate` | não executada (já aplicada) |

## Catálogo `platform.id = cml`

| Campo | Valor |
|-------|-------|
| `vendor_id` | `cisco` |
| `device_type` | `controller` |
| `implementation_phase` | `A` |
| `default_port` | `443` |

Consulta: metadata SQL somente-leitura no Postgres lab (papel boot). Sem dump bruto.

## Gates desta sessão

| Gate | Exit |
|------|------|
| `pnpm --filter web trace:check` | `0` (7 testes) |
| `gitleaks dir . --no-banner` | `0` (no leaks) |

## Proibido neste arquivo

Senhas, `OWNER_URL`, tokens, `.env`, PEM, dump KV OpenBao, SQL bruto de migração.
