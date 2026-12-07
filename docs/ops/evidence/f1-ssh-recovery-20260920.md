# Evidência — recuperação SSH BatchMode .80 / .81 (F1)

| Campo | Valor |
|-------|--------|
| data_utc | 2026-09-20T20:36:46Z |
| origem | lab-a (`.82`) |
| alvos | netops-integration (`.80`), netops-e2e-lab (`.81`) |
| inventário | `docs/runbooks/topologia-vms-netops.md` |
| resultado | **pass** (BatchMode restaurado; sem alteração remota) |

## Declaração de VMs

- VMs autorizadas: `lab-a` (`.82`), `netops-integration` (`.80`), `netops-e2e-lab` (`.81`) — labs sob Autonomia de Laboratório
- VMs proibidas: produção / hosts não declarados

## Causa

`ssh ubuntu@<IP>` em BatchMode **não** batia nos `Host` aliases de `~/.ssh/config` (`netops-integration` / `netops-e2e-lab`). O cliente tentava apenas `id_*` padrão (ausentes) e **não** ofertava a IdentityFile administrativa `lab-a-to-e2e-lab` → `Permission denied (publickey)`.

`authorized_keys` nas VMs alvo **já aceitavam** a pubkey lab (autenticação OK com `-i` / alias). A chave `netops_deva_deploy` é só GitHub e continua recusada nos alvos (esperado).

## Console / hipervisor

| Canal | Estado em `.82` |
|-------|------------------|
| `virsh` | ausente |
| `qm` / Proxmox (`/etc/pve`) | ausente |
| libvirtd | inativo |

**Sem console admin** nesta VM. Correção remota de `authorized_keys`/`sshd` **não** foi necessária nem tentada.

## Correção aplicada (somente cliente `.82`)

Incluir o IP oficial da topologia no padrão `Host` de cada alias lab em `~/.ssh/config`, mantendo a mesma `IdentityFile` / `IdentitiesOnly yes`. Assim `ssh ubuntu@10.0.2.8x` e `ssh netops-*` usam a chave administrativa.

Backup local do config (fora do git): `~/.ssh/config.bak.netops.*`.

## Validação

| Alvo | Método | Hostname | BatchMode |
|------|--------|----------|-----------|
| `.80` | alias `netops-integration` | `netops-integration` | OK |
| `.81` | alias `netops-e2e-lab` | `netops-e2e-lab` | OK |
| `.80` | IP + IdentityFile lab | `netops-integration` | OK |
| `.81` | IP + IdentityFile lab | `netops-e2e-lab` | OK |
| `.80` / `.81` | IP nu pós-correção config | hostname inventário | OK |
| `.80` / `.81` | IdentityFile deploy (GitHub) isolada | — | recusada (esperado) |

Identidade de host confirmada via `known_hosts` (entradas hashed) + hostname remoto alinhado ao inventário. Fingerprints completos e conteúdo de `authorized_keys` **omitidos**.

## Não feito (de propósito)

- Sem cópia de `.env`, chave privada, certificados ou volumes entre VMs
- Sem senha / força bruta / reset de usuário / reboot / prune / `down -v`
- Sem alteração de `sshd` ou `authorized_keys` remotos
