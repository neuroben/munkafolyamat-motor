# Olvasottság és változáskiemelés

Ha egy űrlap visszakerül valakihez, az látja, mely mezők változtak a legutóbbi megnyitása óta. A változások az űrlapon kiemelve jelennek meg, a kiemelés kikapcsolható.

## Működés

**Tárolás.** Az `instance_view` collection mezői: `instance_id`, `user_id`, `last_seen_at`. A `(instance_id, user_id)` pár egyedi. A példány vagy a felhasználó törlésekor a rekord is törlődik.

**Írás.** A `WorkflowInstanceService` megnyitáskor beolvassa a felhasználó rekordját, kiszámítja a változásokat (`changedSinceSeen`), majd frissíti a `last_seen_at` értékét. Mentés és döntés után a visszaadott űrlap számít megnyitásnak. A megjegyzések és a fájlok kérései nem módosítják a rekordot. A lépés hibája nem akadályozza a megnyitást, ilyenkor a válasz `{ seenAt: null, fields: [] }`.

**Változások számítása.**

- A `last_seen_at` utáni előzménybejegyzések számítanak, a felhasználó saját módosításai nélkül.
- A bejegyzések `changedFields` kulcsai és a `fileChanges` mezőútvonalai adják a változást.
- A korábbi értékek az előzmények visszajátszásából jönnek.
- Csak a `visibleFieldKeys` listán lévő kulcsok kerülnek a válaszba, így rejtett mező nem szivárog ki.
- A címkék a `schema_json` címeiből származnak.

**Megjelenítés.**

- A `useFormViewerPageHook` adja a `changedSinceSeen` adatot és a `showChangedHighlights` kapcsolót.
- A változott mezők az `fw-changed-field` osztályt kapják (`utils/changedFieldHighlights.ts`) és egy magyarázó megjegyzést.
- A kapcsoló és a számláló az űrlap fölött jelenik meg.
- A nyomtatási nézetben nincs kiemelés.

## Viselkedés

- A kiemelés felső szintű: egy tömb vagy fájlmező változásakor az egész blokk kiemelt, a részletek az előzményekben látszanak.
- Az első megnyitásnál nincs kiemelés.
- A rekord felhasználónként és példányonként egy.
