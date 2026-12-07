# Runbook — conector do cliente em falha

**Quando este runbook dispara:** a terceira verificação consecutiva de um mesmo conector
(Nautobot ou Oxidized) falhou (FR-045). Duas falhas não alertam de propósito: uma janela de
manutenção curta ou um reinício produzem duas falhas e se resolvem sozinhos.

O alerta traz o **estado**, e o estado diz onde olhar. Não são sinônimos, e tratá-los como
sinônimos é o erro mais caro deste runbook: já aconteceu de alguém renovar um certificado
válido porque a tela dizia apenas "fora do ar".

## O estado decide a ação

| Estado | O que aconteceu | Primeira verificação |
|---|---|---|
| `indisponivel` | Nada atendeu no endereço | O serviço está de pé? A rota entre o worker e o cliente existe? |
| `tempo_limite` | Atendeu, mas não respondeu a tempo | O serviço está sobrecarregado. `timeout_ms` do conector é adequado? |
| `erro_tls` | **O certificado do conector não validou** | Vencido, cadeia incompleta ou nome divergente. **Não é indisponibilidade** — o serviço pode estar perfeito |
| `falha_autenticacao` | A credencial não foi aceita | Rotacionar a credencial. Ela expirou ou foi revogada do lado do cliente |
| `autorizacao_insuficiente` | A credencial **vale**, mas não alcança | Ajustar o perfil do lado do cliente. **Não rotacione** — a credencial está boa |
| `resposta_invalida` | Respondeu algo que não é o serviço esperado | Endereço apontado para o lugar errado, portal de login no caminho, ou versão anterior à mínima |
| `disponivel` | Verificação boa | O alerta encerra sozinho na próxima verificação |

## O que este alerta NÃO significa

- **Não significa que a plataforma está fora.** O conector é do cliente; o painel de saúde
  separa os dois de propósito. Consulte `/saude` para a plataforma.
- **Não significa perda de dado.** Este incremento é somente leitura: nenhuma sincronização,
  importação ou backup existe ainda, e a verificação não escreve nada no sistema do cliente.

## Encerramento

O alerta resolve na **primeira verificação boa** — o contador de falhas consecutivas zera junto.
Não há botão de "silenciar": um alerta que se cala sem o problema sumir é o que ensina a ignorar
o próximo.

## O que nunca aparece aqui

O erro é sanitizado no worker, antes de sair do processo (SR-016). Se você precisa do corpo bruto
da resposta para diagnosticar, ele **não existe** em lugar nenhum da plataforma — obtenha-o do
lado do cliente, com quem opera o sistema. Guardá-lo aqui traria token e cabeçalho de autenticação
junto.
