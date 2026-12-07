import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "node_modules/",
      ".next/",
      "dist/",
      "coverage/",
      "*.min.js",
      // Arquivos de configuração vivem fora do projeto TypeScript e não passam
      // pelas regras que exigem informação de tipos.
      "eslint.config.js",
      "*.config.ts",
      "*.config.js",
      "*.config.mjs",
      // Gerado pelo Next a cada build, com referências que a regra de
      // triple-slash proíbe. Não é código nosso e não é versionado.
      "next-env.d.ts",
    ],
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      // Princípio I: um segredo em log é a forma mais comum de vazamento.
      "no-console": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
);
