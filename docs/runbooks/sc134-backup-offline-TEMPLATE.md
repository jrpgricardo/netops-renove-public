# Template — evidência de backup offline (pré SC-134)

**Uso**: preencher **antes** do 1º launch de escrita; obrigatório para D-C-07 (lab).  
**Estado (2026-09-18):** D-C-01/07 **Autorizados (lab)** pela Autonomia de Laboratório —
registrar backup na evidência (sem formulário PM repetitivo).  
**Roteiro**: `docs/runbooks/routeros-backup-offline-manual.md`  
**Checklist**: `docs/runbooks/checklist-sessao-sc-134.md` §1 (backup) · §3 pré-voo  
**ADR-0039**: backup + janela + operador(es) são guardas **independentes** de `sod_policy=lab_rbac`.

Copiar para canal interno acordado (ticket/pasta offline). **Não** versionar dump/binary no git.

---

| Campo | Valor |
|-------|--------|
| data_utc | YYYY-MM-DDTHH:MM:SSZ |
| operador | (quem gerou o backup no box) |
| método | `export` \| `backup binário` \| `outro (descrever sem segredo)` |
| local_armazenamento | ref interna (cofre físico / pasta lab) — **sem** path com senha |
| checksum_ou_tamanho | opcional (hash do arquivo offline; sem conteúdo) |
| device_label_logico | ex. `RB5009-lab` (sem IP) |
| sc134_auth_ref | ref à autorização datada (formulário arch dual-VM) |
| restauracao_testada | `sim` \| `não` \| `N/A nesta sessão` |
| contém_segredos_no_git | **sempre `não`** — dumps ficam fora do repositório |

## Confirmações (marcar só com evidência)

- [ ] Backup gerado **offline** no equipamento lab (Winbox/CLI/console), não via NetOps write.  
- [ ] Arquivo **não** anexado a PR, chat de IA ou commit.  
- [ ] RO e WRITE (quando existirem) **não** estão em texto claro neste formulário.  
- [ ] Fail-closed: sem esta evidência → **não** elevar D-C-07 / **não** launch / **não** fechar T1261.

## Proibido

IP/FQDN de gerência, usuários/senhas REST, conteúdo do `.backup`/export, `.env`, PEM.
