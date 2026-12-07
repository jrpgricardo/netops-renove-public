"use client";

/**
 * Cartões de evidência e blocos Fato/Inferência/Indisponível (Princípio VII).
 *
 * Rótulo textual sempre acompanha a cor — nunca a substitui (ux-spec §4). As
 * cores de destaque de texto (badges de frescor) usam tons mais claros que o
 * sugerido literalmente em ux-spec §3 (`amber-600`/`neutral-500`) porque esses
 * tons não alcançam 4,5:1 sobre `neutral-950`; o rótulo e a regra continuam os
 * mesmos, só o tom mudou para passar o gate de contraste (axe, ux-spec §7).
 */
import Link from "next/link";
import { useState } from "react";
import { prepararAcaoAssistida } from "@/lib/copilot/acao-assistida.js";
import type {
  ConfiancaInferencia,
  EnvelopeUi,
  FatoUi,
  FonteUi,
  IndisponivelUi,
  InferenciaUi,
} from "./types";
import { ROTA_POR_TIPO_FONTE, ROTULO_DOMINIO, ROTULO_TIPO_FONTE } from "./types";
import type { FrescorDadosUi } from "./types";

const ROTULO_CONFIANCA: Readonly<Record<ConfiancaInferencia, string>> = {
  alta: "Alta",
  media: "Média",
  baixa: "Baixa",
};

const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;

export function formatarDataUtc(iso: string): string {
  const d = new Date(iso);
  const dia = String(d.getUTCDate()).padStart(2, "0");
  const mes = String(d.getUTCMonth() + 1).padStart(2, "0");
  const ano = d.getUTCFullYear();
  const hora = String(d.getUTCHours()).padStart(2, "0");
  const min = String(d.getUTCMinutes()).padStart(2, "0");
  return `${dia}/${mes}/${ano} ${hora}:${min} UTC`;
}

export function classificarFrescor(observedAt: string): "normal" | "desatualizado" | "arquivo" {
  const idadeMs = Date.now() - new Date(observedAt).getTime();
  if (idadeMs > 7 * DIA_MS) return "arquivo";
  if (idadeMs > DIA_MS) return "desatualizado";
  return "normal";
}

export function CorrelationIdCopy({ correlationId }: { correlationId: string }) {
  const [copiado, setCopiado] = useState(false);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(correlationId);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setCopiado(false);
    }
  };

  return (
    <p className="flex flex-wrap items-center gap-2 font-mono text-xs text-[var(--netops-muted)]">
      <span>correlation_id: {correlationId}</span>
      <button
        type="button"
        onClick={() => void copiar()}
        aria-label="Copiar identificador de correlação"
        className="rounded border border-[var(--netops-border)] px-2 py-0.5 text-[var(--netops-text)] hover:bg-[var(--netops-card)] focus:outline-none focus:ring-2 focus:ring-[var(--netops-accent)]"
      >
        Copiar ID
      </button>
      {copiado && (
        <span role="status" aria-live="polite" className="text-[var(--netops-accent-soft)]">
          [COPIADO]
        </span>
      )}
    </p>
  );
}

export function CartaoEvidencia({ fonte }: { fonte: FonteUi }) {
  const classe = classificarFrescor(fonte.observedAt);
  const rota = ROTA_POR_TIPO_FONTE[fonte.type];
  const rotuloTipo = ROTULO_TIPO_FONTE[fonte.type] ?? fonte.type;

  return (
    <div className="space-y-1 border border-[var(--netops-border)] p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-[var(--netops-text)]">
          {rotuloTipo}
          {rota && (
            <>
              {" — "}
              <a
                href={`${rota}#${fonte.id}`}
                className="text-[var(--netops-accent-soft)] underline hover:text-[var(--netops-accent)]"
              >
                Abrir {fonte.label}
              </a>
            </>
          )}
        </p>
        {classe === "desatualizado" && (
          <span className="font-mono text-xs text-amber-400">Desatualizado</span>
        )}
        {classe === "arquivo" && <span className="font-mono text-xs text-[var(--netops-muted)]">Arquivo</span>}
      </div>
      <p className="font-mono text-xs text-[var(--netops-muted)]">
        Atualizado em {formatarDataUtc(fonte.observedAt)}
      </p>
      {fonte.correlationId && <CorrelationIdCopy correlationId={fonte.correlationId} />}
    </div>
  );
}

export function BlocoFato({ fato, index }: { fato: FatoUi; index: number }) {
  const descId = `copiloto-fato-${index}-desc`;
  return (
    <div className="space-y-1 border-l-2 border-[var(--netops-accent)] py-1 pl-3" aria-describedby={descId}>
      <p className="font-mono text-xs text-[var(--netops-accent-soft)]">[FATO]</p>
      <p id={descId} className="text-sm text-[var(--netops-text)]">
        {fato.text}
      </p>
      {fato.source && <CartaoEvidencia fonte={fato.source} />}
    </div>
  );
}

