/**
 * B-045c — shape mínimo compartilhado da linha de sessão WRITE (T1265).
 *
 * Tabelas permanecem distintas por trilho (SC-134 / F2 CML / F2 Forti) —
 * este tipo só documenta o contrato de colunas comum e evita drift de shape.
 * CRUD, asserts e DomainError por vendor ficam nos módulos específicos
 * (DEFERRED_SCOPE para unificação ampla).
 */

export type AutomationWriteSessionStatus = "ativa" | "revogada" | "expirada";

/**
 * Linha de sessão escrita server-side — campos idênticos nas três tabelas
 * `automation_sc134_write_session`, `automation_f2_cml_iosxe_write_session`,
 * `automation_f2_fortios_write_session`.
 */
export type AutomationWriteSession = {
  id: string;
  starts_at: Date;
  ends_at: Date;
  status: AutomationWriteSessionStatus;
  authorized_by: string;
  justification: string;
  backup_ref: string | null;
  device_id: string | null;
  created_at: Date;
  revoked_at: Date | null;
  revoked_by: string | null;
};

/** Binding lab mínimo para gates de lab_class (inventory opcional). */
export type AutomationLabBinding = {
  lab_class: string;
  inventory_name?: string;
};
