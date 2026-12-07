/** Contagem da navegação. Vermelho só para incidentes abertos. */
const TOM = {
  incidentes: "bg-red-700 text-white",
  mudancas: "bg-sky-800 text-white",
  backups: "bg-slate-600 text-white",
} as const;

export function NavCount({
  kind,
  value,
}: {
  kind: keyof typeof TOM;
  value: number;
}) {
  return (
    <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${TOM[kind]}`}>
      {value > 99 ? "99+" : value}
    </span>
  );
}
