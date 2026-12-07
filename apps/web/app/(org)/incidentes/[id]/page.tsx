/**
 * Fase 3 — Detalhe do incidente: timeline, evidências, correlação e encerramento.
 */
import { IncidenteDetalhe } from "./incidente-detalhe";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export default async function IncidenteDetalhePage({ params }: Props) {
  const { id } = await params;
  return <IncidenteDetalhe id={id} />;
}
