# F2 CML IOS-XE — pré-check RO factual VLAN 3101 (2026-09-22)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-22T05:05Z |
| agente | C — pré-check RO |
| gate_contexto | **SC-CML-IOSXE-W** prep (pré-check factual; **sem** escrita) |
| resultado | **PRECHECK_PASS** |
| vlan_id_alvo | **3101** |
| vlan_faixa_lab | **3100–3110** (3101 ∈ faixa) |
| target_hostname | `iosxe-ro` (prompt observado) |
| device_name | `iosxe-ro-lab` |
| credential_alias_ro | `cml-iosxe-lab-ro` (**apenas** RO; ≠ WRITE) |
| auth_method | `ssh_password` · status `ativa` · vault_version `3` (metadata) |
| hi_db | **confirmed** (`known_host_fingerprint` presente) |
| hi_live | **HI_MATCH** (SHA-256 pin ↔ handshake; FP completo **não** versionado) |
| validation_state | `validated` |
| mgmt_sanitized | `172.20.x.x` (prefixo lab Day-0; IP completo **não** publicado) |
| vm_netops | `lab-a` (`.82`) |
| lab_vm | `netops-cml-free` (`.85`) — só alcance ao nó |
| allowlist_ro | apply temp → **removed** · `cleanup_confirmed=sim` |
| tags_finais | `netops-cml-iosxe-r:*=0` · WRITE/SC-134 **não** tocados |
| mutation_observed | **não** (só leitura; zero `configure`) |

## Declaração

```text
Autorizadas: .82 · .81 (path não necessário neste pré-check) · .85 (só iosxe-ro)
Proibidas: produção · Internet · .86 · RB5009 · kv get no chat · colar senha
```

## Sequência

1. Metadata PG: device `iosxe-ro-lab` · plataforma `cisco`/`ios-xe` · HI confirmada · alias RO ativa.
2. Allowlist RO temp `.82`: `sc-cml-iosxe-r-allowlist.sh` prepare+apply · tags `netops-cml-iosxe-r:*` · `/32` TCP 22 · trap `EXIT/INT/TERM`.
3. Segredo: resolução via OpenBao **em memória** (token Compose web → campo `password`) · **sem** log/stdout de valor · alias **somente** `cml-iosxe-lab-ro`.
4. HI live: worker/paramiko · pin match.
5. SSH RO interativo (nó rejeita SSH remote-command / autocommand):
   - `show vlan id 3101` / `show vlan` → **CLI ausente** neste IOL-XE (`Unrecognized` / `Invalid input`) em priv 1.
   - `enable` → `% No password set` · permanece priv **1** (esperado para RO sem enable secret).
   - Equivalente RO: `show ip interface brief` → interfaces `Ethernet0/0`–`0/3` apenas · **nenhuma** `Vlan*` · token **3101** **ausente**.
6. Cleanup allowlist: `remove` · status tags **0** · `session_dir=absent`.
7. Path `.81` allowlist: **não** aplicado (SSH RO originou em `.82`/worker; AWX WRITE fora deste passo).

## Critérios

| Critério | Estado |
|----------|--------|
| VLAN 3101 ausente (inventário RO) | **PASS** — sem SVI/`Vlan3101` · sem token 3101 |
| Faixa 3100–3110 | **PASS** — alvo 3101 |
| Target `iosxe-ro` | **PASS** — prompt `iosxe-ro>` |
| HI ok | **PASS** — DB + live match |
| Alias RO exclusivo | **PASS** — `cml-iosxe-lab-ro` |
| Zero mutação | **PASS** |
| Allowlist residual 0 | **PASS** |

## Risco para F2 (não bloqueia este pré-check)

O playbook HW `lab_cml_iosxe_vlan.yml` usa `show vlan id` / `vlan <id>`. Neste nó lab, a família `show vlan*` **não existe** no feature set observado (IOL-XE L3). Escrita F2 pode exigir Day-0 de feature/imagem ou ajuste de playbook — **fora** do escopo deste pré-check de ausência.

## Proibido neste arquivo

Senha, token, PEM, FP SSH completo, IP de gestão completo, dump de config, `.env`, JWT.