export function BlocoInferencia({
  inferencia,
  index,
  confiancaMaximaMedia,
}: {
  inferencia: InferenciaUi;
  index: number;
  confiancaMaximaMedia: boolean;
}) {
  const descId = `copiloto-inferencia-${index}-desc`;
  // FR-015/FR-016: com fonte stale, confiança nunca aparece como "Alta".
  const confianca: ConfiancaInferencia =
    confiancaMaximaMedia && inferencia.confidence === "alta" ? "media" : inferencia.confidence;

  return (
    <div className="space-y-1 border-l-2 border-amber-600 py-1 pl-3" aria-describedby={descId}>
      <p className="font-mono text-xs text-amber-400">
        [INFERÊNCIA] · confiança {ROTULO_CONFIANCA[confianca]}
        {confiancaMaximaMedia && " (limitado por frescor dos dados)"}
      </p>
      <p id={descId} className="text-sm text-[var(--netops-text)]">
        {inferencia.text}
      </p>
      {inferencia.basedOn.map((f, i) => (
        <CartaoEvidencia key={`${f.type}-${f.id}-${i}`} fonte={f} />
      ))}
    </div>
  );
}

export function BlocoIndisponivel({ item, index }: { item: IndisponivelUi; index: number }) {
  const descId = `copiloto-indisponivel-${index}-desc`;
  return (
    <div
      className="space-y-1 border-l-2 border-dashed border-[var(--netops-border)] py-1 pl-3"
      aria-describedby={descId}
    >
      <p className="font-mono text-xs text-[var(--netops-muted)]">
        [INDISPONÍVEL] · {ROTULO_DOMINIO[item.domain] ?? item.domain}
      </p>
      <p id={descId} className="text-sm text-[var(--netops-muted)]">
        {item.message}
      </p>
    </div>
  );
}

export function BannerFrescor({ frescor }: { frescor: FrescorDadosUi }) {
  if (!frescor.staleWarning) return null;
  const dominios = frescor.staleDomains.map((d) => ROTULO_DOMINIO[d] ?? d).join(", ");
  return (
    <div role="status" className="border border-amber-800 bg-amber-950/40 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
      <p className="font-mono text-xs">[DADOS DESATUALIZADOS]</p>
      <p className="mt-1">
        {frescor.oldestObservedAt && `Dado mais antigo em ${formatarDataUtc(frescor.oldestObservedAt)}. `}
        Domínio(s) afetado(s): {dominios || "—"}.
      </p>
    </div>
  );
}

/** FR-006 — sem botão "Executar"; apenas checklist visual desabilitado. */
export function ChecklistRecomendacoes({
  itens,
  cauteloso,
}: {
  itens: string[];
  cauteloso: boolean;
}) {
  if (itens.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-sm text-[var(--netops-muted)]">
        {cauteloso
          ? "Diagnóstico cauteloso — dados possivelmente desatualizados; confirme frescor antes de agir:"
          : "Próximos passos sugeridos — execute manualmente nas telas correspondentes:"}
      </p>
      <ul className="space-y-2">
        {itens.map((item, i) => {
          const prep = prepararAcaoAssistida(item);
          return (
            <li key={i} className="space-y-1 text-sm text-[var(--netops-text)]">
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  disabled
                  aria-disabled="true"
                  aria-label={item}
                  className="mt-1 h-4 w-4 shrink-0"
                />
                <span>{item}</span>
              </div>
              {prep ? (
                <p className="pl-6 text-xs">
                  <Link href={prep.href} className="netops-link" data-testid="acao-assistida-prep">
                    {prep.label}
                  </Link>
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function EnvelopeCards({ envelope }: { envelope: EnvelopeUi }) {
  const cauteloso = envelope.dataFreshness?.staleWarning ?? false;
  return (
    <div className="mt-2 space-y-3">
      {envelope.dataFreshness && <BannerFrescor frescor={envelope.dataFreshness} />}

      {envelope.facts.length > 0 && (
        <div className="space-y-2">
          {envelope.facts.map((f, i) => (
            <BlocoFato key={i} fato={f} index={i} />
          ))}
        </div>
      )}

      {envelope.inferences.length > 0 && (
        <div className="space-y-2">
          {envelope.inferences.map((inf, i) => (
            <BlocoInferencia key={i} inferencia={inf} index={i} confiancaMaximaMedia={cauteloso} />
          ))}
        </div>
      )}

      {envelope.unavailable.length > 0 && (
        <div className="space-y-2">
          {envelope.unavailable.map((u, i) => (
            <BlocoIndisponivel key={i} item={u} index={i} />
          ))}
        </div>
      )}

      <ChecklistRecomendacoes itens={envelope.recommendations} cauteloso={cauteloso} />

      {envelope.correlationId && <CorrelationIdCopy correlationId={envelope.correlationId} />}
    </div>
  );
}
