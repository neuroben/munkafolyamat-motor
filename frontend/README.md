# Frontend

React 19, React Router 8 (data router) és Vite 8 alapú egyoldalas alkalmazás. A projekt dokumentációja a [`../docs`](../docs) mappában van.

## Parancsok

| Parancs | Feladat |
| --- | --- |
| `npm run dev` | Vite fejlesztői szerver. Az `/api` kéréseket a `VITE_DEV_PROXY_TARGET` címre továbbítja, alapértéke `http://localhost:8088` |
| `npm run build` | Éles build a `dist/` mappába |
| `npm run lint` | [Oxlint](https://oxc.rs/docs/guide/usage/linter) (`.oxlintrc.json`), majd `npm run typecheck`. |
| `npm run lint:fix` | Oxlint biztonságos automatikus javításokkal |
| `npm run typecheck` | TypeScript 7 (`tsc --noEmit`) az alkalmazásra és a `vite.config.ts` fájlra |
| `npm test` | Vitest. A komponens- és routertesztek fájlonként kapcsolják be a jsdom környezetet |

## Eszközök

- A linter az Oxlint. A szabálykészlet: JS/TS ajánlott szabályok, React hookok, React Compiler szabályok (`set-state-in-effect`, `refs`), `only-export-components`. Egy találat így kapcsolható ki: `// oxlint-disable-next-line <szabály> -- <indok>`.
- A TypeScript 7 natív fordító. Csak `tsc` parancsot ad, JavaScript API-t és `tsserver.js`-t nem, ezért a munkaterületi `typescript/lib` könyvtárat váró szerkesztői eszközök nem tudják használni.
- A `src/vendor/react-json-schema-form-builder` beágyazott kód, a linter kihagyja. Leírása: [`../docs/URLAPEPITO-KAPCSOLODAS.md`](../docs/URLAPEPITO-KAPCSOLODAS.md).
