-- 0022 · Alerta por conector (Incremento 1B, T325, FR-045).
--
-- FR-045 pede alerta na TERCEIRA falha consecutiva **de um conector**, e a
-- desduplicação de `alert` é por (componente, escopo). Sem um assunto, dois
-- conectores do mesmo ambiente colapsariam num alerta só: o segundo a falhar
-- ficaria invisível porque o primeiro já tinha alerta aberto — e o operador
-- concluiria que apenas um está fora.
--
-- `subject_id` é NULO para os quatro componentes de infraestrutura, que são
-- singulares por instalação: existe um banco, um cofre, um worker e uma trilha.

ALTER TABLE alert
  DROP CONSTRAINT IF EXISTS alert_component_check;

ALTER TABLE alert
  ADD CONSTRAINT alert_component_check
    CHECK (component IN ('trilha', 'cofre', 'worker', 'banco', 'conector'));

ALTER TABLE alert
  ADD COLUMN subject_id uuid;

COMMENT ON COLUMN alert.subject_id IS
  'Sujeito do alerta quando o componente é plural (conector). NULO para banco, '
  'cofre, worker e trilha, que são singulares por instalação.';

-- Componente plural exige assunto; componente singular o proíbe. Sem os dois
-- lados, um alerta de conector sem assunto voltaria a desduplicar contra todos
-- os outros conectores — o defeito que esta migração existe para impedir.
ALTER TABLE alert
  ADD CONSTRAINT alert_assunto_coerente
    CHECK ((component = 'conector') = (subject_id IS NOT NULL));

-- NÃO existe índice único de "um alerta aberto por componente e escopo", e a
-- ausência é decisão, não esquecimento.
--
-- A primeira versão desta migração criou um. Ele parecia a garantia natural da
-- desduplicação de `emitirAlerta` — e reprovou 17 testes de alerta e webhook que
-- criam vários alertas abertos do mesmo componente de propósito, para exercitar
-- a fila de entrega. A restrição afirmava um invariante que o produto nunca
-- declarou: nada em FR-043 diz que dois alertas do mesmo componente não possam
-- coexistir; o que existe é o EMISSOR reaproveitar o aberto em vez de criar
-- outro, que é comportamento, não invariante.
--
-- Pior: um índice ali trocaria uma desduplicação silenciosa e correta por uma
-- violação de restrição no meio de um incidente — exatamente quando o caminho
-- de alerta precisa funcionar.
--
-- O defeito que esta migração conserta é outro, e `subject_id` sozinho o
-- conserta: sem ele, dois conectores em falha no mesmo ambiente colapsavam num
-- alerta só.
CREATE INDEX alert_por_assunto ON alert (subject_id) WHERE subject_id IS NOT NULL;
