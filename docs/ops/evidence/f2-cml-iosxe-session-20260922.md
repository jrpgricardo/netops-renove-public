# F2 CML IOS-XE — sessão server-side (2026-09-22)

| Campo | Valor |
|-------|--------|
| tip | `6398ee6` |
| resultado | **SESSION_READY** · prova operacional **ok** · sessão **revogada** |
| tabela | `automation_f2_cml_iosxe_write_session` (≠ SC-134) |
| migração | `0052_automation_f2_cml_iosxe_write_session.sql` aplicada |
| rotas | `/api/automacao/f2-cml-iosxe-write-sessions*` · RBAC `automation.window.*` |
| device | `iosxe-ro-lab` |
| lab_class | `lab_cml_iosxe_vlan` |
| janela_prova | ~30 min · justificativa lab F2 |
| session_id_sanitized | `7e4b8357-…` |
| status_final | **revogada** · sessoes_ativas=**0** |

## Controles

- Fail-closed execute/rollback sem sessão → `f2_cml_iosxe_sessao_obrigatoria`
- Gate por `lab_class` **ou** slug HW CML
- Max janela 60 min
- Auditoria allowlist: `automation.f2_cml_iosxe_write_session.*`

## Proibido neste arquivo

Senha, token, PEM, FP completo, IP de bancada.
