# A beágyazott űrlapépítő kapcsolódása

A sablonszerkesztő űrlapépítője a `frontend/src/vendor/react-json-schema-form-builder/` könyvtárban élő, az alkalmazásba beágyazott és saját igényekre módosított kód. Ez a dokumentum azt írja le, hogyan kapcsolódik az alkalmazáshoz.

## Feloldás

| Fájl | Szerep |
| --- | --- |
| `frontend/vite.config.ts` | A `@ginkgo-bioworks/react-json-schema-form-builder` alias a helyi `src/index.ts` fájlra mutat |
| `frontend/tsconfig.json` | Ugyanez az útvonal a típusellenőrzésnek |
| `frontend/.oxlintrc.json` | Az `ignorePatterns` kihagyja a `src/vendor/**` könyvtárat a lintből |

Az alkalmazásból a `pages/TemplateBuilder.tsx` használja az aliason át, a `components/WorkflowFilesCardBody.tsx` és a `WorkflowFilesBuilderInput.tsx` pedig a típusait importálja.

## Az alkalmazásra mutató függőségek

| Függőség | Érintett fájlok | Jelleg |
| --- | --- | --- |
| `i18n/useI18n` | 23 | Futásidejű: a komponensek `I18nProvider` nélkül hibát dobnak |
| `components/AppSelect` | 5 | Felületi komponens |
| `components/ActionDialog`, `ConfirmDialog`, `InfoTooltip` | 3 | Felületi komponensek |
| `utils/slugify` | 1 közvetlen, 2 közvetett | Segédfüggvény |

### `useI18n`

A felületi címkéket, helykitöltőket, súgószövegeket és bemenettípus-neveket adja. Az űrlapépítő az alkalmazás fordítási kulcsait használja, például `templateBuilder.displayName`.

Érintett fájlok a `src/formBuilder/` alatt:

- `Add.tsx`, `Card.tsx`, `CardEnumOptions.tsx`, `CardGallery.tsx`, `CardGeneralParameterInputs.tsx`, `CardModal.tsx`, `ElementActions.tsx`, `FormBuilder.tsx`, `PlaceholderInput.tsx`, `Section.tsx`, `SortableItem.tsx`, `Collapse/Collapse.tsx`
- `defaults/`: `arrayInputs.tsx`, `defaultInputs.tsx`, `longAnswerInputs.tsx`, `numberInputs.tsx`, `referenceInputs.tsx`, `shortAnswerInputs.tsx`
- `dependencies/`: `CardSelector.tsx`, `DependencyField.tsx`, `DependencyPossibility.tsx`, `DependencyWarning.tsx`, `ValueSelector.tsx`

### `AppSelect`

Felsorolás-opciók, hivatkozott mezők, bemenettípusok, formátumok és függőségek választója. Használt tulajdonságai: `value`, `options`, `onChange`, `placeholder`, `size`.

Érintett fájlok a `src/formBuilder/` alatt: `CardGeneralParameterInputs.tsx`, `Section.tsx`, `defaults/referenceInputs.tsx`, `defaults/shortAnswerInputs.tsx`, `dependencies/CardSelector.tsx`.

### Ablakok és súgó

A mező további beállításai az `ActionDialog` ablakban (`CardModal.tsx`), a törlés megerősítése a `ConfirmDialog` ablakban (`ElementActions.tsx`), a súgószövegek az `InfoTooltip` buborékban (`Tooltip.tsx`) jelennek meg.

### `slugify` és a mezőkulcsok

Új mező kulcsa a megjelenített névből képződik, ütközésnél egyedi utótaggal. A `src/formBuilder/slugify.ts` átvezeti az alkalmazás `utils/slugify.ts` függvényét, fogyasztói a `fieldKey.ts` és a `utils.tsx`.

A már mentett mezőket az oldal a `mods.savedFields` tulajdonságban adja át (kulcs és név). Ezek kulcsa átnevezéskor sem változik (`fieldKey.ts`). Ha egy mentett mezőt törölnek, majd azonos névvel újra felvesznek, a régi kulcsát kapja vissza. Ugyanígy akkor is, ha az azonos nevű új mezőt még a régi törlése előtt vették fel.

### Feltételes csoport

Egy jelölőnégyzet és a bejelölése után megjelenő mezők együtt egyetlen legfelső szintű mezőt alkotnak. A jogosultsági mátrix ezért egy sort ad neki, és a szabály az egész csoportra érvényes.

```json
{
  "type": "object",
  "title": "Eszközigény",
  "properties": { "enabled": { "type": "boolean", "title": "Kérek eszközt" } },
  "dependencies": {
    "enabled": {
      "oneOf": [
        { "properties": { "enabled": { "enum": [true] }, "laptop": { "type": "boolean", "title": "Laptop" } }, "required": [] },
        { "properties": { "enabled": { "enum": [false] } } }
      ]
    }
  }
}
```

- A csoportot a felépítése azonosítja, a frontenden a `utils/conditionalGroup.ts`, a szerveren a `conditionalGroups.ts`. A két fájlt együtt kell módosítani.
- Kikapcsolt csoport mezőinek értékét a szerver mentéskor eldobja, a kötelező mezőit nem ellenőrzi.
- Csoport listában, szekcióban vagy másik csoportban nem választható (`mods.topLevelFormInputs`), és nem lehet kötelező.
- A jelölőnégyzet kulcsát a csoport mezői nem kaphatják meg (`mods.reservedFieldNames`).
- A „Függőség hozzáadása” beállítás csak olyan mezőnél látszik, amelynek már van függősége, hogy el lehessen távolítani. A legfelső szintű függő mezőket ugyanis a jogosultsági szabályok nem ismerik.

### Lehetőségek listája

Üres vagy ismétlődő `enum` lista mellett a validátor az egész sémát elutasítja, és ilyenkor egyik feltételes csoport sem nyílik ki. Az üres lista ráadásul az oldal újratöltéséig a közös validátorban marad. Ezért a szerkesztő ilyen listával nem ment, az előnézet pedig javított sémát kap (`utils/optionLists.ts`).

### Jelölőnégyzet-csoport

Több válasz megjelölésére való (`checkboxGroup`). Az értéke szövegtömb, a lehetőségek az `items.enum` alatt vannak, a megjelenítést a `"ui:widget": "checkboxes"` adja:

```json
{ "type": "array", "title": "Célpontok", "items": { "type": "string", "enum": ["Athén", "Budapest"] }, "uniqueItems": true }
```

Kötelező mezőnél a szerver az üres tömböt is hiányzó értéknek veszi, tehát legalább egy választ meg kell jelölni.

### Stílusok

A `form-builder__*` osztályok a `frontend/src/pages/TemplateBuilder.css` fájlban vannak.

## Következmény

Az űrlapépítő az alkalmazás része, önállóan nem futtatható és nem frissíthető a külső csomagból. A linter kihagyja, a típusellenőrzés és a build viszont kiterjed rá.
