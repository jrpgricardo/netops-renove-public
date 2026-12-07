# Conectores simulados

Um serviço que responde de sete formas diferentes, uma por estado de FR-029.

**Por que existe**: os sete estados precisam ser produzidos por um serviço que se comporta assim.
Produzi-los por injeção de erro no código da verificação provaria o `if`, não o comportamento diante
do serviço — e é justamente o comportamento do serviço real que a classificação precisa acertar.

| Caminho | Estado que produz | Como |
|---|---|---|
| `/ok` | `disponivel` | autentica e responde no formato esperado |
| `/401` | `falha_autenticacao` | recusa a credencial; o corpo carrega ruído de propósito |
| `/403` | `autorizacao_insuficiente` | aceita a identidade, nega a permissão |
| `/lixo` | `resposta_invalida` | responde HTML onde se espera JSON |
| `/antigo` | `resposta_invalida` | formato certo, versão que não se atende |
| `/lento` | `tempo_limite` | demora 8 s, acima do limite de 5 s |
| — | `indisponivel` | não subir o simulado, ou apontar para porta fechada |
| — | `erro_tls` | subir com `--tls` usando certificado expirado ou de outra CA |

O corpo do `/401` inclui o cabeçalho de autenticação recebido e um caminho de sistema de arquivos.
**É intencional**: é exatamente o tipo de conteúdo que a sanitização precisa remover antes de o texto
deixar o worker (SR-016). Um simulado que respondesse limpo não exercitaria nada.
