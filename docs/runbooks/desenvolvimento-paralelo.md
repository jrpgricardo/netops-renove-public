# Runbook — desenvolvimento paralelo (duas trilhas)

Duas VMs de desenvolvimento no Proxmox permitem trabalho **em paralelo** sem
partilhar o mesmo working tree. Cada trilha tem pasta, branch e módulo próprios,
sempre a partir de `main`.

| Trilha | Hostname | IP | Pasta | Snapshot toolchain |
|--------|----------|----|-------|--------------------|
| A (principal) | `lab-a` | `10.0.2.82` | `/opt/netops/app` | `dev-a-toolchain-ready` |
| B (segunda) | `lab-b` | `10.0.2.83` | `/opt/netops/app-b` | `dev-b-toolchain-ready` |

Acesso: `ssh ubuntu@10.0.2.8x` por chave SSH. **Não** versionar `.env`, tokens
nem chaves destas VMs.

## VM lab-b

- **IP:** `10.0.2.83`
- **Pasta:** `/opt/netops/app-b`
- **Uso:** módulo independente em paralelo (segunda trilha).
- **Exemplo de branch:** `feature/topologia-rede`

## Regra de isolamento

Não usar `lab-a` e `lab-b` para a **mesma branch** ou o **mesmo
módulo**. Cada VM deve trabalhar em branch própria, partindo de `main`.

Isto evita conflito de working tree, drift de `node_modules`/venv e merges
acidentais entre agentes ou sessões Cursor distintas.

## Como iniciar (trilha B)

1. Abrir **nova janela** do Cursor (não reutilizar a sessão da trilha A).
2. Conectar via SSH em `ubuntu@10.0.2.83`.
3. Abrir `/opt/netops/app-b`.
4. Enviar ao Cursor:

```text
Crie uma branch nova a partir de main para o módulo [NOME].
Não altere main nem outras branches.
```

Substitua `[NOME]` pelo módulo da trilha B (ex.: topologia de rede). A branch
deve ser exclusiva desta VM (ex.: `feature/topologia-rede`).

## Referência rápida — trilha A

Para o ambiente principal: `ubuntu@10.0.2.82` e `/opt/netops/app`, com a
mesma regra de isolamento (branch e módulo distintos da trilha B).
