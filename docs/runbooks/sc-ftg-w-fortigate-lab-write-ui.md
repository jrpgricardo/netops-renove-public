# Cadastro humano · alias `fortigate-lab-write` (SC-FTG-W)

**Gate:** `SC-FTG-W` (≠ `SC-FTG-R` · ≠ F2 CML · ≠ SC-134)  
**Escopo:** laboratório FortiGate-VM apenas.  
**VM UI/cofre:** VMs Linux NetOps (tipicamente `.82`) — **nunca** na appliance `.86` (D-F-04)  
**Método:** UI NetOps → cofre. **Nunca** colar o valor do segredo em Git, chat, evidência ou ticket.  
**Estado observado (Agente B, 2026-09-25T02:27Z):** alias **ABSENT** → **`PENDING_WRITE_CREDENTIAL`**

> Este runbook **não** cria alias automaticamente, **não** inicia sessão F2, **não** faz bind WRITE, **não** autoriza I/O `.86`.

## Pré-condições

- [ ] F1 / `SC-FTG-R` verde (`fortigate-lab-ro` ativa)
- [ ] Token **API WRITE** distinto do RO já existe **offline** no Forti lab
- [ ] Operação F2 = **Address Object** (`address_object`) PREPARED
- [ ] Nenhuma sessão F2 Forti ativa
- [ ] Device **não** vinculado a credencial WRITE
- [ ] Operador com `credential.create` no org/ambiente lab

## Telas (instalação local típica)

| O quê | URL |
|-------|-----|
| Credenciais | http://127.0.0.1:3000/credenciais |
| Auditoria | http://127.0.0.1:3000/auditoria?action=credential.create |

## Passos (UI)

1. Abrir **Credenciais** no ambiente lab.
2. Criar alias exatamente: `fortigate-lab-write` (≠ `fortigate-lab-ro`).
3. Método: `api_token` — **distinto** do alias/token RO.
4. Inserir o segredo **somente** no formulário da UI (ponte cofre). Não versionar.
5. Confirmar status **ativa** e `vault_version` ≥ 1 (metadata).
6. **Não** vincular ao device de forma persistente — bind WRITE só na janela da sessão SC-FTG-W.
7. Opcional: `/auditoria?action=credential.create` — evento sem eco do token.

## SoD / sessão (após o alias existir)

| Regra | Exigência |
|-------|-----------|
| Separação RO/WRITE | Launch mutador usa **somente** WRITE; RO só pré/pós-check |
| Binding | Temporário na janela da sessão F2 Forti; fora dela device = RO |
| Sessão | Linha ativa em `automation_f2_fortios_write_session` (server-side); fail-closed sem ela |
| Overlap | Sem SC-134 WRITE · sem F2 CML · sem SC-FTG-R autenticado paralelo na janela mutadora |
| Segredo | Somente OpenBao via ponte ADR; sem `kv get` em chat/agente |

## Escopo permitido

- Somente mutação de **Address Object** lab.
- Proibido: policy, NAT, rota, interface, VDOM write, usuário, certificado.

## VDOM

- Só preencher VDOM se **confirmado** no pré-voo factual.
- Se desconhecido → N/A / omitir; não inventar.

## Pós-cadastro (metadata-only)

```text
alias=fortigate-lab-write · status=ativa · auth_method=api_token · device_link_count=0
```

- Readiness deve sair de `PENDING_WRITE_CREDENTIAL`.
- Ainda **não** executar até checklist humano de sessão + parecer `GO_REAL_SESSION`.
- `device_link_count>0` fora de sessão autorizada → desvio SoD.

## Abortos

| Condição | Ação |
|----------|------|
| Alias igual ao RO / reuso do token RO | **Abortar** |
| Segredo em texto claro fora da UI | **Abortar** e rotacionar |
| Device já em WRITE persistente | **Abortar** e restaurar RO |
| Pedido para colar token em chat/git | **Abortar** |
| UI/cofre na appliance `.86` | **Abortar** (D-F-04) |
