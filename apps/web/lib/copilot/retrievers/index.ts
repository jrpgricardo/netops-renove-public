/**
 * T617 · Ponto único de importação dos retrievers do Copiloto.
 *
 * Hoje só existe o genérico (`generic.ts`) — ele cobre os domínios da
 * `SOURCE_CATALOG` (0029 + T636/0076) porque toda view `copilot_v_*` expõe a
 * mesma forma (`observed_at` uniforme). Um domínio que precisar de lógica
 * própria de verdade (ex.: agregação que nenhuma view consegue expressar)
 * ganha aqui um módulo dedicado, reexportado ao lado deste — nunca
 * substituindo o import central, para que `orchestrate.ts` continue tendo
 * um só lugar a conhecer.
 */
export { resolveGenericRetriever } from "./generic.js";
export type { RetrieverParams, RetrieverResult } from "../types.js";
