# Evidência — B-045b dataclass `Resultado*` (2026-09-25)

| Campo | Valor |
|-------|-------|
| Host | `lab-a` (`.82`) |
| Tip pesquisa | `650237a` (drivers inalterados desde então) |
| Commit docs | tip pós H-F2-L1 (`c79f1b9`+) |
| Escopo | RESEARCH + decisão EXTRACT vs DEFERRED_ROI — **sem** refactor de drivers, **sem** `.86`, **sem** push |
| Paths proibidos nesta fatia | `apps/web/**`, `specs/0044-**` (WIP H-F2-L1 paralelo) |

## Veredito: **DEFERRED_ROI**

Extrair tipo comum **não** reduz risco fail-closed; só aumenta acoplamento entre cinco drivers + orquestração sem mudar anti-TOFU nem classificação de erro.

## RESEARCH factual

### Dataclasses comparadas (campos idênticos, sem métodos)

| Tipo | Módulo | Campos |
|------|--------|--------|
| `ResultadoRouteros` | `devices/routeros.py` | `verdict`, `duration_ms`, `sanitized_error`, `observed_fingerprint`, `observed_fingerprint_kind`, `discovery` |
| `ResultadoIosXe` | `devices/iosxe.py` | idem |
| `ResultadoFortios` | `devices/fortios.py` | idem |
| `ResultadoJunos` | `devices/junos.py` | idem |
| `ResultadoCml` | `devices/cml.py` | idem |
| `RespostaValidacao` | `devices/validate.py` | **mesmo shape** (contrato de orquestração) |

Nota: backlog citava “quatro”; no tip há **cinco** `Resultado*` de validate RO + `RespostaValidacao`. `ResultadoLive` (`routeros_vlan_live.py`) é **outro** contrato (WRITE/VLAN: `ok`, `codigo`, `phase`, `summary`) — fora do escopo B-045b.

### Consumidores

| Consumidor | Uso |
|------------|-----|
| `devices/validate.py` | `executar()` chama cada `validar_*`, lê os 6 campos e monta `RespostaValidacao` |
| `devices/discover.py` | só via `RespostaValidacao` (não importa `Resultado*`) |
| `tests/test_fortios.py` | constrói `ResultadoFortios` fake para patch de `validar_fortios` |
| `tests/test_cml.py` | constrói `ResultadoCml` fake para patch de `validar_cml` |
| Demais testes | assertam via `RespostaValidacao` / retorno de `validar()` sem tipar o dataclass compartilhado |

Nenhum consumidor exige união tipada além do duck-typing já feito em `validate.executar`.

## Por que não EXTRACT

1. **Contrato comum já existe** na fronteira: `RespostaValidacao` espelha os campos; fail-closed e mensagens padrão aplicam-se ali (`mensagem_padrao` se `sanitized_error` ausente).
2. **Semântica de risco vive nos drivers** (`host_identity_gate`, `fingerprint_*`, `classify`) — não no shape do dataclass. Unificar o tipo não endurece anti-TOFU.
3. **EXTRACT = blast radius sem ganho**: 5 módulos de construção + aliases/imports + 2 testes de fake; aliases `ResultadoX = ResultadoValidacao` seriam cosmética; renomear quebra imports de teste.
4. **Acoplamento futuro**: evolução por plataforma (campos opcionais só Forti/CML, etc.) ficaria forçada no tipo único; `ResultadoLive` já mostra que nem todo retorno de devices compartilha o shape RO.
5. **Drift já é barato de detectar**: `validate.py` acessa atributos nomeados; divergência quebra mypy/pytest nos gates de devices.

## Gates (baseline, sem mudança de código)

```
ruff check .     OK
mypy             OK (54 source files)
pytest           394 passed, 1 skipped
coverage global  94.31% (≥90%)
piso devices     95%
piso connectors  91%
```

Comando: `PATH=…/apps/worker/.venv/bin:$PATH ./gates.sh` em `apps/worker`.

## Não feito (deliberado)

- Módulo compartilhado `ResultadoValidacaoDispositivo` / aliases
- Alteração de imports nos drivers ou testes
- Live `.85`/`.86`, merge/push

## Campanha

B-045b **DEFERRED_ROI** · B-045c permanece EXTERNAL/NEXT · **CAMPANHA_CONTINUA**.
