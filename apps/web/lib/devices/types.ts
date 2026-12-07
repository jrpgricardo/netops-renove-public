import type { Principal } from "@/lib/rbac/engine.js";
import type { AuthMethod } from "@/lib/vault/methods.js";
import type { Veredito } from "./verdicts.js";

/**
 * Tipos compartilhados do fluxo de validação de dispositivo.
 *
 * Separados de `secret-bridge.ts` pelo mesmo motivo dos conectores: importar
 * a ponte significa pretender resolver um segredo.
 */

export type SegredoResolvido = {
  readonly authMethod: AuthMethod;
  /** Campos do cofre em memória (ex.: password, token, username+password). */
  readonly fields: Readonly<Record<string, string>>;
};

export type Ator = { userId: string; principal: Principal };

export type AlvoDispositivo = {
  deviceId: string;
  platformId: string;
  vendorId: string;
  managementAddress: string;
  managementPort: number;
  credentialId: string;
  credentialVersion: number;
  authMethod: AuthMethod;
  segredo: SegredoResolvido;
  fixedAddresses: string[];
  knownHostFingerprint: string | null;
};

export type MotivoNegado =
  | "sem_permissao"
  | "dispositivo_inexistente"
  | "dispositivo_arquivado"
  | "credencial_inexistente"
  | "credencial_revogada"
  | "credencial_de_outro_ambiente"
  | "destino_nao_autorizado"
  | "instalacao_nao_autorizada"
  | "cofre_indisponivel"
  | "segredo_inexistente"
  | "versao_credencial_indisponivel";

export type DesfechoDaPonte =
  | { ok: true; alvo: AlvoDispositivo }
  | { ok: false; motivo: MotivoNegado };

export type ResultadoDoWorker = {
  verdict: Veredito;
  durationMs: number;
  sanitizedError: string | null;
  observedFingerprint: string | null;
  observedFingerprintKind: "ssh" | "tls" | null;
  discovery?: ResultadoDescobertaWorker | null;
};

export type ResultadoDescobertaWorker = {
  reportedHostname: string | null;
  reportedVendor: string | null;
  reportedModel: string | null;
  osVersion: string | null;
  serialNumber: string | null;
  uptimeSeconds: number | null;
  interfaceCount: number | null;
  partial: boolean;
  rawRedacted: string | null;
};

export type RecusaValidacao = { recusado: true; motivo: string };

export type ResultadoValidacao = {
  deviceId: string;
  attemptId: string;
  verdict: Veredito;
  durationMs: number;
  sanitizedError: string | null;
  validationState: string;
  observedFingerprint: string | null;
  observedFingerprintKind: "ssh" | "tls" | null;
  discoveryId: string | null;
};
