import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import unusedImports from "eslint-plugin-unused-imports";

// Clase de fondo pastel (50/100) o gris de Tailwind en un texto que no trae
// ninguna variante `dark:`.
const THEMELESS_COLOR =
  "/^(?![\\s\\S]*dark:)[\\s\\S]*\\b(bg-(red|green|amber|yellow|blue|emerald|orange|rose|sky)-(50|100)|(text|bg|border|ring|divide|placeholder)-(gray|slate|zinc|neutral|stone)-[0-9]+)\\b/";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Auto-removable unused imports + unused-vars reporting. Replaces the
    // default @typescript-eslint/no-unused-vars so `eslint --fix` can delete
    // unused imports instead of only warning about them.
    plugins: { "unused-imports": unusedImports },
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": "off",
      "unused-imports/no-unused-imports": "warn",
      "unused-imports/no-unused-vars": [
        "warn",
        {
          varsIgnorePattern: "^_",
          argsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      // React Compiler is not enabled in this project, so this advisory
      // (library incompatibility with the compiler) is irrelevant noise.
      "react-hooks/incompatible-library": "off",
    },
  },
  {
    // Colores fijos de Tailwind que no cambian con el tema: un fondo pastel o
    // un gris sin su variante `dark:` se ve claro sobre el panel oscuro. Usar
    // los tokens (success, warning, error, surface-*, text-muted…) o el
    // componente Notice de components/ui/notice.tsx.
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: `:matches(Literal[value=${THEMELESS_COLOR}], TemplateElement[value.raw=${THEMELESS_COLOR}])`,
          message:
            "Color fijo sin variante dark: usa un token del tema (bg-success/10, text-warning, text-text-muted…) o <Notice>.",
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
