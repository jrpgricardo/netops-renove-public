import { SemEscopo } from "@/app/(org)/sem-escopo";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/lib/api/session.js";

/**
 * Destino pós-login com zero pares (B-005 / D2).
 * Não lista organizações; não revela existência de outros tenants.
 */
export default async function SemEscopoPage() {
  const jar = await cookies();
  if (!jar.get(SESSION_COOKIE)?.value) {
    return <SemEscopo reason="sem_sessao" />;
  }
  return <SemEscopo reason="sem_escopo" />;
}
