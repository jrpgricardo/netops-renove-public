/**
 * Sobe os DOIS processos da aplicação: a porta pública (3000) e a escuta mTLS
 * interna (3443, T146).
 *
 * Existe em vez de `a & b` no shell porque com `&` o container sobrevive à morte
 * de um dos dois. O orquestrador veria "no ar" enquanto metade da aplicação não
 * responde — e se a metade morta for a escuta mTLS, o worker acumula fila em
 * silêncio até bater no limite. Aqui, quem morre derruba o container, e o
 * reinício é decisão do compose, que é quem tem como tomá-la.
 */
import { spawn } from "node:child_process";

const processos = [
  ["publico", "node_modules/.bin/next", ["start"]],
  ["mtls", "node", ["server-mtls.mjs"]],
].map(([nome, cmd, args]) => {
  const p = spawn(cmd, args, { stdio: "inherit" });
  p.on("exit", (codigo, sinal) => {
    console.error(`[start-all] "${nome}" terminou (codigo=${codigo} sinal=${sinal}); derrubando o resto`);
    encerrar(codigo ?? 1);
  });
  return p;
});

function encerrar(codigo) {
  for (const p of processos) if (!p.killed) p.kill("SIGTERM");
  process.exit(codigo);
}

for (const sinal of ["SIGTERM", "SIGINT"]) process.on(sinal, () => encerrar(0));
