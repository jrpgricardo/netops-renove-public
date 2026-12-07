/** @type {import('next').NextConfig} */

/**
 * O código importa com extensão `.js` porque o TypeScript está em modo
 * NodeNext — é o que o Node exige em ESM, e é o que faz `tsc`, `vitest` e o
 * runtime concordarem sobre o mesmo especificador.
 *
 * O webpack, porém, procura literalmente o arquivo `.js`, que não existe: o
 * fonte é `.ts`. `extensionAlias` fecha essa distância sem que a gente precise
 * escrever imports diferentes para o Next e para o resto do repositório —
 * duas convenções de import na mesma base seria erro esperando acontecer.
 */
const nextConfig = {
  webpack(config) {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".ts", ".tsx", ".js"],
      ".mjs": [".mts", ".mjs"],
    };
    return config;
  },
};

export default nextConfig;
