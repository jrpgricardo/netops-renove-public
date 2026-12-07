-- 0015 · Escopo de SISTEMA na trilha de auditoria (US2, B-011).
--
-- POR QUE ESTA MIGRAÇÃO EXISTE, e por que ela não apareceu antes.
--
-- A política `audit_scope` de 0003 exige `org_id = current_org()` nas duas
-- metades. Com `org_id` NULL a comparação é NULL — nunca verdadeira —, então o
-- papel da aplicação **não consegue gravar evento em escopo de sistema**. Só
-- que a US2 precisa gravar exatamente isso: recusa de identidade de serviço,
-- conflito de integridade e divergência de escopo não pertencem a tenant
-- nenhum, e atribuí-los ao par alegado seria acreditar justamente na parte sob
-- suspeita.
--
-- Os testes de integração da US2 não pegaram porque gravam pelo papel DONO, e o
-- dono não é submetido à política. Quem pegou foi a validação ponta a ponta no
-- Compose real (B-011, 2026-08-29): o worker legítimo recebeu **500**, e o log
-- do PostgreSQL disse `new row violates row-level security policy`. É a razão
-- de existir daquela validação — um caminho que só falha com o papel de
-- produção não falha em teste nenhum que use outro papel.
--
-- A ASSIMETRIA É DE PROPÓSITO: pode GRAVAR, não pode LER.
--
--   WITH CHECK  aceita o par do escopo corrente OU o escopo de sistema
--   USING       continua restrita ao par corrente
--
-- Gravar é obrigação — um evento de segurança que não sobrevive à resposta dá
-- ao atacante tentativas ilimitadas e invisíveis. Ler é outra coisa: evento de
-- sistema carrega recusa de identidade e conflito de integridade da
-- INSTALAÇÃO, e devolvê-lo dentro de uma sessão de tenant vazaria sinal de
-- segurança de uma organização para outra. A leitura da trilha de sistema é ato
-- de plataforma, pelo papel dono, como o descarte por retenção.
--
-- Difere de `alert` (0013) de propósito: lá o alerta de sistema É visível,
-- porque um alerta que ninguém vê não alerta ninguém. Aqui o registro não
-- precisa ser lido para cumprir sua função — precisa existir.

-- Sem `\set ON_ERROR_STOP`: isso é meta-comando do `psql`, e as migrações são
-- aplicadas pelo driver (`db/migrate.ts`) e pelo harness de teste, que mandam o
-- arquivo direto ao servidor. A barra invertida chega ao PostgreSQL como
-- `syntax error at or near "\"` — e derruba TODA a suíte de integração, com
-- sintoma que não aponta para o arquivo novo. Os scripts de `db/admin/` usam,
-- porque aqueles de fato rodam sob `psql`.
--
-- A migração já é atômica: `db/migrate.ts` executa cada arquivo na mesma
-- transação do registro em `schema_migrations`.

DROP POLICY audit_scope ON audit_log;

CREATE POLICY audit_scope ON audit_log
  USING (org_id = current_org() AND environment_id = current_env())
  WITH CHECK (
    (org_id IS NULL AND environment_id IS NULL)
    OR (org_id = current_org() AND environment_id = current_env())
  );

-- NÃO entra aqui a restrição de coerência do par que `alert` tem
-- (`CHECK ((org_id IS NULL) = (environment_id IS NULL))`), embora meio escopo
-- seja de fato um estado ruim: uma linha com organização e sem ambiente fica
-- invisível para a política e inalcançável para sempre.
--
-- A restrição foi escrita, aplicada e RETIRADA em 2026-08-29: nove casos de
-- integração — anteriores a esta entrega — gravam a trilha informando só
-- `org_id`. Eles passaram a falhar, e a escolha entre "corrigir nove fixtures
-- de uma vez" e "fazer só a mudança que a US2 exige" é clara: esta migração
-- existe para permitir o escopo de SISTEMA, e ampliá-la para arrumar um
-- problema vizinho misturaria dois riscos de revisão no mesmo ato. O item ficou
-- registrado no backlog (B-013), com o que precisa acompanhá-lo.

-- Consulta da trilha de sistema, feita pelo papel dono fora da RLS.
CREATE INDEX audit_log_sistema ON audit_log (occurred_at DESC)
  WHERE org_id IS NULL;
