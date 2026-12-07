# Instalação por Docker Compose

Quatro serviços, dois runtimes: aplicação (Node), PostgreSQL, OpenBao e **worker** (Python).

## Ordem de instalação

A ordem importa, e cada passo existe porque pular o anterior produz uma falha difícil de ler.

```bash
# 1. PKI interna — ANTES de subir. Nenhum contêiner emite a própria identidade.
./pki/issue.sh

# 2. Redes, sem iniciar os serviços: a política de firewall precisa que as
#    bridges existam para casar com elas.
docker compose -f docker-compose.yml up --no-start

# 3. Motor Transit e chave de assinatura da claim interna (T121), com as
#    chaves PÚBLICAS materializadas para o worker montar. A privada nunca sai
#    do cofre — o script confirma que a exportação é recusada.
BAO_ADDR=... BAO_TOKEN=<admin> ./openbao/bootstrap-transit.sh ./claim-keys

# 4. Política de isolamento do host (Linux com nftables). Falha fechada:
#    se não aplicar ou não validar, NÃO suba a instalação.
sudo ../host-firewall/apply.sh

# 5. Suba
docker compose -f docker-compose.yml up -d

# 6. Prove o isolamento — por nome E por IP
../host-firewall/tests/test_isolation.sh

# 7. Prove a fronteira mTLS entre a aplicação e o worker, ponta a ponta.
#    Doze casos, contêineres reais: handshake, identidade tomada do socket,
#    certificado ausente, CA estranha, identidade não registrada, cabeçalho
#    forjado e claim válida/adulterada/ausente. Precisa de sudo sem senha para
#    ler pki/ca.key — é a CA que assina o certificado do intruso.
./tests/test_mtls_e2e.sh
```

O passo 7 não é opcional nem redundante com a suíte de integração. Aquela prova o que a **rota** faz
depois de identificada; esta prova o **canal**, que é onde a fronteira está. Se o handshake aceitasse
qualquer certificado, a suíte de integração continuaria verde — foi assim que três defeitos de
fronteira sobreviveram até 2026-08-29.

## Pré-requisitos da instalação

Dois passos que não são opcionais e cujo esquecimento produz falha **silenciosa** — o produto sobe,
parece saudável, e recusa tudo por um motivo que a mensagem não conta.

### 1. NTP sincronizado (T175, ADR-0012)

A fronteira entre a aplicação e o worker valida a claim interna com tolerância de **±60 segundos**.
Os dois lados precisam concordar sobre que horas são.

```bash
timedatectl status          # 'System clock synchronized: yes'
```

**O que acontece sem NTP**, e por que é difícil de diagnosticar: com mTLS, um relógio adiantado
produz `certificate is not yet valid` — a mesma mensagem de um certificado emitido para o futuro.
Quem for renovar o certificado gasta a madrugada e volta ao mesmo lugar. Por isso a superfície de
saúde reporta **tempo/NTP como estado próprio**, separado de falha de certificado: as duas causas
pedem ações diferentes, e apresentá-las igual manda o operador para o lado errado.

Deriva acima de 60 s aparece como `[DERIVA]`; acima de 120 s, `[DERIVA CRÍTICA]` — e nesse ponto
claims legítimas já estão sendo recusadas.

### 2. Registro da identidade de serviço (T176, FR-033)

**Emitir o certificado e registrar a identidade são dois atos.** `pki/issue.sh` faz o primeiro; sem o
segundo, a fronteira recusa **tudo** — corretamente, e sem que ninguém entenda por quê. A aplicação
tem apenas `SELECT` em `service_identity`: se ela pudesse inserir, poderia cadastrar a identidade que
ela mesma verifica, e a verificação deixaria de significar alguma coisa.

```bash
# Os dois valores são PÚBLICOS, extraídos do certificado — nunca a chave privada.
DN=$(openssl x509 -in pki/worker.crt -noout -subject -nameopt RFC2253 | sed 's/^subject=//')
FP=$(openssl x509 -in pki/worker.crt -noout -fingerprint -sha256 | cut -d= -f2)

psql "$OWNER_URL" \
  -v acao=registrar -v nome=worker-1 \
  -v subject_dn="$DN" -v fingerprint="$FP" \
  -v acoes='{preflight.run,audit.ingest}' \
  -f ../../db/admin/service_identity.sql
```

**O DN precisa estar em RFC 2253** — é a forma que a aplicação compara, e a comparação é literal de
propósito: comparar DN por partes convida a igualdades frouxas, e fronteira de identidade não é lugar
para "quase igual". Registrar noutro formato produz `identidade_desconhecida` num certificado válido.

**Ao ROTACIONAR a folha**, a identidade permanece e a **impressão muda**: registre a nova com
`-v acao=rotacionar`, ou a fronteira passa a recusar com `impressao_divergente`.

---

## Ambiente homologado

| Ambiente | Situação |
|---|---|
| **Linux com nftables** | **Homologado** — alvo do MVP on-premises |
| Docker Desktop (macOS/Windows) | **Apenas desenvolvimento** — sem garantia de isolamento por IP |
| OrbStack | **Apenas desenvolvimento** — mesma limitação |

Nos ambientes de desenvolvimento, a segmentação de rede do Compose separa o DNS mas **não** bloqueia o
alcance por endereço IP. Detalhes e o porquê em [`../host-firewall/README.md`](../host-firewall/README.md).

## O que o worker não tem

Por construção, e verificado por teste de ausência:

- nenhuma variável de conexão com o banco, e nenhum driver de PostgreSQL (FR-019);
- nenhum token, endereço ou variável do cofre (ADR-0010);
- nenhuma rota até banco ou cofre — garantida pela política do host, não pelo Compose;
- **nenhuma chave privada**: ele verifica a claim com a chave **pública**, montada somente leitura. A
  privada vive no Transit do OpenBao e não sai de lá (T121, [runbook de
  rotação](../../docs/runbooks/rotacao-chave-claim.md));
- `NET_ADMIN` não, root não, `cap_drop: [ALL]` e `no-new-privileges` sim.
