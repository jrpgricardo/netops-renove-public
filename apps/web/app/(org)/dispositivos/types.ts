export type OrigemDispositivo = "manual" | "nautobot_import";

export type EstadoInventario = "pending_reconciliation" | "reconciled" | "conflict";

export type DispositivoUi = {
  id: string;
  name: string;
  managementAddress: string;
  managementPort: number;
  vendorId: string;
  platformId: string;
  site: string;
  operationalUnitId: string | null;
  tags: string[];
  origin: OrigemDispositivo;
  inventoryState: EstadoInventario;
  serialNumber: string | null;
  nautobotExternalId: string | null;
  validationState: string;
  credentialId: string | null;
  lastValidatedAt: string | null;
  pendingHostFingerprint: string | null;
  pendingHostFingerprintKind: string | null;
  knownHostFingerprint: string | null;
};

export type FabricanteUi = {
  id: string;
  name: string;
  platforms: {
    id: string;
    defaultPort: number;
    implementationPhase: string;
    authMethods: string[];
  }[];
};

export type CredencialUi = { id: string; alias: string };
export type UnidadeUi = { id: string; name: string };

export type ConectorNautobotUi = {
  id: string;
  kind: string;
  baseUrl: string;
};

export type PermissoesDispositivos = {
  podeCadastrar: boolean;
  podeAtualizar: boolean;
  podeArquivar: boolean;
  podeValidar: boolean;
  /** Aceita fingerprint observado — `device.host_identity.confirm` (nunca TOFU / carona de validate|update). */
  podeConfirmarIdentidade: boolean;
  podeLerSaidaBruta: boolean;
  podeSincronizar: boolean;
  podeLerSync: boolean;
  podeResolverReconciliacao: boolean;
};

export type CampoDescobertaUi = {
  campo: string;
  rotulo: string;
  declarado: string | null;
  descoberto: string | null;
  indisponivel: boolean;
  divergente: boolean;
  adotavel: boolean;
};

export type VisaoDescobertaUi = {
  deviceId: string;
  campos: CampoDescobertaUi[];
  temDivergencia: boolean;
  limitacaoColeta: string | null;
  /** Flag canônica de discovery.partial (≠ limitacaoColeta textual). */
  partial: boolean;
  collectedAt: string | null;
};

export type CandidatoReconciliacaoUi = {
  id: string;
  localDeviceId: string;
  localDeviceName: string;
  nautobotExternalId: string;
  nautobotName: string;
  nautobotSite: string;
  nautobotAddress: string;
  matchKind: string;
  status: "pending" | "confirmed" | "rejected";
  createdAt: string;
};

export type ResumoSyncUi = {
  syncRunId: string;
  imported: number;
  linked: number;
  conflicts: number;
  candidates: number;
  status: "succeeded" | "failed";
  errorSummary: string | null;
};

export type ExecucaoSyncUi = {
  id: string;
  connectorId: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  importedCount: number;
  linkedCount: number;
  conflictCount: number;
  candidateCount: number;
  errorSummary: string | null;
};

export const ROTULO_ORIGEM: Readonly<Record<OrigemDispositivo, string>> = {
  manual: "Manual",
  nautobot_import: "Importado do Nautobot",
};

export const ROTULO_ESTADO_INVENTARIO: Readonly<Record<EstadoInventario, string>> = {
  pending_reconciliation: "Reconciliação pendente",
  reconciled: "Reconciliado",
  conflict: "Conflito",
};
