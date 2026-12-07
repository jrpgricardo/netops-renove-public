# NetworkAI

![NetworkAI](docs/images/logo-networkai.webp)

This repository is a public snapshot of [Renove Tecnologia](https://github.com/jrpgricardo)'s network operations platform. The product brand in the interface is **NetworkAI**. The codebase and most of the docs call the same platform **NetOps**: multivendor network operations with an AI copilot and automation that a person approves before it writes to the network.

The snapshot is the file tree of the private repository's `main` branch, without that repository's git history. Lab addresses and lab hostnames in the docs and scripts were replaced with example ranges (see below). The source tree did not include a license file, and this snapshot does not add one.

![NetworkAI hero — UI layout / design mockup, not a running system](docs/images/hero-networkai.webp)

## What it is for

Network teams that run more than one vendor — Cisco, Fortinet, Juniper, MikroTik, and others in the product requirements — usually split inventory, backups, tickets, and change scripts across different tools. The PRD (`docs/product/PRD-NetOps-MVP.md`) describes the result: slower diagnosis, riskier changes, and a weak audit trail.

NetworkAI is the Renove layer on top of tools that already do one job well. It is aimed at:

- NOC analysts, who need one view of devices, recent changes, and what to check next
- network engineers, who compare configurations, validate a change, and run a versioned playbook
- network managers, who approve higher-impact work and read the audit trail

The assistant recommends and explains. Applying a change stays on the automation path, with human approval.

## What the code actually contains

Claims below match modules and screens in this tree, not a roadmap slide.

| Capability | Where it lives |
| --- | --- |
| Inventory, with Nautobot as the source of truth for imported devices | Worker connector `apps/worker/netops_worker/connectors/nautobot_inventory.py`; device screens under `apps/web/app/(org)/dispositivos` |
| Configuration backup, versions, and diff via Oxidized | `apps/worker/netops_worker/connectors/oxidized_leitura.py`; `apps/web/app/(org)/backups` |
| Collection with Nornir and NAPALM (facts, interfaces, routes, neighbors) | `apps/worker/netops_worker/devices/napalm_nornir.py`. Drivers mapped in the web app: IOS-XE, EOS, Junos, FortiOS, and RouterOS (community `napalm-ros`). FortiOS's extra driver is optional because its package does not build on current pip. |
| Governed automation with AWX / Ansible and human approval | `apps/web/app/(org)/automacao` and `apps/web/app/(org)/playbooks`. The Python worker does not ship an AWX client; playbook launch and approval stay in the web app. |
| Pre-change validation with Batfish | `apps/web/app/(org)/batfish`, `pybatfish` on the worker, and a Batfish service in `deploy/compose/docker-compose.yml` |
| Incidents, alerts, and correlation ids | `apps/web/app/(org)/incidentes` and `apps/web/lib/alerting` |
| AI copilot for questions and diagnosis | `apps/web/app/(org)/copiloto` and `apps/web/lib/copilot`. Answers carry recommendations. With no `NETOPS_LLM_API_KEY`, the app uses the in-repo mock gateway (`deploy/compose/.env.example`). |
| More than one organization and environment, isolated in the database | Organizations, environments, and PostgreSQL row-level security in `db/migrations` |
| RBAC | Roles in `db/migrations/0001_base.sql`: `admin_plataforma`, `gestor`, `engenheiro`, `analista_noc`, `leitor` |
| Audit trail | `apps/web/app/(org)/auditoria` |

The console also has screens for connectors, credentials (references, not raw secrets), environments, health, alerts, reports, and administration.

## Architecture

```mermaid
flowchart TB
  user[Operator browser]
  web[Next.js app]
  pg[(PostgreSQL)]
  redis[(Redis)]
  bao[OpenBao]
  worker[Python worker]
  awx[AWX]
  nautobot[Nautobot]
  oxidized[Oxidized]
  batfish[Batfish]
  devices[Network devices]

  user --> web
  web --> pg
  web --> redis
  web --> bao
  web -->|mTLS and signed claim| worker
  web --> awx
  worker --> nautobot
  worker --> oxidized
  worker --> batfish
  worker --> devices
  awx --> devices
```

The Compose file splits the data network (Postgres, OpenBao, web) from the edge network (web and worker). The worker has no database driver and no OpenBao client; it receives a signed claim and talks to devices and the external engines. Details and the threat model are in `deploy/compose/README.md` and `docs/adr/`.

## UI layouts / design mockups

The pictures in this README are **UI layouts / design mockups**. They are not screenshots of a running deployment, and the counts, names, and client labels in them are illustrative. This snapshot does not include a live capture of the app.

An earlier gallery remains under `docs/apresentacao/` (see `docs/apresentacao/linguagem-visual.md`). Layouts that named a customer organization, or that showed a customer domain or public address, are not in this snapshot.

### Dark operational dashboard

![Dark dashboard — UI layout / design mockup](docs/images/dashboard-dark.webp)

### Incident detail

![Incident detail — UI layout / design mockup](docs/images/incident-detail-dark.webp)

### Light dashboard with the AI panel

![Light dashboard with AI panel — UI layout / design mockup](docs/images/dashboard-light-ai.webp)

### Presentation art

The banner at the top is the NetworkAI hero. An earlier Renove NetOps composition is below.

![Renove NetOps presentation art — design mockup](docs/images/hero-renove-netops.webp)

## Tech stack

- **Web:** TypeScript, Next.js 15, React 19, Tailwind CSS, Drizzle ORM (`apps/web`)
- **Data:** PostgreSQL 16, Redis
- **Secrets:** OpenBao, with private keys kept in the vault
- **Worker:** Python 3.12, FastAPI, NAPALM 5.2, Nornir 3.5, pybatfish (`apps/worker`)
- **Automation engine:** AWX / Ansible, reached from the web app
- **Packaging:** pnpm 9.12, Node.js 22 or newer
- **Install shape:** Docker Compose in `deploy/compose`

## Run it locally

The supported install is documented in [`deploy/compose/README.md`](deploy/compose/README.md). Short version of that runbook:

1. Copy `deploy/compose/.env.example` to `deploy/compose/.env` and replace the placeholders. Do not commit `.env`.
2. Issue the internal PKI before the stack starts: `deploy/compose/pki/issue.sh`. Generated keys and certificates are not part of this repository.
3. Create the Compose networks, bootstrap OpenBao transit, and apply the host firewall policy on Linux with nftables.
4. `docker compose -f deploy/compose/docker-compose.yml up -d`
5. Register the worker service identity in Postgres, then run the isolation and mTLS checks described in the Compose readme.

The homologated target in that readme is **Linux with nftables**. Docker Desktop on macOS or Windows is called out as development only: Compose network segmentation does not, by itself, block access by IP address. The web workspace expects `pnpm` from the repository root (`packageManager` is pnpm 9.12). Database migrations live in `db/` and are applied by the Compose bootstrap role, not by the running app user.

## Project status

This is the current development tree, published as a snapshot. It is not a numbered release, and this file does not state adoption, uptime, or device-scale results.

- Product intent and MVP scope: `docs/product/PRD-NetOps-MVP.md`
- Feature specs: `specs/`
- Architecture decisions: `docs/adr/`
- Deferred and closed follow-ups: `docs/backlog.md`

The backlog is a record of work that was postponed or finished later. Read it for status. Do not treat the illustrative numbers in the mockups above as measurements of this codebase.

## Addresses in this snapshot

Runbooks and script defaults no longer name the lab underlay, the validation host, or the Compose data bridge by their original prefixes. Host octets were kept. The ranges in this tree are:

- lab underlay (hosts `.10` and `.80`–`.86`) → `10.0.2.0/24`
- validation host `.10` → `10.0.64.10`
- the two hosts cited next to Postgres and OpenBao in older notes → `10.0.156.2` and `10.0.156.3`
- Compose data bridge → `10.240.0.0/24`

`8.8.8.8`, `9.9.9.9`, and `1.2.3.4` were left as they were. Addresses already used as fixtures (for example `203.0.113.0/24` and `192.0.2.0/24`) were not remapped. The two lab FQDNs are `lab-a.example` and `lab-b.example`. The install paths are `/opt/netops/app` and `/opt/netops/app-b`.

## Resumo em português

**NetworkAI** é a plataforma de operações de rede da Renove Tecnologia. Neste repositório o código se chama **NetOps**. Ela reúne, para equipes de NOC, engenharia e gestão, o inventário (Nautobot como fonte da verdade), backup e diff de configuração (Oxidized), coleta com Nornir/NAPALM, automação governada com AWX/Ansible e aprovação humana, validação pré-mudança com Batfish, incidentes, um copiloto de IA que recomenda e não aplica escrita por conta própria, isolamento entre organizações, papéis de acesso e trilha de auditoria.

As imagens deste README são **layouts e mockups de interface**, não capturas de um sistema em execução. A instalação local está descrita em `deploy/compose/README.md`. O estado do produto está no PRD (`docs/product/PRD-NetOps-MVP.md`) e no backlog (`docs/backlog.md`). Este repositório é um snapshot público da árvore atual, sem o histórico git privado e sem arquivo de licença — a árvore de origem também não tinha.
