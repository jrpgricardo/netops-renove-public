-- 0077 · T636 Indexação de docs/runbooks para o Copiloto (domínio docs).
-- Sem conteúdo bruto com segredo: só slug/title/summary/path allowlisted.

create table if not exists copilot_doc (
  id uuid primary key default gen_random_uuid(),
  slug text not null,
  title text not null,
  summary text not null,
  source_path text not null,
  updated_at timestamptz not null default now(),
  constraint uq_copilot_doc_slug unique (slug)
);

alter table copilot_doc owner to netops_owner;
grant select on copilot_doc to netops_app;

-- Catálogo global (não tenant): leitura pelo papel app; sem org/env.
-- A view mantém security_invoker; RLS não aplica (sem colunas de escopo).

create or replace view copilot_v_docs
with (security_invoker = true) as
select
  d.slug as id,
  d.slug as doc_id,
  d.title,
  d.updated_at as observed_at,
  left(d.summary, 240) as note
from copilot_doc d;

grant select on copilot_v_docs to netops_app;

insert into copilot_doc (slug, title, summary, source_path)
values
  ('acesso-e-bootstrap-admin', 'Runbook — acesso e bootstrap do primeiro administrador', '**Não usar para**: restore de volume, drill de backup, recreate PG ou mudança de firewall — ver [`deploy/compose/maintenance/RECOVERY.md`](../../deploy/compose/maintenance/RECOVERY.md) e o [quickstart 4.1](../../specs/0041-hardening-produca', 'docs/runbooks/acesso-e-bootstrap-admin.md'),
  ('ambiente-validacao-linux', 'Runbook — ambiente Linux de validação de isolamento', '**T191/T192 · ADR-0010.** Host **somente de validação** — ver', 'docs/runbooks/ambiente-validacao-linux.md'),
  ('automacao-governada-corte-a', 'Runbook — Automação Governada (Corte A · Incremento 5)', 'O Corte A **propõe, pré-visualiza e aprova** planos — **não** envia comando a', 'docs/runbooks/automacao-governada-corte-a.md'),
  ('awx-lab-allowlist-proposta', 'Allowlist do host — laboratório AWX (D-6-08 / T1028)', 'O PM autorizou **pelo nome** a aplicação **temporária** de T1028 na VM de', 'docs/runbooks/awx-lab-allowlist-proposta.md'),
  ('awx-lab-catalogo-fortios-address-object', 'Runbook — catálogo FortiOS Address Object (F2 / SC-FTG-W)', '**Escopo:** T1422 · republicar `content_hash` sim+HW após tip Jinja (T1417).', 'docs/runbooks/awx-lab-catalogo-fortios-address-object.md'),
  ('awx-lab-catalogo-routeros-vlan', 'Runbook — catálogo RouterOS bridge-vlan (lab)', '**Escopo**: W2-RosVlan (T1224). **Sem** IP de bancada, **sem** API token real,', 'docs/runbooks/awx-lab-catalogo-routeros-vlan.md'),
  ('awx-lab-operacao', 'Runbook — operação do laboratório AWX Real', '**T1020/T1060 · ADR-0033, ADR-0034, ADR-0036.** Subir/descer o Compose', 'docs/runbooks/awx-lab-operacao.md'),
  ('awx-lab-pki-callback', 'Runbook — PKI e callback mTLS do laboratório AWX', '**T1023 / T1043.** ADR-0033, ADR-0035 (callback), ADR-0030, ADR-0010.', 'docs/runbooks/awx-lab-pki-callback.md'),
  ('bootstrap-secret-rotacao-deva', 'Plano — rotação e remoção segura do bootstrap-secret (`lab-a`)', '**Item**: B-033 · **Status**: plano somente · **Data**: 2026-09-17', 'docs/runbooks/bootstrap-secret-rotacao-deva.md'),
  ('checklist-sessao-sc-134', 'Checklist operacional — sessão SC-134 (escrita bridge VLAN RB5009 lab)', '**Incremento**: `0045-piloto-lab-routeros-vlan` · **Gate**: **SC-134** (≠ SC-134-R)', 'docs/runbooks/checklist-sessao-sc-134.md'),
  ('cml-iosxe-day0-management-network', 'Runbook — Day-0 rede de gestão CML para `iosxe-ro` (SC-CML-IOSXE-R)', '**Gate**: Day-0 L3 → depois `SC-CML-IOSXE-R` (SSH RO only)', 'docs/runbooks/cml-iosxe-day0-management-network.md'),
  ('cml-iosxe-l2-candidate-mgmt-allocation', 'Checklist — alocação de gestão para candidato L2 CML (pré-provisionamento)', '**Uso:** preenchimento **humano/PM** antes de qualquer lab `ioll2-xe` / Cat9000v.', 'docs/runbooks/cml-iosxe-l2-candidate-mgmt-allocation.md'),
  ('cml-iosxe-write-credential-manual', 'Roteiro operador — credencial WRITE IOS-XE no CML (manual offline) · F2 prep', '**Incremento**: F2 write CML / IOS-XE (fora de `0046-lab-cml-iosxe-leitura` F1)', 'docs/runbooks/cml-iosxe-write-credential-manual.md'),
  ('conector-indisponivel', 'Runbook — conector do cliente em falha', '(Nautobot ou Oxidized) falhou (FR-045). Duas falhas não alertam de propósito: uma janela de', 'docs/runbooks/conector-indisponivel.md'),
  ('copiloto-roteiro-demo', 'Roteiro de demonstração — Copiloto NetOps (pt-BR)', 'Dados **fictícios** de laboratório. Sem equipamento real, sem provedor LLM real,', 'docs/runbooks/copiloto-roteiro-demo.md'),
  ('copiloto', 'Runbook — Copiloto de consulta e diagnóstico (Incremento 4)', '**somente consulta** (ADR-0023): não valida equipamento, não sincroniza Nautobot,', 'docs/runbooks/copiloto.md'),
  ('desenvolvimento-paralelo', 'Runbook — desenvolvimento paralelo (duas trilhas)', 'Duas VMs de desenvolvimento no Proxmox permitem trabalho **em paralelo** sem', 'docs/runbooks/desenvolvimento-paralelo.md'),
  ('dispositivo-indisponivel', 'Runbook — dispositivo em falha de validação', 'categoria distinta de `success` (FR-013, ADR-0021). A mensagem sanitizada do worker aponta', 'docs/runbooks/dispositivo-indisponivel.md'),
  ('f1-auditoria-humana-cml-forti', 'Auditoria humana — inventário RO CML / FortiGate (pré-F1)', '**Status:** checklist para sessão **humana** autenticada RO. **Não** executar nesta prep (sem I/O `.85`/`.86`).', 'docs/runbooks/f1-auditoria-humana-cml-forti.md'),
  ('f1-formulario-abertura-cml-forti', 'Formulário de abertura — F1 CML / FortiGate (somente leitura)', '**Status (2026-09-18):** **Autorizado pela Política de Autonomia de Laboratório** quando', 'docs/runbooks/f1-formulario-abertura-cml-forti.md'),
  ('f1-readiness-checklist-cml-forti', 'Checklist preflight F1 — CML (`.85`) / FortiGate (`.86`)', '**Data**: 2026-09-20 · **Tipo**: documentação operacional · **Sem I/O** por si só', 'docs/runbooks/f1-readiness-checklist-cml-forti.md'),
  ('f2-cml-iosxe-write-binding', 'Binding temporário WRITE — F2 CML IOS-XE (`SC-CML-IOSXE-W`)', '**Helper**: `apps/web/lib/automacao/f2-cml-iosxe-write-binding.ts`', 'docs/runbooks/f2-cml-iosxe-write-binding.md'),
  ('fase-b-allowlist-propostas-rb5009-ro', 'Propostas de allowlist — leitura HTTPS RB5009 (SC-134-R)', '**Estado:** `PROPOSTA — NÃO APLICADA`', 'docs/runbooks/fase-b-allowlist-propostas-rb5009-ro.md'),
  ('fase-b-cadastro-alias-ro', 'Roteiro operador — cadastro manual do alias RO e destino tenant · Fase B', '**Incremento**: `0045-piloto-lab-routeros-vlan` · **Gate**: SC-134-R (pré-T1250)', 'docs/runbooks/fase-b-cadastro-alias-ro.md'),
  ('fase-b-leitura-rb5009', 'Runbook operador — Fase B leitura RB5009 (SC-134-R)', '**Incremento**: `0045-piloto-lab-routeros-vlan` · **Gate**: **SC-134-R**', 'docs/runbooks/fase-b-leitura-rb5009.md'),
  ('fase-b-validacao-leitura-t1250-t1251', 'Roteiro operador — validação somente leitura (T1250 / T1251)', '**Gate**: SC-134-R · **VM**: `lab-a` · **Auth sessão**: leitura (D-B-01 **A**)', 'docs/runbooks/fase-b-validacao-leitura-t1250-t1251.md'),
  ('fortigate-lab-write-credential-manual', 'Roteiro operador — credencial WRITE FortiGate lab (UI) · SC-FTG-W', '**Gate:** **`SC-FTG-W`** (≠ `SC-FTG-R`)', 'docs/runbooks/fortigate-lab-write-credential-manual.md'),
  ('instalacao-cml-free-planejamento', 'Runbook — planejamento de instalação Cisco CML Free (`netops-cml-free`)', '**Tipo**: planejamento / pré-instalação — **sem execução neste documento**', 'docs/runbooks/instalacao-cml-free-planejamento.md'),
  ('instalacao-fortigate-lab-planejamento', 'Runbook — planejamento FortiGate-VM (`netops-fortigate-lab`)', '**Tipo**: planejamento — **sem execução neste documento**', 'docs/runbooks/instalacao-fortigate-lab-planejamento.md'),
  ('isolamento-de-rede', 'Runbook — isolamento de rede do worker', 'causa da política de isolamento.', 'docs/runbooks/isolamento-de-rede.md'),
  ('openbao-file-init', 'Runbook — OpenBao em modo `file` (laboratório)', 'controlada do volume do cofre em ambiente **declarado como laboratório**.', 'docs/runbooks/openbao-file-init.md'),
  ('reconciliacao-nautobot', 'Runbook — reconciliação de inventário com Nautobot', 'canônico do cliente (Incremento 3A), ou há candidatos pendentes, conflitos após sync, ou', 'docs/runbooks/reconciliacao-nautobot.md'),
  ('recreate-postgres-boot', 'Runbook — recreate PostgreSQL com `netops_boot` (B-017 / T750–T753)', 'migração 0018 não consegue rebaixá-lo; ou para reprovar/provar o caminho W5 em laboratório.', 'docs/runbooks/recreate-postgres-boot.md'),
  ('rotacao-chave-claim', 'Runbook — rotação da chave de assinatura da claim interna', '**T121/T122 · ADR-0010.** Chave `netops-claim` no motor **Transit** do OpenBao.', 'docs/runbooks/rotacao-chave-claim.md'),
  ('routeros-backup-offline-manual', 'Roteiro — backup offline RB5009 lab (pré SC-134)', '**Tipo**: procedimento manual · **Não executar** até formulário SC-134 arch aprovado', 'docs/runbooks/routeros-backup-offline-manual.md'),
  ('routeros-credencial-write-manual', 'Roteiro operador — credencial WRITE RouterOS (manual offline) · W4-C / SC-134', '**Incremento**: `0045-piloto-lab-routeros-vlan` · **Gate**: **SC-134** (escrita 3+1)', 'docs/runbooks/routeros-credencial-write-manual.md'),
  ('routeros-validacao-bridge-vlan-leitura', 'Roteiro — validação bridge/VLAN **somente leitura** (pré-escrita)', '**Tipo**: planejamento / procedimento futuro · **Sem escrita** nesta fase', 'docs/runbooks/routeros-validacao-bridge-vlan-leitura.md'),
  ('sc-cml-iosxe-r-allowlist-temp', 'Allowlist temporária — SC-CML-IOSXE-R (nó IOS-XE, SSH RO)', '**Gate**: `SC-CML-IOSXE-R` · **Incremento**: `0046-lab-cml-iosxe-leitura`', 'docs/runbooks/sc-cml-iosxe-r-allowlist-temp.md'),
  ('sc-cml-iosxe-w-allowlist-temp', 'Allowlist temporária — SC-CML-IOSXE-W (nó IOS-XE, SSH WRITE AWX)', '**Gate**: `SC-CML-IOSXE-W` · **F2** VLAN lab IOS-XE CML', 'docs/runbooks/sc-cml-iosxe-w-allowlist-temp.md'),
  ('sc-cml-iosxe-w-f2-vlan-checklist', 'Checklist operacional — escrita VLAN nó IOS-XE CML (**SC-CML-IOSXE-W** · F2)', '**Incremento (F1 concluído)**: `0046-lab-cml-iosxe-leitura` · **Gate F2**: **`SC-CML-IOSXE-W`**', 'docs/runbooks/sc-cml-iosxe-w-f2-vlan-checklist.md'),
  ('sc-cml-r-iosxe-node-checklist', 'Checklist operacional — sessão RO do nó IOS-XE (**SC-CML-IOSXE-R**)', '**Incremento**: `0046-lab-cml-iosxe-leitura` · **Gate**: **SC-CML-IOSXE-R** (sub-alvo `iosxe_node`; guarda-chuva SC-CML-R)', 'docs/runbooks/sc-cml-r-iosxe-node-checklist.md'),
  ('sc-cml-r-leitura', 'Runbook operador — sessão RO SC-CML-R (CML / IOS-XE)', '**Incremento**: `0046-lab-cml-iosxe-leitura` · **Gate**: **SC-CML-R**', 'docs/runbooks/sc-cml-r-leitura.md'),
  ('sc-ftg-r-leitura', 'Runbook operador — sessão RO SC-FTG-R (FortiGate)', '**Incremento**: `0047-lab-fortios-leitura` · **Gate**: **SC-FTG-R**', 'docs/runbooks/sc-ftg-r-leitura.md'),
  ('sc-ftg-w-address-object-human-decision', 'Decisão humana — SC-FTG-W · Address Object (params de sessão)', '**Gate:** **`SC-FTG-W`**', 'docs/runbooks/sc-ftg-w-address-object-human-decision.md'),
  ('sc-ftg-w-address-object', 'Checklist — SC-FTG-W · Address Object (duas fases)', '**Gate:** **`SC-FTG-W`** (≠ `SC-FTG-R` · ≠ `SC-CML-IOSXE-W` · ≠ SC-134)', 'docs/runbooks/sc-ftg-w-address-object.md'),
  ('sc-ftg-w-f2-prep-checklist', 'Checklist — SC-FTG-W (F2 FortiGate lab) — preparação · Fase A', '**Gate:** **`SC-FTG-W`** (≠ `SC-FTG-R` · ≠ `SC-CML-IOSXE-W` · ≠ SC-134)', 'docs/runbooks/sc-ftg-w-f2-prep-checklist.md'),
  ('sc-ftg-w-fortigate-lab-write-ui', 'Cadastro humano · alias `fortigate-lab-write` (SC-FTG-W)', '**Gate:** `SC-FTG-W` (≠ `SC-FTG-R` · ≠ F2 CML · ≠ SC-134)', 'docs/runbooks/sc-ftg-w-fortigate-lab-write-ui.md'),
  ('sc004-piloto', 'Runbook — piloto SC-004 (descoberta em equipamento real)', '**Gate de piloto Renove** — comprova SC-004 no laboratório com hardware real. **Não bloqueia', 'docs/runbooks/sc004-piloto.md'),
  ('sc134-abortos-p2-checklist', 'Checklist de abortos P2 — sessão SC-134 (escrita)', '**Status**: arquitetura dual-VM + Autonomia de Laboratório (ADR-0038 / `CLAUDE.md`);', 'docs/runbooks/sc134-abortos-p2-checklist.md'),
  ('sc134-allowlist-dual-vm-proposta', 'Proposta — allowlist dual SC-134 (`.82` + `.81`)', '**Estado:** scripts dry-run prontos; **apply temporário** no lab sob Autonomia de Laboratório', 'docs/runbooks/sc134-allowlist-dual-vm-proposta.md'),
  ('sc134-autorizacao-datada-TEMPLATE', 'Template — registro datado de sessão SC-134 (escrita lab)', '**Uso:** preencher **por sessão** (stub sanitizado). Sem IP, senha, token, PEM ou dump.', 'docs/runbooks/sc134-autorizacao-datada-TEMPLATE.md'),
  ('sc134-backup-offline-TEMPLATE', 'Template — evidência de backup offline (pré SC-134)', '**Uso**: preencher **antes** do 1º launch de escrita; obrigatório para D-C-07 (lab).', 'docs/runbooks/sc134-backup-offline-TEMPLATE.md'),
  ('sc134-formulario-autorizacao-operacional', 'Checklist de guardas — sessão SC-134 (escrita lab)', '**Status (2026-09-18):** **Autorizado pela Política de Autonomia de Laboratório** (`CLAUDE.md`),', 'docs/runbooks/sc134-formulario-autorizacao-operacional.md'),
  ('sc134-papeis-nomes-TEMPLATE', 'Modelo — papéis SC-134 + `sod_policy` (ADR-0039 C)', '**Gate**: SC-134 · **D-C-07 Autorizado (lab)** pela Política de Autonomia de Laboratório.', 'docs/runbooks/sc134-papeis-nomes-TEMPLATE.md'),
  ('sc134-t1258-write-prep', 'Roteiro de preparação — T1258 alias WRITE', '**Estado:** D-C-04 **Autorizado (lab)** pela Política de Autonomia de Laboratório.', 'docs/runbooks/sc134-t1258-write-prep.md'),
  ('sc134-t1265-sessao-api-prep', 'Roteiro de preparação — sessão API T1265 e T1261', '**Estado:** D-C-01 **Autorizado (lab)** pela Política de Autonomia de Laboratório.', 'docs/runbooks/sc134-t1265-sessao-api-prep.md'),
  ('t1278-callback-cross-vm', 'Runbook — T1278 callback mTLS cross-VM (AWX `.81` → web:3443 `.82`)', '**Estado:** implementado e validado em lab (2026-09-18).', 'docs/runbooks/t1278-callback-cross-vm.md'),
  ('t1282-awx-api-cross-vm', 'Runbook — T1282 launch AWX API cross-VM (web `.82` → AWX `:18500` `.81`)', '**Estado:** implementado (scripts + dry-run). Validação live sob trap no lab.', 'docs/runbooks/t1282-awx-api-cross-vm.md'),
  ('topologia-vms-netops', 'Runbook — topologia oficial de VMs NetOps', 'Fonte permanente da topologia de VMs do projeto. Em conflito com menções históricas de IP', 'docs/runbooks/topologia-vms-netops.md'),
  ('trilha-indisponivel', 'Runbook — trilha de auditoria indisponível', '`[INDISPONÍVEL]` na linha da trilha de auditoria.', 'docs/runbooks/trilha-indisponivel.md')
on conflict (slug) do update
  set title = excluded.title,
      summary = excluded.summary,
      source_path = excluded.source_path,
      updated_at = now();

insert into copilot_source_catalog (domain, rbac_action, view_name)
values ('docs', 'copilot.query', 'copilot_v_docs')
on conflict (domain) do update
  set rbac_action = excluded.rbac_action,
      view_name = excluded.view_name;
