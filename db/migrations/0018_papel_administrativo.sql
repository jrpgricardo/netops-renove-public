-- 0018 · Separa o papel que APLICA MIGRAÇÕES do que ATRAVESSA a RLS (B-016).
--
-- O DEFEITO QUE ESTA MIGRAÇÃO FECHA.
--
-- `netops_owner` era o usuário declarado em `POSTGRES_USER` do contêiner, e esse
-- usuário nasce **SUPERUSUÁRIO**. Superusuário ignora RLS por completo —
-- inclusive `FORCE ROW LEVEL SECURITY`. Todo teste que gravava por ele provava
-- menos do que aparentava: não exercitava política nenhuma.
--
-- Não é hipotético. Foi assim que `drenarAlertas` chegou ao fim da US3 com um
-- defeito real: `ON CONFLICT` precisa LER para detectar o conflito, a leitura
-- passa pela cláusula `USING` da política — restrita ao par corrente desde a
-- 0015 —, e a drenagem falhava sob o papel de PRODUÇÃO enquanto passava sob o
-- papel dono. Só apareceu quando um teste novo rodou por `netops_app`.
--
-- TRÊS PAPÉIS, com poderes deliberadamente diferentes:
--
--   netops_owner  DDL e migração. NOSUPERUSER, **NOBYPASSRLS**.
--                 É o papel dos testes: passa a ser honesto sobre a RLS.
--   netops_admin  provisionamento e expurgo. NOSUPERUSER, **BYPASSRLS**.
--   netops_app    caminho da aplicação. NOSUPERUSER, NOBYPASSRLS.
--
-- POR QUE `netops_admin` PRECISA DE BYPASSRLS, e por que isso não é uma brecha.
--
-- `organization` tem política `id = current_org()`. Criar uma organização sob
-- essa política seria preciso já estar dentro dela — provisionar é, por
-- construção, um ato que a RLS não pode permitir. O mesmo vale para o expurgo,
-- que varre TODOS os ambientes de uma organização e por isso não pode fixar um
-- ambiente no escopo.
--
-- A brecha não está em existir esse papel; estaria em a APLICAÇÃO usá-lo. Ela
-- não usa: `netops_app` continua sem BYPASSRLS, sem DDL e sem UPDATE/DELETE na
-- trilha, e nenhuma rota conhece a credencial de `netops_admin`.

-- ESTA MIGRAÇÃO RODA SOB O PAPEL DE BOOTSTRAP do contêiner/instalação
-- (`POSTGRES_USER`), que é superusuário.
--
-- NUMA INSTALAÇÃO JÁ EXISTENTE, cujo volume nasceu com `netops_owner` como
-- usuário do contêiner, o papel de bootstrap precisa ser criado UMA VEZ antes
-- de aplicar esta migração — `POSTGRES_USER` só age na inicialização do volume,
-- e trocá-lo no Compose não recria o banco:
--
--   psql "$OWNER_URL" -c "CREATE ROLE netops_boot LOGIN SUPERUSER PASSWORD '...'"
--
-- Depois disso as migrações passam a correr por ele, e `netops_owner` perde o
-- superusuário aqui embaixo — que é o ponto. Criar papel com BYPASSRLS exige já
-- tê-lo: no PostgreSQL 16, `CREATEROLE` sozinho não concede o atributo. É por
-- isso que a criação de papel vive na migração e não numa rotina da aplicação.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'netops_owner') THEN
    CREATE ROLE netops_owner LOGIN PASSWORD 'owner';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'netops_admin') THEN
    CREATE ROLE netops_admin LOGIN PASSWORD 'admin';
  END IF;
END $$;

-- O PostgreSQL RECUSA remover SUPERUSER do papel de bootstrap DO CLUSTER — o
-- que o `initdb` criou. Numa instalação cujo volume nasceu com
-- `POSTGRES_USER=netops_owner`, ele É esse papel, e a migração não consegue
-- rebaixá-lo.
--
-- Isso precisa PARAR a migração, e não passar batido: um `netops_owner` que
-- continua superusuário reintroduz exatamente a cegueira que B-016 corrigiu —
-- as políticas deixam de valer para ele, e todo teste ou script que use esse
-- papel volta a provar menos do que aparenta.
DO $$
BEGIN
  -- OID 10 é o papel que o `initdb` criou — o bootstrap DO CLUSTER. O
  -- PostgreSQL recusa remover SUPERUSER dele, e não há como contornar de dentro
  -- do banco.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'netops_owner' AND oid = 10) THEN
    RAISE EXCEPTION
      'netops_owner é o papel de bootstrap DO CLUSTER (oid 10) nesta instalação, e o '
      'PostgreSQL não permite removê-lo de SUPERUSER. Enquanto isso valer, as políticas '
      'de RLS NÃO se aplicam a ele — que é exatamente a cegueira que esta migração '
      'existe para fechar (B-016). Para corrigir: recrie o volume com '
      'POSTGRES_USER=netops_boot e restaure os dados. É decisão do responsável pela '
      'instalação, porque envolve recriar o banco.';
  END IF;
