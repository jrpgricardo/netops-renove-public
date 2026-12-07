-- 0017 · Janela de manutenção (B-014) e estado do agendador (B-015).
--
-- As duas entidades vêm na mesma migração porque nascem do mesmo movimento — a
-- US3 entregou o cálculo e as rotinas, e faltava onde guardar o que elas
-- precisam. São independentes entre si e podem ser lidas separadamente.

-- ============================================================ maintenance_window
--
-- ADR-0012: manutenção aprovada é "declarada ANTES, com início, fim e
-- responsável", e excluída do cálculo de disponibilidade. A regra já vivia em
-- `lib/observability/availability.ts` e tinha teste; o que faltava era onde
-- guardar as declarações. Sem isso, toda parada planejada contava contra a meta.

CREATE TABLE maintenance_window (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Par COMPLETO e obrigatório. Diferente de `alert`, aqui NÃO existe escopo de
  -- sistema: uma parada da instalação inteira é outro assunto, e aceitá-la nesta
  -- tabela daria a um tenant o poder de excluir indisponibilidade global.
  org_id         uuid NOT NULL REFERENCES organization(id),
  environment_id uuid NOT NULL REFERENCES environment(id),

  starts_at      timestamptz NOT NULL,
  ends_at        timestamptz NOT NULL,

  declared_at    timestamptz NOT NULL DEFAULT now(),
  -- Quem respondeu pela decisão. `SET NULL` na remoção do usuário: a janela
  -- descreve um fato que aconteceu, e apagá-la porque alguém saiu da empresa
  -- mudaria a métrica retroativamente.
  declared_by    uuid REFERENCES app_user(id) ON DELETE SET NULL,
  -- Janela sem motivo é exclusão sem justificativa.
  reason         text NOT NULL CHECK (length(trim(reason)) > 0),

  CONSTRAINT maintenance_intervalo_valido CHECK (ends_at > starts_at),

  -- A REGRA DE ADR-0012, IMPOSTA PELO BANCO.
  --
  -- "Excluída retroativamente, vira desculpa — e uma métrica que se ajusta
  -- depois do fato não mede nada." Deixar isto só na aplicação repetiria o erro
  -- que a 0016 corrigiu: invariante que depende de disciplina de quem escreve a
  -- consulta não é invariante. Aqui vale para todo papel, inclusive o dono.
  CONSTRAINT maintenance_declarada_antes CHECK (declared_at <= starts_at)
);

COMMENT ON TABLE maintenance_window IS
  'Janela de manutenção declarada ANTES de começar (ADR-0012, B-014). O período '
  'declarado é excluído do cálculo de disponibilidade. Sem escopo de sistema: o '
  'par organização+ambiente é obrigatório.';

COMMENT ON CONSTRAINT maintenance_declarada_antes ON maintenance_window IS
  'Declaração retroativa é recusada pelo banco. Uma métrica que se ajusta depois '
  'do fato não mede nada.';

ALTER TABLE maintenance_window ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_window FORCE ROW LEVEL SECURITY;

-- Política SEM o tratamento de nulo que `alert` tem, e de propósito: aqui o par
-- é NOT NULL, então não existe linha de sistema a enxergar.
CREATE POLICY maintenance_scope ON maintenance_window
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (org_id = current_org() AND environment_id = current_env());

-- A consulta do cálculo é sempre "janelas do par que cruzam este período".
CREATE INDEX maintenance_periodo
  ON maintenance_window (org_id, environment_id, starts_at, ends_at);

-- A aplicação declara, consulta e exclui. `UPDATE` não é concedido: alterar uma
-- janela declarada apagaria o `declared_at` que prova a declaração prévia.
-- Corrigir uma janela é excluir e declarar outra — as duas auditadas.
GRANT SELECT, INSERT, DELETE ON maintenance_window TO netops_app;

-- ============================================================ scheduled_job
--
-- ADR-0015. Duas rotinas da US3 precisam rodar sozinhas, e a instalação pode ter
-- mais de uma instância da aplicação.

CREATE TABLE scheduled_job (
  name                 text PRIMARY KEY,
  next_run_at          timestamptz NOT NULL DEFAULT now(),

  -- Vencimento do LEASE. Nulo significa livre. É o vencimento — e não a morte da
  -- conexão — que devolve o trabalho: instância que cai não trava a fila.
  locked_until         timestamptz,
  -- Identificador da instância que tomou o trabalho. Existe para DIAGNÓSTICO:
  -- sem ele, "o job está travado" não diz onde procurar.
  locked_by            text,

  last_ok_at           timestamptz,
  -- CATEGORIA fechada, nunca a mensagem crua — mesma postura de
  -- `webhook_delivery.error_kind`.
  last_error_kind      text CHECK (last_error_kind IN ('banco', 'cofre', 'rede', 'interno')),
  consecutive_failures integer NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  updated_at           timestamptz NOT NULL DEFAULT now(),

  -- Coerência do lease: ou os dois campos, ou nenhum. Meio lease deixaria uma
  -- linha travada sem dizer por quem, ou atribuída a alguém sem prazo.
  CONSTRAINT scheduled_job_lease_coerente
    CHECK ((locked_until IS NULL) = (locked_by IS NULL))
);

COMMENT ON TABLE scheduled_job IS
  'Estado do agendador (ADR-0015). FORA da RLS de propósito: é estado da '
  'INSTALAÇÃO, não de tenant. Nenhuma rota de usuário escreve aqui.';

-- SEM RLS, e é decisão registrada, não esquecimento. O laço roda sem sessão e
-- portanto sem par; submeter esta tabela ao par a tornaria invisível para ele —
-- o mesmo problema que `probe_scope()` resolveu para a sondagem, e que aqui se
-- evita não criando.

-- MÍNIMO PRIVILÉGIO: a aplicação lê e atualiza o lease, e nada mais.
--
-- Sem INSERT: as linhas são criadas aqui, uma por rotina. Rotina nova é mudança
-- de código, não de dado — e uma aplicação que pudesse inserir poderia inventar
-- um job que ninguém revisou.
--
-- Sem DELETE: apagar a linha apagaria o histórico de falhas junto, no momento em
-- que ele é a única pista.
GRANT SELECT, UPDATE ON scheduled_job TO netops_app;

-- As duas rotinas da US3. Nascem elegíveis: se houver alerta pendente de uma
-- validação anterior, ele é drenado na primeira passagem.
INSERT INTO scheduled_job (name) VALUES ('alert_drain'), ('webhook_retry');
