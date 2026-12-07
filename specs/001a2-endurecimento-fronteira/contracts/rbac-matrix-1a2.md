# Matriz de Permissão — extensão do Incremento 1A.2

**Feature**: Endurecimento e Fronteira de Execução · **Data**: 2026-08-27
**Estende**: [`rbac-matrix.md` do 1A.1](../../001a1-fundacao-operacional-minima/contracts/rbac-matrix.md)

Este documento **acrescenta** linhas à matriz do 1A.1. Nada aqui revoga ou afrouxa o que lá está: as
regras de negação por padrão (FR-009), escopo por par organização e ambiente (FR-008), e negativa
registrada e cega (SR-011) valem integralmente para cada linha abaixo.

**Por que existe**: a análise do 1A.2 encontrou cinco rotas planejadas sem célula correspondente na
matriz. Rota publicada sem célula é rota morta — o RBAC nega por padrão, e a funcionalidade nasce
inalcançável sem que ninguém entenda por quê. Esta extensão fecha isso antes da implementação.

Legenda: `✔` permitido · `—` negado

| Ação | Admin. Plataforma | Gestor | Engenheiro | Analista NOC | Leitor |
|---|:---:|:---:|:---:|:---:|:---:|
| **Fronteira e preflight** | | | | | |
| `preflight.run` — verifica aptidão sem ler segredo (FR-035) | ✔ | — | ✔ | — | — |
| **Retenção por tipo** | | | | | |
| `retention.read` — prazos por tipo de dado (estende a linha do 1A.1) | ✔ | ✔ | ✔ | — | — |
| `retention.update` — sobrescrita por tipo; **nunca encurta** (FR-017, SR-009) | ✔ | — | — | — | — |
| **Alertas** | | | | | |
| `alert.read` — lista alertas e estado de entrega do escopo ativo | ✔ | ✔ | ✔ | ✔ | — |
| `alert.acknowledge` — marca como reconhecido | ✔ | ✔ | ✔ | ✔ | — |
| `alert.resolve` — marca como resolvido | ✔ | ✔ | ✔ | — | — |
| `webhook.manage` — cria, edita e desativa destino de alerta | ✔ | — | — | — | — |
| **Janela de manutenção** | | | | | |
| `maintenance.read` — consulta janelas declaradas do escopo ativo | ✔ | ✔ | ✔ | — | — |
| `maintenance.declare` — declara, altera e exclui janela; **exclui indisponibilidade da métrica** | ✔ | — | — | — | — |
| **Saúde e tempo** | | | | | |
| `health.read` — passa a cobrir os quatro componentes e o estado de tempo/NTP | ✔ | ✔ | ✔ | ✔ | — |
| **Ingestão** | | | | | |
| `audit.ingest` — **não é permissão de usuário**: identidade de serviço, não perfil | — | — | — | — | — |

## Decisões que a tabela sozinha não expressa

0. **`maintenance.read` e `maintenance.declare` são SEPARADAS.** Declarar janela de manutenção
   **apaga indisponibilidade da métrica** — é poder sobre o número que mede a própria plataforma.
   Quem lê a disponibilidade precisa ver o que a explica, senão vê 99,9% sem poder descobrir por
   quê; mas ver a explicação não é poder escrevê-la. Por isso a leitura acompanha `retention.read` e
   `health.read` (Admin., Gestor, Engenheiro) e a escrita fica com `admin_plataforma` sozinho, como
   `retention.update` e `webhook.manage`. **Nenhum papel de leitura declara, altera ou exclui.**

   O Analista NOC fica de fora da leitura de propósito: ele vê alertas e saúde, que é o que a
   operação dele exige. Janela de manutenção é decisão de planejamento, e o painel dele não fica
   melhor por carregá-la.

1. **`webhook.manage` é permissão própria, e não `org.update`.** A primeira redação das tarefas punha
   a configuração de destino sob `org.update`. São riscos diferentes: `org.update` muda políticas de
   retenção e o fuso da organização; `webhook.manage` aponta **para onde a plataforma inicia conexão de
   saída**. Quem precisa corrigir o fuso não deveria, por isso, ganhar a capacidade de redirecionar
   alertas para um host de sua escolha — isso é exfiltração com outro nome. Ficam separadas, ainda que
   hoje só o `admin_plataforma` tenha as duas.

2. **`audit.ingest` não tem coluna de perfil.** A ingestão não é acessada por usuário: ela é a fronteira
   entre dois processos, autorizada por **identidade de serviço** (`service_identity.authorized_actions`),
   verificada pela aplicação contra o certificado apresentado (ADR-0010). A linha existe aqui, negada
   para todos os perfis, para que o teste confirme que nenhum caminho de usuário a alcança.

3. **`alert.resolve` é mais estreito que `alert.acknowledge`.** Reconhecer diz "estou vendo";
   resolver diz "acabou". A segunda afirmação encerra a contagem de indisponibilidade que alimenta
   FR-041 e SC-012, e por isso não é do Analista NOC. Reconhecer, sim — é justamente quem está de
   plantão.

4. **`retention.update` nunca encurta, mesmo para quem a tem.** A permissão autoriza a sobrescrita;
   a invariante do banco decide o resultado. Prevalece sempre o prazo mais longo aplicável (FR-017), e
   nenhum perfil contorna isso — retenção não é meio de contornar imutabilidade (SR-009).

5. **`preflight.run` para o Engenheiro, não para o Gestor.** Espelha `credential.create` e
   `credential.rotate` do 1A.1: quem cria e rotaciona credencial é quem precisa saber se ela está apta.
   O Gestor administra pessoas e lê a trilha; não opera credencial.

6. **A claim interna não é uma permissão.** O que a aplicação assina e envia ao worker (ADR-0010)
   carrega `authorized_actions` da identidade de serviço, não perfil de usuário. Um usuário com
   `preflight.run` faz a aplicação consultar o cofre; ele não obtém, com isso, qualquer capacidade
   sobre a fronteira — nem alcança o worker, que desde 2026-08-27 não participa do preflight.

## Nota para o gate de paridade (T114)

Duas células desta tabela **não** têm rota nova em `product-api-v1-1a2.yaml`, e isso é correto:

- **`retention.read`** já é servida por `GET /api/retention-policies`, publicada no contrato do 1A.1.
  A linha aparece aqui porque o **escopo** da leitura mudou — passa a cobrir os prazos por tipo —, não
  porque exista rota nova.
- **`health.read`** idem: a rota existe desde o 1A.1 e apenas ganha componentes.

O verificador deve procurar a rota nos **dois** contratos antes de acusar célula órfã. Uma célula sem
rota em contrato nenhum continua sendo defeito — é permissão que ninguém pode exercer.

## Ações que continuam não existindo

`credential.reveal`, `audit.update`, `audit.delete` e `audit.discard` permanecem sem rota, verbo ou
caminho de código, como no 1A.1. Este incremento **não** as cria, e a extensão da superfície — worker,
webhook, alertas — não abre nenhuma porta lateral para elas:

- o worker não tem leitura de valor de segredo, nem no cliente do cofre nem no contrato (SR-008);
- o payload de webhook carrega metadado de alerta, e passa pela mesma lista de permissão por ação que
  a trilha usa — o que não couber na lista não é enviado;
- o expurgo por retenção continua fora da aplicação, sob papel separado.
