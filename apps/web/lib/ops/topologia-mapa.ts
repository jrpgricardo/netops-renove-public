/** Nomes de vizinho presentes no JSON da coleta. Campo desconhecido não vira aresta. */
export function arestasDeVizinhos(payload: unknown): string[] {
  if (!Array.isArray(payload)) return [];
  const nomes: string[] = [];
  for (const item of payload) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const bruto = [o.peer, o.remote, o.neighbor, o.name].find(
      (v) => typeof v === "string" && v.trim().length > 0,
    );
    if (typeof bruto === "string") nomes.push(bruto.trim());
  }
  return nomes;
}

export function agruparSites(devices: { site: string; name: string }[]) {
  const mapa = new Map<string, number>();
  for (const d of devices) {
    const site = d.site.trim() || "(sem site)";
    mapa.set(site, (mapa.get(site) ?? 0) + 1);
  }
  return [...mapa.entries()]
    .map(([site, dispositivos]) => ({ site, dispositivos }))
    .sort((a, b) => b.dispositivos - a.dispositivos || a.site.localeCompare(b.site));
}
