# Runbook — trilha de auditoria indisponível

**Quando usar**: alerta de componente `trilha`, ou a tela de saúde marcando
`[INDISPONÍVEL]` na linha da trilha de auditoria.

**O que está acontecendo enquanto você lê isto**: com a falha fechada (FR-021,
SR-006), **operações críticas estão sendo recusadas**. Isso é o desenho
funcionando, não um segundo defeito. A plataforma prefere recusar a executar sem
registro.

---

## O que NÃO fazer

Antes de qualquer diagnóstico, porque é o erro que custa mais caro:

- **Não desligue a falha fechada.** Não existe variável para isso, e não se deve
  criar uma sob pressão. Uma operação crítica que tem sucesso sem registro
  possível é exatamente o que a trilha existe para impedir — e o dano é
  irreversível: o registro que não foi feito não pode ser feito depois.
- **Não apague nem edite linhas da trilha** para "liberar espaço". Ela é
  somente-adição por decisão (FR-014), e nenhum papel da aplicação tem `UPDATE`
  ou `DELETE`. Se o disco for a causa, o caminho é a rotina de retenção
  (`db/maintenance/discard_expired.sql`), que registra o que descartou.
- **Não conceda `BYPASSRLS` nem superusuário à aplicação** para "destravar". O
  papel `netops_app` não os tem por construção (0018), e devolvê-los troca uma
  indisponibilidade temporária por uma brecha permanente.
- **Não reinicie o banco antes de olhar.** Metade das causas abaixo sobrevive ao
  reinício, e o reinício apaga a evidência da outra metade.

---

## Diagnóstico — três estados que se parecem e pedem ações diferentes

A tela de saúde os separa de propósito. Confundi-los manda você para o lugar
errado.

### 1. Tempo / NTP

**Sintoma**: linha `Tempo (NTP)` em `[DERIVA]` ou `[DERIVA CRÍTICA]`; o worker
recusa claims com `expirada` ou `ainda_nao_valida`; o mTLS reclama de
"certificado ainda não válido" num certificado que você acabou de emitir.

**Por que é confundido com certificado**: com mTLS, relógio adiantado produz
exatamente a mensagem de certificado inválido. Quem for renovar o certificado vai
gastar a madrugada e voltar ao mesmo lugar.

```bash
timedatectl status                      # no host
docker compose exec web date -u         # e nos dois contêineres
docker compose exec worker date -u
```

**Ação**: corrigir a sincronização de tempo do host. A tolerância é ±60 s
(ADR-0012), e NTP sincronizado é pré-requisito de instalação.

### 2. Certificado

**Sintoma**: `[INDISPONÍVEL]` no worker, com o canal recusado no handshake; a
sondagem da trilha continua `[OK]`.

```bash
./deploy/compose/pki/issue.sh verify     # valida cada folha contra a CA
openssl x509 -in deploy/compose/pki/worker.crt -noout -enddate
```

**Ação**: rotacionar a folha vencida (`issue.sh rotate`) e reiniciar o serviço
afetado. A CA é preservada; a identidade em `service_identity` **não** muda com a
rotação da folha, mas a **impressão** muda — registre a nova
(`db/admin/service_identity.sql`, ação `rotacionar`) ou a fronteira passará a
recusar com `impressao_divergente`.

### 3. Capacidade de gravar

**Sintoma**: linha `Trilha de auditoria` em `[INDISPONÍVEL]` com `Banco de dados`
respondendo. É o caso que um `ping` não pega: a conexão está viva e a escrita não
acontece.

Três causas, em ordem de frequência:

```bash
# disco cheio
df -h; docker compose exec postgres df -h /var/lib/postgresql/data

# réplica ou banco em somente-leitura
docker compose exec postgres psql -U netops_boot -d netops -c "show transaction_read_only"

# privilégio revogado
docker compose exec postgres psql -U netops_boot -d netops -c \
  "select has_table_privilege('netops_app','audit_log','INSERT')"
```

**Ação**: liberar espaço pela rotina de retenção, sair do modo somente-leitura ou
devolver o `INSERT` a `netops_app`. A sondagem confirma sozinha quando voltar —
ela escreve e reverte a cada 30 s.

---

## Contenção

Enquanto a causa não é resolvida:

1. **Não force operações.** As recusas estão corretas e são reversíveis; um
   registro perdido não é.
2. **Verifique a fila do worker.** Ele retém eventos localmente (10.000 eventos
   ou 100 MB) e **falha fechada** no limite, sem descartar. Aos 80% ele alerta.
   ```bash
   docker compose exec worker python -c \
     "from netops_worker.ingest.queue import FilaDuravel; \
      print(FilaDuravel('/var/lib/netops/fila.db').ocupacao())"
   ```
   Se a fila encher antes de a trilha voltar, o worker passa a recusar eventos
   novos — e isso é preferível a descartá-los.
3. **Não destrua o contêiner do worker.** A fila vive no disco dele; destruí-lo
   com eventos retidos perde o que ainda não chegou à trilha
   (`deploy/compose/maintenance/RECOVERY.md`).

---

## Restabelecimento

1. Confirme pela tela de saúde que `Trilha de auditoria` voltou a `[OK]`.
2. **A drenagem acontece sozinha.** O agendador (`alert_drain`, ADR-0015) roda a
   cada ~30 s e leva à trilha os alertas emitidos durante a queda.
3. **Confira a lacuna.** Os eventos drenados carregam `gap_from`, `gap_to` e
   `gap_seconds` — o intervalo em que a trilha esteve fora. Na tela de alertas,
   os pendentes aparecem marcados como `[LACUNA]`.

```sql
-- O que foi drenado, e o buraco que cada um declara
SELECT occurred_at,
       params_masked->>'component'   AS componente,
       params_masked->>'gap_seconds' AS segundos_sem_trilha
  FROM audit_log
 WHERE action = 'alert.raised'
 ORDER BY occurred_at DESC
 LIMIT 20;
```

4. **Se sobrar alerta com `audit_pending`**, o agendador não está rodando.
   ```sql
   SELECT name, next_run_at, locked_by, consecutive_failures, last_error_kind
     FROM scheduled_job;
   ```
   `consecutive_failures` crescendo indica que o ciclo falha; `locked_by` preso a
   uma instância que já morreu se resolve sozinho quando o lease vence (120 s).

---

## O que fica registrado, e por quê

A lacuna é **declarada**, não escondida. Uma trilha sem buraco aparente, mas com
buraco real, é pior que uma lacuna visível: quem investiga confia na continuidade
e conclui que nada houve. Ao fechar o incidente, o período em que a trilha esteve
fora está descrito nos próprios eventos drenados — use-o no relato.
