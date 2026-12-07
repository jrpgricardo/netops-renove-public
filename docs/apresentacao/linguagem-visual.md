# Linguagem visual NetOps — meta de produto

**Status**: decisão de produto (PM Ricardo) · material de referência, não captura do app em desenvolvimento  
**Referência visual**: `docs/apresentacao/imagens/` · galeria `netops-galeria-telas.pdf`  
**Regra Cursor**: `.cursor/rules/netops-ui-galeria.mdc`

## Decisão

Quando o MVP funcional estiver pronto para revisão de layout, o app deve **parecer as ilustrações da galeria** — mesma linguagem visual e composição. O console utilitário atual (tabelas mínimas, markup enxuto) é aceitável como intermediário de engenharia; **não** é o alvo final de UX.

## O que “igual às imagens” significa

| Elemento | Meta |
| --- | --- |
| Tema | Escuro operacional, acento esmeralda |
| Shell | Nav superior + escopo org/ambiente + conteúdo em coluna |
| Densidade | Painéis, KPI, cards, preview — densidade de NOC |
| Idioma | Português do Brasil |
| Acessibilidade | Rótulo textual além da cor; foco visível |
| Segurança na UI | Sem segredos; Copiloto não executa escrita; quatro olhos na automação |

## Mapa tela → ilustração

| Rota / fluxo | Arquivo |
| --- | --- |
| Login | `netops-login.png` |
| Escopo | layout omitido neste snapshot público (identificava um cliente) |
| Sem escopo | `netops-sem-escopo.png` |
| Painel | layout omitido neste snapshot público (identificava um cliente) |
| Ambientes | `netops-ambientes.png` |
| Dispositivos | layout omitido neste snapshot público (identificava um cliente) |
| Perfil dispositivo | `netops-dispositivo-perfil.png` |
| Conectores | `netops-conectores.png` |
| Saúde | `netops-saude.png` |
| Alertas | `netops-alertas.png` |
| Centro operacional | `netops-alertas-timeline.png` |
| Automação lista | `netops-automacao-lista.png` |
| Preview / plano | `netops-automacao.png` |
| Aprovação | `netops-aprovacao.png` |
| Batfish | `netops-batfish.png` |
| Execução | `netops-execucao.png` |
| Diff | `netops-config-diff.png` |
| Auditoria | layout omitido neste snapshot público (o arquivo trazia domínio e IP de cliente) |
| Credenciais | `netops-credenciais.png` |
| Destinos autorizados | slide HTML em `netops-galeria-telas.html` (B-051; PNG opcional depois) |
| Usuários | `netops-usuarios.png` |
| Copiloto | layout omitido neste snapshot público (identificava um cliente) |
| Arquitetura | `netops-arquitetura.png` |

## Comando para colar numa conversa futura

```text
Aplique a linguagem visual da galeria NetOps.

Leia docs/apresentacao/linguagem-visual.md e .cursor/rules/netops-ui-galeria.mdc.
Use docs/apresentacao/imagens/ e netops-galeria-telas.pdf como referência.
Meta: o app em apps/web deve ficar visualmente igual às ilustrações (escuro, esmeralda, painéis, PT-BR).
Não alterar RBAC, RLS, auditoria, contratos nem segredos. Não ligar VM. Não commit sem eu pedir.
Comece por: [shell | painel | dispositivos | automacao | copiloto | todas as rotas].
```

## O que não muda

Constitution, `CLAUDE.md`, ADRs, contratos, matriz RBAC, fail-closed de auditoria e ausência de caminho geral de leitura de segredo.
