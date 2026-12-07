import type { EstadoIncidente, SeveridadeIncidente } from "@/lib/ops/incidentes.js";

const SEV: Record<SeveridadeIncidente, string> = {
  critica: "bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-300",
  alta: "bg-orange-100 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300",
  media: "bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
  baixa: "bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300",
};

const SEV_LABEL: Record<SeveridadeIncidente, string> = {
  critica: "Crítica",
  alta: "Alta",
  media: "Média",
  baixa: "Baixa",
};

const ESTADO: Record<EstadoIncidente, string> = {
  aberto: "bg-red-50 text-red-800 dark:bg-red-950/30 dark:text-red-200",
  atribuido: "bg-sky-50 text-sky-800 dark:bg-sky-950/30 dark:text-sky-200",
  encerrado: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200",
};

const ESTADO_LABEL: Record<EstadoIncidente, string> = {
  aberto: "Aberto",
  atribuido: "Investigando",
  encerrado: "Resolvido",
};

const PLANO: Record<string, string> = {
  rascunho: "border-[var(--netops-border)] text-[var(--netops-muted)]",
  aguardando_aprovacao: "border-amber-700 text-amber-800 dark:border-amber-600 dark:text-amber-300",
  requer_revisao: "border-orange-700 text-orange-800 dark:border-orange-600 dark:text-orange-300",
  aprovado: "border-[var(--netops-accent)] text-[var(--netops-accent-soft)]",
  em_execucao: "border-sky-700 text-sky-800 dark:border-sky-600 dark:text-sky-300",
  falhou: "bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-200",
  pos_checagem_falhou: "bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-200",
};

const PLANO_LABEL: Record<string, string> = {
  rascunho: "Rascunho",
  aguardando_aprovacao: "Aguardando",
  requer_revisao: "Revisão",
  aprovado: "Aprovado",
  em_execucao: "Em execução",
  falhou: "Falhou",
  pos_checagem_falhou: "Pós-checagem",
};

export function SeverityBadge({ severity }: { severity: SeveridadeIncidente }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${SEV[severity]}`}>
      {SEV_LABEL[severity]}
    </span>
  );
}

export function IncidentStateBadge({ state }: { state: EstadoIncidente }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${ESTADO[state]}`}>
      {ESTADO_LABEL[state]}
    </span>
  );
}

export function PlanStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex rounded border px-2 py-0.5 text-xs font-medium ${
        PLANO[status] ?? "border-[var(--netops-border)] text-[var(--netops-muted)]"
      }`}
    >
      {PLANO_LABEL[status] ?? status}
    </span>
  );
}

export function RiskDot({ blocking }: { blocking: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-[var(--netops-muted)]">
      <span
        className={`inline-block h-2 w-2 rounded-full ${
          blocking ? "bg-red-500" : "bg-emerald-500"
        }`}
        aria-hidden
      />
      {blocking ? "Bloqueante" : "Baixo"}
    </span>
  );
}

export function relativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const m = Math.floor(ms / 60000);
  if (m < 1) return "agora";
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}
