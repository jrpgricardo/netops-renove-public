-- 0039 · Incremento 5 / Corte B · ações auditáveis de catálogo, execução,
-- rollback, janela e limite de fornecedor (data-model §Extensão audit_log,
-- somente-adição — sem UPDATE/DELETE na trilha).
--
-- O CHECK de 0036 (Corte A) é substituído por um que soma os prefixos
-- automation.plan.% (inalterado) aos novos automation.catalog.%,
-- automation.execution.%, automation.rollback.%, automation.window.% e
-- automation.vendor_limit.%. Cada prefixo é guardado isoladamente para que
-- a lista aprovada no Corte A não precise ser reaberta.

ALTER TABLE audit_log DROP CONSTRAINT IF EXISTS audit_log_automation_action_check;

ALTER TABLE audit_log
  ADD CONSTRAINT audit_log_automation_action_check
  CHECK (
    (
      action NOT LIKE 'automation.plan.%'
      OR action IN (
        'automation.plan.created',
        'automation.plan.submitted',
        'automation.plan.awareness_confirmed',
        'automation.plan.conflict_detected',
        'automation.plan.requires_review',
        'automation.plan.approved',
        'automation.plan.rejected',
        'automation.plan.expired',
        'automation.plan.cancelled',
        'automation.plan.auto_approve_denied'
      )
    )
    AND (
      action NOT LIKE 'automation.catalog.%'
      OR action IN (
        'automation.catalog.published'
      )
    )
    AND (
      action NOT LIKE 'automation.execution.%'
      OR action IN (
        'automation.execution.denied',
        'automation.execution.started',
        'automation.execution.callback',
        'automation.execution.cancelled',
        'automation.execution.completed',
        'automation.execution.partial'
      )
    )
    AND (
      action NOT LIKE 'automation.rollback.%'
      OR action IN (
        'automation.rollback.started',
        'automation.rollback.completed'
      )
    )
    AND (
      action NOT LIKE 'automation.window.%'
      OR action IN (
        'automation.window.created'
      )
    )
    AND (
      action NOT LIKE 'automation.vendor_limit.%'
      OR action IN (
        'automation.vendor_limit.updated'
      )
    )
  );

COMMENT ON CONSTRAINT audit_log_automation_action_check ON audit_log IS
  'Ações automation.plan.* (Corte A) e automation.catalog/execution/rollback/window/vendor_limit.* (Corte B) aceitas somente quando declaradas pelo contrato v2.';
