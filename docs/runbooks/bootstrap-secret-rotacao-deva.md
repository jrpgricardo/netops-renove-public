# Plano — rotação e remoção segura do bootstrap-secret (`lab-a`)

**Item**: B-033 · **Status**: plano somente · **Data**: 2026-09-17  
**Path típico**: `/home/ubuntu/.lab-a-bootstrap-secret`  
**Proibido nesta sessão / neste documento**: ler, exibir, copiar, mover ou apagar o arquivo
sem **confirmação humana explícita** do PM em mensagem dedicada.

---

## Objetivo

Após o segredo de admin estar guardado no cofre operacional **fora** do repositório e de
`$HOME` em arquivo solto, rotacionar a senha do administrador e remover o arquivo local.

## Pré-requisitos

1. Confirmação escrita do PM autorizando **rotação** e, em seguida, **remoção** do arquivo.
2. Operador com TTY interativo na VM `lab-a` (não agente sem TTY).
3. Stack Compose saudável (`curl http://127.0.0.1:3000/api/health`).
4. Novo segredo definido pelo operador (mín. 12 caracteres) — **nunca** colado em chat/git.
5. Cofre operacional externo pronto para receber o novo segredo **antes** de apagar o arquivo.

## Passos (quando autorizado)

1. **Backup operacional**: confirmar que o login atual ainda funciona (POST login ou UI) —
   sem registrar a senha.
2. **Rotacionar** a senha do `admin_plataforma` pelo fluxo canônico de produto (redefinição
   administrativa / procedimento vigente — ver B-001 se aplicável). Preferir TTY; sem argv.
3. Validar login com o **novo** segredo.
4. Guardar o novo segredo no cofre operacional (fora do git e fora deste path).
5. Com confirmação explícita nomeando o path: `rm` **apenas** o arquivo bootstrap-secret
   (não `rm -rf` do home). Conferir `test ! -e …`.
6. Atualizar B-033 / evidência: “arquivo removido; rotação feita em \<data\>” — **sem** valor.

## Rollback

- Se a rotação falhar antes da remoção: manter o arquivo; não apagar; diagnosticar login.
- Se o novo login falhar e o arquivo ainda existir: usar o arquivo **localmente no TTY**
  (operador) para recuperar — agentes de IA **não** devem ler o arquivo.
- Se o arquivo já foi removido e o login novo falha: recovery via
  `provision_demo_org` / RECOVERY.md sob autorização PM (pode exigir TTY).

## Confirmação humana obrigatória (modelo)

> Autorizo rotação da senha admin em `lab-a` e, após login OK com a nova senha e
> depósito no cofre operacional, a remoção de `/home/ubuntu/.lab-a-bootstrap-secret`.

Sem essa frase (ou equivalente inequívoco), **não executar**.

## Fora de escopo

nftables; OpenBao não-dev; bind `:3000` (já coberto por `127.0.0.1` no Compose); leitura do
arquivo por assistente de IA; commit do segredo.
