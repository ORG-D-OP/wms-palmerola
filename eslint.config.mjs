import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Los worktrees de Claude Code son una copia entera del repo con su `.next` dentro, y
    // ese `.next` no lo tapa el patron de arriba. Sin esto `npm run lint` saca miles de
    // avisos de codigo generado y el aviso de verdad se pierde.
    ".claude/**",
  ]),
  {
    // El `!` que promete que algo no es nulo, cuando detras va un punto.
    //
    // Una pantalla entera se cayo con un 500 por un `dock!.code` donde `dock` si podia ser
    // nulo: el que recibe camiones estaba parado en un anden que no es de descarga. El
    // tipado no lo ve —el `!` es justo la forma de decirle que se calle—, la suite tampoco,
    // que es de SQL, y el operario se encuentra «Algo se cayo» en vez de la pantalla.
    //
    // Se prohibe solo `algo!.campo`, que es el que revienta. Un `x!` suelto, como el de una
    // columna que el tipo generado deja nullable y la vista nunca trae vacia, no tumba nada.
    files: ["app/**/*.tsx", "app/**/*.ts", "components/**/*.tsx"],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'MemberExpression > TSNonNullExpression.object',
          message:
            'Ese `!` delante de un punto tumba la pantalla si el valor viene nulo. ' +
            'Pregunta por el valor y di qué se enseña cuando no está.',
        },
      ],
    },
  },
]);

export default eslintConfig;
