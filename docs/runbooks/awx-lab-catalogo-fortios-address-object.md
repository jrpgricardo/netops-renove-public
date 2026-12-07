# Runbook — catálogo FortiOS Address Object (F2 / SC-FTG-W)

**Escopo:** T1422 · republicar `content_hash` sim+HW após tip Jinja (T1417).  
**Sem** IP de appliance, **sem** token, **sem** I/O `.86`, **sem** sessão SC-FTG-W.  
Alvos de catálogo: simulador Compose (`sim-fortios-policy` HTTP:8480) e slugs HW
lógicos (`lab-fortios-hw`) — launch live continua gateado por WRITE + sessão + pré-check.

## Artefatos (tip — pós T1417)

| Item | Caminho / valor |
|------|-----------------|
| Ida sim | `lab_fortios_address_object.yml` → `b82039c01a9919b4be9e6937a1ec7af083a2ca1b91e70991be7bc6e5ea429c05` |
| Rollback sim | `rollback_fortios_address_object.yml` → `861cb4623f0e4e6027a045bb04fb4b8d4ca23af753f9aa3f535b268a9588a2e8` |
| Ida HW | `lab_fortios_address_object_hw.yml` → `759900951f606818cdbc4fc3885e46e9347a8575f7d448b614da286da0bae8e0` |
| Rollback HW | `rollback_fortios_address_object_hw.yml` → `82ed9d797c5a1006d70a88f9a046bb8b1f27e7b5292caf0b26bf8c6cf55db036` |
| Tabela | `deploy/compose/awx-lab/playbooks/CONTENT_HASHES.md` |
| Check | `./hash_playbooks.sh --check` |
| Schema | migrações `0053` (sessão + `lab_class`) · `0054` (`command_class=address_object`) |
| Binding | `lab_class=lab_fortios_address_object` (≠ `simulador_fortios_policy`) |

**Drift conhecido:** evidência HW de 2026-09-25 homologou ida `80c43bfa…` (pré-Jinja).
Tip e `CONTENT_HASHES.md` já estão em `75990095…`. Até T1421 (rebuild AWX `.81`) +
T1422 (nova versão no DB), o gate de alinhamento pode reportar `awx_drift` — isso é
o gate funcionando.

## Pré-condições

1. Tip Git com YAMLs corrigidos e `hash_playbooks.sh --check` **OK**.
2. T1421: imagem/container AWX lab `.81` embute os mesmos SHA tip (sem `-v`/prune).
3. Papel `admin_plataforma` + `automation.catalog.publish` no par org/ambiente lab.
4. **Não** sobrescrever `content_hash` da linha ativa antiga (ADR-0034 / Corte B).

## Passos T1422 (Integrator — deliberado)

> Este runbook **não** executa SQL nem chama a API. Não há script de seed sem
> segredo que escreva o catálogo Forti address neste repositório; o Integrator
> usa UI/API lab ou SQL owner **na VM lab**, com evidência sanitizada.

1. Conferir disco:
   ```bash
   cd deploy/compose/awx-lab/playbooks && ./hash_playbooks.sh --check
   ```
2. Inserir **nova versão** de cada slug afetado (`lab-fortios-address-object`,
   `lab-fortios-address-object-rollback`, `lab-fortios-address-object-hw`,
   `lab-fortios-address-object-hw-rollback`):
   - `version = N+1`, `active = true`, `lab_only = true`,
     `command_class = address_object`, `platforms = {fortios}`,
     `content_hash = <sha tip acima>`, `homologation_status` via rota abaixo.
   - Desativar (`active = false`) a versão anterior que carrega `80c43bfa…`
     (ou hash divergente) — **não** `UPDATE` in-place do hash publicado.
3. `POST /api/automacao/catalogo/playbooks/{id}/homologar` com o `content_hash`
   tip (SHA-256 64 hex) em cada **nova** linha.
4. Confirmar alinhamento (`…/alinhamento`) → `hash_matches` / sem `awx_drift`.
5. Stub sanitizado em `docs/ops/evidence/` (hashes prefixados, sem token/IP bancada).

## Fronteiras (não misturar)

| Classe / device | Papel |
|-----------------|--------|
| `simulador_fortios_policy` + `lab_fortios_fw_policy.yml` | Policy sim legado — **≠** address_object |
| `lab_fortios_address_object` + sim HTTP:8480 | F2 sim address |
| `lab_fortios_address_object` + slug `*-hw` | F2 HW catálogo (launch ainda exige sessão) |
| `iosxe-ro-lab` | F1 CML · **F2_UNSUPPORTED_ON_IOL** |
| `iosxe-l2-cand-lab` | **único** alvo F2 CML VLAN (`lab_cml_iosxe_vlan`) |
| SC-134 / RouterOS | Sessão e hashes distintos |

## Fora deste runbook

Rebuild AWX (T1421), reseed RO, SoD executor, allowlist live, sessão SC-FTG-W,
launch/mutação `.86`, merge/push.
