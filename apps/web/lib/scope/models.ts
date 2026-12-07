import { z } from "zod";

/**
 * T029 · Modelos de organização, ambiente e unidade operacional
 * (FR-001, FR-002, FR-003).
 *
 * A validação mora aqui, e não na rota, porque as mesmas regras precisam valer
 * para o seed, para a migração e para qualquer caminho administrativo futuro.
 * O `slug` repete o CHECK da migração de propósito: recusar na borda dá ao
 * operador uma mensagem útil; recusar no banco é a garantia de que nenhum
 * caminho escapou.
 */
export const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

const slug = z
  .string()
  .regex(SLUG, "slug deve ter 3 a 40 caracteres minúsculos, dígitos ou hífen interno");

export const ENVIRONMENT_KINDS = ["producao", "homologacao", "laboratorio", "outro"] as const;
export type EnvironmentKind = (typeof ENVIRONMENT_KINDS)[number];

export const organizationInput = z.object({
  name: z.string().trim().min(2).max(120),
  slug,
  retentionDays: z.number().int().positive().default(90),
  freshnessLimitHours: z.number().int().positive().default(24),
});
export type OrganizationInput = z.infer<typeof organizationInput>;

export const environmentInput = z.object({
  name: z.string().trim().min(2).max(120),
  slug,
  kind: z.enum(ENVIRONMENT_KINDS).default("outro"),
});
export type EnvironmentInput = z.infer<typeof environmentInput>;

/** FR-003: a unidade operacional é opcional; o ativo pode não ter nenhuma. */
export const operationalUnitInput = z.object({
  name: z.string().trim().min(2).max(120),
});
export type OperationalUnitInput = z.infer<typeof operationalUnitInput>;

export type Organization = {
  id: string;
  name: string;
  slug: string;
  status: "ativa" | "suspensa";
};

export type Environment = {
  id: string;
  orgId: string;
  name: string;
  slug: string;
  kind: EnvironmentKind;
  status: "ativo" | "arquivado";
};

export type OperationalUnit = {
  id: string;
  orgId: string;
  name: string;
  status: "ativa" | "arquivada";
};
