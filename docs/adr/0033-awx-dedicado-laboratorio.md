# ADR-0033 — AWX dedicado de laboratório por instalação

**Status**: ✅ APROVADO — PM Ricardo, 2026-09-13
**Data de proposta**: 2026-09-13 · **Data de aprovação**: 2026-09-13
**Escopo**: Incremento 6 / AWX Real (lab)
**Origem**: spec `0044-automacao-governada-awx-real`; ADR-0029 (D-5-B-09 **A**);
Constitution I e V

---

## Contexto

ADR-0029 já escolheu AWX como único engine de escrita e D-5-B-09 já escolheu **AWX dedicado
por instalação** com callback mTLS + claim. O Corte B implementou o cliente HTTP e o
callback na web, mas **substituiu** o AWX por servidor em memória. Não há serviço AWX em
nenhum `docker-compose*.yml`.

Três formas de materializar o motor:

**Opção A — Compose de laboratório separado**, pin de imagem, rede isolada:
- Arquivo próprio (ex. `deploy/compose/docker-compose.awx-lab.yml`).
- Não acoplado ao Compose de produção / runtime do cliente.
- AWX só alcança web (callback) e simuladores; sem rota para redes de produção.

**Opção B — AWX no mesmo Compose de produção**:
- Um `up` sobe o motor de escrita junto com a instalação.
- Risco de acoplar tenancy, volume e allowlist de produção ao piloto.

**Opção C — AWX fora do repositório** (instalação manual na VM):
- Menos código versionado; reprodução e gate de CI/VM ficam opacos.

---

## Decisão (aprovada)

Adotar **Opção A** — aprovada com D-6-02 **A**, D-6-12 **A** e T1018 autorizado
(PM Ricardo, 2026-09-13).

Regras:

1. Uma instância AWX **por instalação** de laboratório; sem multi-tenant no AWX.
2. Versão **pinada** no Compose e citada neste ADR quando o PM escolher o tag.
3. O Compose de produção **não** ganha serviço AWX neste incremento.
4. Indisponibilidade continua fail-closed (ADR-0029 regra 4).
5. Esta ADR **não** autoriza apontar o inventário a equipamento de produção (ADR-0036).
6. Worker não fala com AWX (ADR-0030).

Pin de imagem (D-6-12 **A**, PM Ricardo 2026-09-13): **`netops/awx-lab-api:0.1.0`**.

Trata-se do controlador de laboratório com subset da API Tower v2, buildado a partir deste
repositório (não é AWX upstream nem AAP). **Não usar `latest`**: toda subida do Compose de
laboratório referencia este tag fixo; nova versão exige nova tag e nova linha nesta ADR, nunca
sobrescrever `0.1.0` em runtime. O Compose separado (D-6-02 **A**,
`deploy/compose/docker-compose.awx-lab.yml`) usa exclusivamente este pin. **AWX Operator** e
**AAP comercial** ficam **fora deste corte** — não avaliados nem substitutos aceitos sem ADR
novo.

---

## Decisões PM vinculadas

| ID | Tema | Estado |
|----|------|--------|
| D-5-B-09 | AWX dedicado; callback mTLS + claim | **Aprovado** (2026-09-11) |
| D-6-02 | Compose separado vs produção vs fora do repo | **Aprovado A** (PM Ricardo, 2026-09-13) |
| D-6-12 | Pin de versão vs `latest` vs AAP | **Aprovado A** — pin `netops/awx-lab-api:0.1.0` (PM Ricardo, 2026-09-13) |
| T1018 | Autorização de Compose/código | **Autorizado** (PM Ricardo, 2026-09-13) |

---

## Opções consideradas

| Opção | Vantagem | Desvantagem |
|-------|----------|-------------|
| A — Compose lab separado (**escolhida**) | Isola piloto; reproduzível; gate VM explícito | Nova superfície de infra |
| B — Mesmo Compose de produção | Um comando | Acopla escrita ao runtime do cliente |
| C — Fora do repo | Menos YAML | Gate não reproduzível |

---

## Consequências (aprovadas)

- Dependência nomeada de AWX **de laboratório** (parada Constitution: infra nova).
- PKI de serviço para callback (estende issue.sh / allowlist de lab — D-6-08).
- Registro `automation_awx_instance` sem segredo.
- Runbook de subida/queda do lab.

---

## Rastreabilidade

- Spec `0044-automacao-governada-awx-real`
- ADR-0029, ADR-0030, ADR-0018
- Constitution I, V, VI
