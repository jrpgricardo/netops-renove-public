/**
 * T146 · Escuta HTTPS/mTLS INTERNA da aplicação, em `web:3443` (ADR-0010).
 *
 * Existe porque a fronteira app↔worker é autenticada pelo CANAL, e o servidor
 * HTTP comum do Next não vê certificado de cliente. Aqui o handshake exige
 * certificado (`requestCert` + `rejectUnauthorized`), e a identidade que a rota
 * de ingestão consome sai do SOCKET — nunca de cabeçalho, que qualquer um que
 * alcance a porta consegue forjar.
 *
 * A porta NÃO é publicada no host (ver docker-compose): só a rede interna
 * `netops-internal` a alcança. Publicá-la ofereceria à internet uma superfície
 * cuja única defesa seria o próprio mTLS — defesa boa, mas desnecessária de
 * expor quando o worker é o único cliente legítimo e já está na rede.
 *
 * Só rotas `/api/internal/*` são servidas: a aplicação de usuário continua na
 * 3000. Um worker comprometido não deve alcançar rota de sessão, e restringir
 * o prefixo aqui torna isso verdade por construção, não por convenção.
 */
import { createServer } from "node:https";
import { readFileSync } from "node:fs";
import next from "next";
import { normalizarDnRfc2253, normalizarImpressao } from "./lib/identity/dn.mjs";

const PORTA = Number(process.env.MTLS_PORT ?? 3443);
const DIR = process.env.MTLS_CERT_DIR ?? "/etc/netops/pki";

const app = next({ dev: false, hostname: "0.0.0.0", port: PORTA });
const handle = app.getRequestHandler();

/**
 * Registro compartilhado com `lib/identity/mtls-context.ts`, pelo `globalThis`.
 *
 * A rota recebe um `Request` da Web API que o Next constrói — objeto DIFERENTE
 * do `IncomingMessage` que se vê aqui. O que atravessa é um tíquete no
 * cabeçalho interno; a identidade em si nunca sai deste processo.
 */
const CHAVE_REGISTRO = Symbol.for("netops.mtls.registro");
const CABECALHO_TICKET = "x-netops-mtls-ticket";
const MAXIMO_PENDENTE = 1024;

function registro() {
  return (globalThis[CHAVE_REGISTRO] ??= new Map());
}

function emitirTicket(identidade) {
  const mapa = registro();
  if (mapa.size >= MAXIMO_PENDENTE) {
    const maisAntigo = mapa.keys().next();
    if (!maisAntigo.done) mapa.delete(maisAntigo.value);
  }
  const ticket = crypto.randomUUID();
  mapa.set(ticket, identidade);
  return ticket;
}

const opcoes = {
  // `app.*` é o nome que a PKI emite para o serviço `web` (CN=web,
  // SAN DNS:web) — ver deploy/compose/pki/issue.sh.
  key: readFileSync(process.env.MTLS_KEY ?? `${DIR}/app.key`),
  cert: readFileSync(process.env.MTLS_CERT ?? `${DIR}/app.crt`),
  ca: readFileSync(process.env.MTLS_CA ?? `${DIR}/ca.crt`),
  requestCert: true,
  // Sem isto, um cliente sem certificado seria atendido e a fronteira seria
  // decorativa: a rota só saberia da ausência tarde demais.
  rejectUnauthorized: true,
  minVersion: "TLSv1.3",
};

await app.prepare();

createServer(opcoes, (req, res) => {
  if (!req.url?.startsWith("/api/internal/")) {
    res.writeHead(404, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ error: "rota_nao_interna" }));
    return;
  }

  // `getPeerX509Certificate` e não `getPeerCertificate`: o primeiro devolve um
  // `X509Certificate`, cujo `subject` preserva a ORDEM dos RDNs. O segundo
  // devolve um objeto simples, e objeto não tem ordem garantida — o DN
  // remontado a partir dele muda conforme o parser, o que é intolerável para um
  // valor comparado literalmente.
  const cert = req.socket.getPeerX509Certificate?.();
  if (!cert || !req.socket.authorized) {
    res.writeHead(401, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ error: "canal_nao_autenticado" }));
    return;
  }

  // Cabeçalhos de identidade vindos do cliente são DESCARTADOS ANTES de
  // escrever o nosso: aceitar um valor homônimo permitiria sobrescrever por
  // rede o que o socket provou. A ordem importa — apagar depois de escrever
  // apagaria a identidade verdadeira.
  delete req.headers["x-client-dn"];
  delete req.headers["x-client-fingerprint"];
  delete req.headers[CABECALHO_TICKET];

  // O DN vem do certificado VALIDADO pela cadeia, nunca de texto enviado pelo
  // cliente, e é convertido para a forma RFC 2253 — a mesma que o operador
  // registrou em `service_identity`.
  req.headers[CABECALHO_TICKET] = emitirTicket({
    subjectDn: normalizarDnRfc2253(cert.subject),
    fingerprintSha256: normalizarImpressao(cert.fingerprint256),
  });

  handle(req, res);
}).listen(PORTA, "0.0.0.0", () => {
  console.log(`[mtls] escuta interna em 0.0.0.0:${PORTA} (nao publicada no host)`);
});
