# Runbook — dispositivo em falha de validação

**Quando este runbook dispara:** uma validação sob demanda de dispositivo terminou em
categoria distinta de `success` (FR-013, ADR-0021). A mensagem sanitizada do worker aponta
para este arquivo — ela **nunca** carrega valor, fragmento ou comprimento de credencial
(FR-014).

O veredito decide a ação. Tratar todos como "fora do ar" é o erro mais caro: já levaria a
rotacionar credencial boa, aceitar hostkey errada ou abrir allowlist sem necessidade.

## O veredito decide a ação

| Veredito | O que aconteceu | Primeira verificação |
|---|---|---|
| `target_out_of_range` | Endereço efetivo fora da faixa fixada / allowlist | Cadastro e allowlist camada 2 batem com o IP/DNS resolvido? |
| `unreachable` | Nada atendeu no caminho de rede | Equipamento ligado? Rota worker → destino? Camada 1 (firewall)? |
| `protocol_unavailable` | Porta/protocolo recusou ou fechou | Porta SSH/API correta no cadastro? Serviço escutando? |
| `tls_or_cert_error` | Certificado TLS do equipamento não validou | Vencido, cadeia incompleta ou nome divergente. **Não é inalcançável** |
| `auth_failure` | Credencial recusada | Versão no cofre correta? Conta bloqueada no equipamento? |
| `insufficient_authorization` | Autenticou, mas a leitura foi negada | Perfil no equipamento tem direito de `show`/`get` somente-leitura? **Não rotacione** |
| `method_incompatible` | Método de auth não serve à plataforma | IOS-XE não aceita `api_token` nesta fase; FortiOS API exige token |
| `credential_version_unavailable` | Versão referenciada sumiu do cofre | Rotação/revogação recente? Revincular versão vigente |
| `host_identity_untrusted` | Fingerprint divergiu do conhecido | Mudança legítima de hardware/OS? Confirmar só com `device.host_identity.confirm` — **nunca TOFU** |
| `host_identity_pending` | Primeira observação; aguarda confirmação explícita | Operador com permissão confirma em `/confirm-host-identity` |
| `timeout` | Atendeu, mas não concluiu a tempo | Equipamento sobrecarregado? `timeout_ms` adequado? |
| `interrupted` | Job interrompido (infra) | Repetir; se persistir, ver saúde Redis/worker |

## O que este resultado NÃO significa

- **Não significa escrita no equipamento.** Validação e descoberta são somente leitura.
- **Não significa que a plataforma está fora.** Consulte `/saude` para a plataforma; o
  dispositivo é do cliente.
- **Não autoriza aceitar hostkey automaticamente.** Pendência ou divergência exigem
  confirmação explícita auditada.

## Encerramento

Após corrigir a causa, dispare nova validação. Sucesso atualiza `validation_state` e a data
exibida. Divergência de descoberta **não** sobrescreve o declarado — adoção é passo separado
(`device.update` / adopt).

## O que nunca aparece aqui

Saída bruta e mensagens de erro são sanitizadas no worker antes de sair do processo.
Segredo, caminho interno e material de chave não transitam na API nem na trilha. Se precisar
do texto bruto do equipamento, obtenha-o no console do próprio dispositivo — não na NetOps.
