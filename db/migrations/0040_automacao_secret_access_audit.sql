-- 0040 · Incremento 5 / Corte B / W6 · ação auditável do secret-bridge de launch
-- (D-5-B-10 A, família ADR-0016). Somente-adição sobre o CHECK de 0039.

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
    AND (
      action NOT LIKE 'automation.secret_%'
      OR action IN (
        'automation.secret_access'
      )
    )
  );

COMMENT ON CONSTRAINT audit_log_automation_action_check ON audit_log IS
  'Ações automation.* Corte A/B + automation.secret_access (W6 launch bridge) somente quando declaradas.';
