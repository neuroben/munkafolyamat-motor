# Beágyazott űrlapépítő

A `@ginkgo-bioworks/react-json-schema-form-builder` csomag saját változata. A forrás a `src/formBuilder/` könyvtárban van, az alkalmazás Vite-buildje fordítja. Az alkalmazás ezt a csomagnevet a `src/index.ts` fájlra oldja fel.

## Eredet és licenc

| | |
| --- | --- |
| Eredeti csomag | `@ginkgo-bioworks/react-json-schema-form-builder` 4.1.0 |
| Forrás | <https://github.com/ginkgobioworks/react-json-schema-form-builder> |
| Szerzői jog | Copyright 2020-2026 Ginkgo Bioworks, Inc. |
| Licenc | Apache License 2.0, a teljes szöveg a [LICENSE](LICENSE) fájlban |

Az eredetihez képest módosított fájlok első két sora jelzi a módosítást. Változatlan a `src/formBuilder/defaults/defaultFormInputs.ts`. A projekt saját, az eredeti csomagban nem szereplő fájljai a `src/formBuilder/` könyvtárban: `ElementActions.tsx`, `fieldKey.ts`, `inputTypeLabel.ts`, `slugify.ts`, `useElementKeys.ts`.

## Saját módosítások

- Új mező kulcsa a megjelenített névből képződik, a mentett mezőké rögzített (`src/formBuilder/fieldKey.ts`).
- A mezők egysoros listában jelennek meg, áthelyezésük külön fogantyúval vagy nyilakkal történik.
- A mezőkulcsok kézzel nem szerkeszthetők a kártya- és szekciószerkesztőben.
- A felület Bootstrap-alapú.
- Új mezőtípus a jelölőnégyzet-csoport (`checkboxGroup`), több válasz megjelölésére.
- A `mods.topLevelFormInputs` típusai listában, szekcióban és csoportban nem választhatók. Ilyen a feltételes csoport, amelyet az alkalmazás ad hozzá.
- Függőséget csak az a mező mutat, amelynek már van, új nem vehető fel.
- A kártyák React-kulcsa a mező átnevezésekor nem változik (`src/formBuilder/useElementKeys.ts`).

Az alkalmazáshoz való kapcsolódás leírása: [docs/URLAPEPITO-KAPCSOLODAS.md](../../../../docs/URLAPEPITO-KAPCSOLODAS.md).
