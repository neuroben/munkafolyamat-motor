# Párhuzamos szerepek

Egy munkafolyamat-állapotnak több felelős szerepe lehet. Mindegyik ugyanazon az űrlapon dolgozik, az állapot a teljesítési szabály szerint zárul le.

## Teljesítési szabályok

| Mód | Jelentés |
| --- | --- |
| `all-of` | Minden felelős szerep jóváhagyása kell |
| `any-of` | Egy szerep jóváhagyása elég |
| `at-least` | Legalább N szerep jóváhagyása kell |

Egyidejű szerkesztésnél a régebbi állapotból küldött mentést és döntést a szerver elutasítja, a beírt adatok a frissített űrlapon megmaradnak ([egyidejű írás](BIZTONSAG.md#egyidejű-írás)). Visszaküldéskor a célállapot és az összes későbbi állapot jóváhagyása törlődik, a korábbi állapotoké megmarad.

## Adatmodell

**Sablonállapot:**

- `ownerRoleNames: string[]`: felelős szerepek,
- `ownerRoleName`: az első felelős szerep,
- `completionPolicy: { mode, threshold? }`: teljesítési szabály.

**Példány:**

- `actors.states[].roleActors: { [szerep]: felhasználóazonosítók[] }`: szereplők szerepenként,
- `actors.states[].actor`: a szereplők uniója,
- `actors.states[].ownerRoleNames` és `completionPolicy`: a sablonból indításkor átvett értékek,
- `actors.approvals: [{ stateIndex, roleName, userId, decidedAt }]`: rögzített jóváhagyások.

Ezek JSON-mezők, külön Directus-collection nem tartozik hozzájuk.

## Állapotgép

A hozzáférési kontextus mezői: `activeRoleNames`, `stateOwnerRoleNames`, `completionPolicy`, `approvedRoleNames`, `pendingRoleNames`. A `canTransition` addig igaz, amíg a felhasználónak van függő felelős szerepe.

| Művelet | Viselkedés |
| --- | --- |
| `start` | A beadó a 0. lépésben beküldhet, ha az általa írható kötelező mezők ki vannak töltve |
| `approve`, `close-approve` | A jóváhagyó szerep a `roleName` mezőből vagy az egyetlen függő szerepből adódik. A jóváhagyás rögzítése után a teljesítési szabály dönt. Csak azokat a kötelező mezőket kéri, amelyeket az addigi lépések felelősei írhattak; egy későbbi szerep mezője nem akadály. Lezáráskor minden írható kötelező mező kell |
| `reject` | Lépéshez rendeltséget kér, így aki már jóváhagyott, az is visszaküldhet. A célállapottól kezdve minden jóváhagyást töröl, ezeket a javított ügynél újra meg kell adni |

Jóváhagyási részletek:

- Ha a szabály még nem teljesült, az állapot marad, és a `targetStateIndex` figyelmen kívül marad.
- Ha teljesült, a folyamat lép tovább vagy lezárul. Az `allowStatusJump` a jóváhagyó szerepre érvényes.
- Az ismételt jóváhagyás hatástalan: `200`, újabb írás nélkül. Ha mezőmódosítást is tartalmaz: `409 WORKFLOW_CONCURRENT_MODIFICATION`, mert a módosítás nem tárolódna.
- Több függő szerepnél a `roleName` kötelező: `400 WORKFLOW_APPROVER_ROLE_REQUIRED`.
- Nem függő szerepre: `400 WORKFLOW_ROLE_NOT_PENDING`.

A lezárás az utolsó üzleti állapotból a `close-approve` művelettel történik.

## Érvényesítés

Közzétételkor `400 WORKFLOW_CONFIGURATION_INVALID` a válasz ismeretlen vagy ismétlődő felelős szerepnél, hibás módnál vagy tartományon kívüli `at-least` küszöbnél.

Indításkor minden nem lezáró állapot minden felelős szerepéhez kell kiosztás. Az indító nem kerülhet jóváhagyói szerepbe.

## Felületek

**Sablonszerkesztő:**

- Állapotonként jelölőnégyzetek a felelős szerepekhez.
- Több felelős szerepnél szabályszerkesztő. A küszöböt a felelős szerepek száma korlátozza.
- Szerep átnevezésekor az állapotok hivatkozásai frissülnek, törlésekor kiürülnek.
- Az import és az export megőrzi a felelős szerepeket és a szabályokat.

**Űrlapnézet:**

- Párhuzamos állapotban a gombok fölött látszik, ki hagyta jóvá, és kire vár a folyamat.
- Egy függő szerepnél egyetlen jóváhagyó gomb van, többnél szerepenként külön gomb.
- A továbbküldés és a lezárás ablakában több függő szerepnél szerepválasztó jelenik meg.

**Indítóoldal:** a kötelező szerepek listája az összes állapot `ownerRoleNames` értékéből áll össze.

## Élő tagság

A címkéhez rendelt szerepek minden olvasáskor az aktuális tagság szerint oldódnak fel. Részletek: [BIZTONSAG.md](BIZTONSAG.md#élő-tagság).
