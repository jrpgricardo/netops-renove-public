import type postgres from "postgres";
import type { Intervalo, Manutencao } from "./availability.js";

/**
 * T204 · Janelas de manutenção do escopo ativo (B-014, ADR-0012).
 *
 * A consulta é feita **sob RLS**: não há `where org_id` aqui, e é o ponto —
 * filtro esquecido devolve conjunto vazio, nunca janela de outra organização.
 * Uma janela alheia entrando no cálculo faria a meta de um tenant melhorar por
 * uma decisão que não é dele.
 *
 * `calcularDisponibilidade` continua recebendo as janelas **por parâmetro**: o
 * cálculo é função pura e testável sem banco, e o que muda com B-014 é apenas
 * quem as busca.
 */
export async function janelasDoPeriodo(
  tx: postgres.TransactionSql,
  periodo: Intervalo,
): Promise<Manutencao[]> {
  const linhas = await tx<
    { starts_at: Date; ends_at: Date; declared_at: Date; responsavel: string | null }[]
  >`
    select w.starts_at, w.ends_at, w.declared_at,
           coalesce(u.login, 'desconhecido') as responsavel
      from maintenance_window w
      left join app_user u on u.id = w.declared_by
     -- Cruza o período: começa antes do fim E termina depois do início. A
     -- janela não precisa estar contida — uma manutenção que atravessa a
     -- fronteira do relatório conta na parte que cai dentro dele.
     where w.starts_at < ${periodo.ate}
       and w.ends_at   > ${periodo.de}
     order by w.starts_at`;

  return linhas.map((l) => ({
    de: l.starts_at,
    ate: l.ends_at,
    declaradaEm: l.declared_at,
    responsavel: l.responsavel ?? "desconhecido",
  }));
}
