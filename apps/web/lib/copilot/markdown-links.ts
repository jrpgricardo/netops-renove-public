/** Detecta href absoluto http(s) para aplicar `target`/`rel` seguros em links externos. */
export function isExternalHref(href: string | undefined): boolean {
  if (!href) return false;
  try {
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
