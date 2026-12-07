# ADR-0019 — Resolução de segredo para validação de dispositivo

**Status**: Aceita · **Data**: 2026-08-31 · **Escopo**: Incremento 2
**Origem**: plano aprovado do Incremento 2, 2026-08-31; mesma família de ADR-0016 (1B)

## Contexto

A validação de conectividade de dispositivo exige autenticar no equipamento do cliente — SSH com senha
ou chave, ou token HTTPS — e distinguir falha de autenticação de indisponibilidade (FR-013, SC-002).

O 1A.1 fixou que a aplicação **não tem caminho de leitura de valor de segredo**, exceto onde uma ADR
nomeada autoriza. A ADR-0016 abriu **um** caminho para verificação de conector. O Incremento 2 precisa
de outro, igualmente estreito, para validação de dispositivo.

O worker continua sem alcançar o OpenBao (ADR-0010). A opção de devolver token ao worker permanece
rejeitada.

## Decisão

Adotar o **mesmo padrão da ADR-0016**, com caminho **separado** e guardas próprios:

- **`lib/devices/secret-bridge.ts`** — único módulo autorizado a resolver valor para validação de
  dispositivo. Nenhum outro import; teste de varredura reprova segundo chamador.
- A aplicação resolve na versão **exata** pedida (`vault_version`); versão inexistente recusa com
  categoria própria — nunca cai silenciosamente para a corrente (FR-010).
- O valor viaja **somente** ao worker pelo canal mTLS interno, usado na conexão e **descartado
  imediatamente** — nunca em log, resposta, trilha, fila, banco, arquivo ou métrica.

### Os sete guardas — nesta ordem, todos antes de resolver

1. **RBAC** — o chamador tem `device.validate`.
2. **Tenant** — o dispositivo pertence à organização ativa.
3. **Ambiente** — pertence ao ambiente ativo.
4. **Dispositivo** — existe, não arquivado, com credencial vinculada.
5. **Credencial** — referenciada, **do mesmo ambiente**, `ativa`, versão pedida existe no cofre.
6. **Allowlist por ambiente** — endereço declarado coberto (`authorized_destination`).
7. **Allowlist de instalação/host** — camada estática existente (ADR-0018 / `CONNECTOR_ALLOWLIST` evolui
   para destinos de equipamento conforme ADR-0020).

Falhar qualquer guarda **impede a leitura**.

### O que esta decisão NÃO autoriza

- Segundo chamador além de conector (0016) e dispositivo (0019).
- Leitura para exportação, tela, relatório ou assistente de IA.
- Worker acessar cofre ou banco.
- Persistência ou cache do valor resolvido.

## Por que caminho separado e não generalizar `secret-bridge.ts` de conectores

Unificar num módulo só facilitaria import acidental e misturaria guardas de domínios diferentes
(`connector.check` vs `device.validate`, allowlist de URL HTTPS vs endereço de gerenciamento
multiprotocolo). Dois arquivos, duas varreduras, dois testes de ausência de segundo chamador.

## Consequências

- Emenda à Constitution (Princípio I): segunda exceção nomeada, com os sete guardas.
- Evento de auditoria `device.secret_access` sanitizado em **toda** invocação.
- Teste de contrato: nenhuma rota pública transporta valor de segredo.