END $$;

-- Reafirmado a cada aplicação: se alguém recriar um papel com outros atributos,
-- a migração o devolve ao que a decisão diz. É a diferença entre uma garantia e
-- um combinado.
ALTER ROLE netops_owner NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
ALTER ROLE netops_admin NOSUPERUSER BYPASSRLS  NOCREATEDB NOCREATEROLE;
ALTER ROLE netops_app   NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;

-- `netops_admin` herda o dono para poder desabilitar o trigger de imutabilidade
-- durante o descarte — que exige OWNERSHIP, e não apenas privilégio. Herdar é
-- diferente de ser: os papéis continuam distintos, e a distinção é o que aparece
-- na trilha do próprio banco.
GRANT netops_owner TO netops_admin;

-- As tabelas nascem do papel de bootstrap. Passá-las a `netops_owner` é o que
-- permite ao descarte desabilitar o trigger sem ser superusuário — e o que faz
-- `FORCE ROW LEVEL SECURITY` valer para o dono de verdade, que é o ponto todo.
DO $$
DECLARE obj record;
BEGIN
  FOR obj IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO netops_owner', obj.tablename);
  END LOOP;
  FOR obj IN SELECT sequencename FROM pg_sequences WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER SEQUENCE public.%I OWNER TO netops_owner', obj.sequencename);
  END LOOP;
  FOR obj IN
    SELECT p.oid::regprocedure AS assinatura
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       -- `probe_scope()` fica de FORA: ver abaixo.
       AND p.proname <> 'probe_scope'
  LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO netops_owner', obj.assinatura);
  END LOOP;
END $$;

-- AS TRÊS FUNÇÕES `SECURITY DEFINER` PERTENCEM A `netops_admin`, e não ao dono.
--
-- Todas existem para responder a uma pergunta que precede o escopo, e que por
-- isso não pode ser respondida dentro dele:
--
--   user_scopes(user)  quais pares este usuário tem? É o que o LOGIN consulta
--                      antes de haver sessão — não há escopo ainda, e a RLS de
--                      `user_membership` exige justamente o par que se quer
--                      descobrir.
--   probe_scope()      qual par ativo a sondagem usa? A sonda não tem sessão.
--   admin_scan()       varredura administrativa, por definição entre tenants.
--
-- Com o dono passando a ser submetido à RLS (B-016), deixá-las com ele faria o
-- login recusar TODO mundo com `credenciais_invalidas` e a sonda relatar
-- "nenhuma organização ativa" numa instalação cheia delas. O defeito seria mudo
-- e apontaria para o lugar errado.
--
-- `SECURITY DEFINER` continua com `search_path` fixo e superfície mínima: as
-- funções devolvem identificadores, nunca linhas de tabela. O que muda é o dono,
-- não o que elas expõem.
ALTER FUNCTION probe_scope() OWNER TO netops_admin;
ALTER FUNCTION user_scopes(uuid) OWNER TO netops_admin;
ALTER FUNCTION admin_scan(uuid, uuid) OWNER TO netops_admin;

-- O esquema também: sem isto, `netops_owner` não cria objeto novo numa migração
-- futura e a próxima entrega descobriria isso do jeito difícil.
ALTER SCHEMA public OWNER TO netops_owner;

COMMENT ON ROLE netops_admin IS
  'Provisionamento e expurgo (B-016). NOSUPERUSER com BYPASSRLS: criar tenant e '
  'varrer ambientes são atos que a RLS não pode permitir por construção. A '
  'aplicação NUNCA usa este papel.';
COMMENT ON ROLE netops_app IS
  'Caminho da aplicação. Sem BYPASSRLS, sem DDL, sem UPDATE/DELETE na trilha.';
