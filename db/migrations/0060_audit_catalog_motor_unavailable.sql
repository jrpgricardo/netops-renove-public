-- 0060 · motor AWX inalcançável não é drift de catálogo.
-- checkPlaybookAlignment grava result motor_indisponivel, mas o CHECK
-- da 0058 só admitia published/aligned/drift no prefixo catalog.
-- A trilha caía em automation.catalog.drift. Não reescreve 0043 nem 0058.
-- Readmite o conjunto da 0058 e inclui a ação do motor indisponível.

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
        'automation.catalog.published',
        'automation.catalog.aligned',
        'automation.catalog.drift',
        'automation.catalog.motor_unavailable'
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
        'automation.execution.partial',
        'automation.execution.denied_lab',
        'automation.execution.rollback'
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
    AND (
      action NOT LIKE 'automation.secret_%'
      OR action IN (
        'automation.secret_access'
      )
    )
    AND (
      action NOT LIKE 'automation.awx.%'
      OR action IN (
        'automation.awx.health'
      )
    )
    AND (
      action NOT LIKE 'automation.inventory.%'
      OR action IN (
        'automation.inventory.binding_updated'
      )
    )
  );

COMMENT ON CONSTRAINT audit_log_automation_action_check ON audit_log IS
  'Acoes automation.* da 0058, mais automation.catalog.motor_unavailable (motor AWX inalcançável, distinto de drift).';
