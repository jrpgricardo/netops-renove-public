/**
 * Alias estável pedido por SC-085 / tasks T852.
 * A implementação vive em `lib/automacao`; este módulo só reexporta a superfície pública.
 */
export type {
  AutomationPlan,
  PlanConflict,
  PlanStatus,
  PlanStructured,
  SafePlanParameters,
  AutomationPrincipal,
} from "../automacao/types.js";
export {
  createPlan,
  getPlan,
  listPlans,
  confirmAwareness,
  submitPlan,
  approvePlan,
  rejectPlan,
  cancelPlan,
  previewFromPlan,
} from "../automacao/plans.js";
export { expirePendingPlans, expireAllPendingPlans } from "../automacao/expire.js";
export { generateMockPlan, generatePlan, buildPreview, hashPreview } from "../automacao/pipeline.js";
export { metricasDeAutomacao } from "../automacao/metrics.js";
export type { MetricaDeAutomacao } from "../automacao/metrics.js";
