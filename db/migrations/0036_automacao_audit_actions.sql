-- 0036 · Incremento 5 / Corte A · ações auditáveis do plano governado.

ALTER TABLE audit_log
  ADD CONSTRAINT audit_log_automation_action_check
  CHECK (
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
  );

COMMENT ON CONSTRAINT audit_log_automation_action_check ON audit_log IS
  'Ações automation.plan.* aceitas somente quando declaradas pelo contrato do Corte A.';
