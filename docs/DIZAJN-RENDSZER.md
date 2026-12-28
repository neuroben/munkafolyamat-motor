# Dizájnrendszer

A felület oldalanként áll át az új, visszafogott megjelenésre. Ez a leírás a kész minta, a kérelemindító oldal alapján rögzíti a szabályokat és a felhasználható elemeket.

**Minta:** `frontend/src/pages/StartInstance.tsx`, a hozzá tartozó ablakok: `DirectoryAssignmentModal.tsx` és `ConfirmDialog.tsx`. Keresővel és lapozóval ellátott listához a `TemplateList.tsx`, oldalsávos űrlaphoz a `FormViewer.tsx` a minta. A közös stílusok a `frontend/src/index.css` fájlban vannak.

## Alapelvek

1. **Egy oldal, egy fő feladat.** Oldalanként egy kitöltött főgomb van, minden más művelet halkabb.
2. **Fokozatos feltárás (progressive disclosure).** Elsőre csak az látszik, ami az azonosításhoz és a döntéshez kell. A leírás `InfoTooltip`-be, a ritkán használt funkció szöveges gomb mögé kerül.
3. **Gyors áttekinthetőség (scannability).** A lista a sorok neveit végigfutva is érthető, soronként egy hangsúlyos szöveg van.
4. **Vizuális hierarchia.** A név a leghangsúlyosabb, utána a sor fő művelete következik. A metaadat és a másodlagos művelet halvány.
5. **Kompakt, jól olvasható sorok (information density).** Egy listasor asztali nézetben 48–56 px magas.
6. **Kevés szöveg (minimalist design).** Minden látható szövegnek legyen feladata. Az egyszerűsítés nem mehet a megkülönböztethetőség rovására: az eltérő típusú információ külsőre is térjen el. Ami minden sorban ismétlődik, az ikon vagy kattintható név is lehet.
7. **Az összetartozó adatok egymás mellett vannak.** A tartalom szélessége a feladathoz igazodik, nem a képernyőhöz.
8. **Vonalak dobozok helyett.** A tagolást térköz, címsor és vékony elválasztó adja, nem egymásba ágyazott kártyák.
9. **Az átalakítás nem vesz el funkciót, és nem cserél le jól működő mintát.** Az új színek, betűk és elemek önmagukban nem indokolják egy bevált interakció megváltoztatását. Ha valami kimaradna, arról előbb dönteni kell.

## Oldalszélességek

| Oldaltípus | Szélesség |
| --- | --- |
| Bejelentkezés | 420 px |
| Egyszerű adatbevitel | 640 px |
| Szöveges tartalom | 760 px |
| Űrlapkitöltés oldalsávval | 1120 px (760 px űrlap, 320 px oldalsáv) |
| Folyamat indítása | 960–1040 px |
| Lista | 1200 px |
| Adminfelület | 1200–1400 px |
| Összetett táblázat | 1600 px |
| Sablonszerkesztő | 1600 px |

Jelenleg négy szélesség létezik: `--app-width-flow` (960 px, `app-page--flow` osztály), `--app-width-form` (1120 px, `app-page--form` osztály), `--app-width-list` (1200 px, `app-page--list` osztály) és `--app-width-wide` (1600 px, `app-page--wide` osztály). Új szélességhez ugyanígy készüljön `--app-width-*` változó és `app-page--*` osztály.

## Oldalváz

```tsx
<div className="app-page--flow app-flow">
  <header className="mb-4">
    <h1 className="h3 mb-1">{title}</h1>
    <p className="text-muted mb-0">{description}</p>
  </header>

  <section aria-labelledby="actors-title">
    <h2 id="actors-title" className="h5 mb-2">{sectionTitle}</h2>
    {/* tartalom */}
  </section>

  <div className="d-flex flex-wrap justify-content-end gap-2 mt-4">
    <button type="button" className="btn btn-outline-secondary">{t('common.cancel')}</button>
    <button type="button" className="btn btn-primary">{mainAction}</button>
  </div>
</div>
```

- Az `app-page--flow` a szélességet és a középre igazítást adja, az `app-flow` a gombok és mezők új stílusát. Az `app-flow` nélküli oldalak a régi stílust tartják meg, ezért az átállás oldalanként haladhat.
- A cím a feladat vagy a sablon neve. Külön fejléckártya nem kell.
- A szakasz másodlagos műveletei a szakaszcímmel egy sorban, jobb oldalon vannak.

## Gombok

| Szerep | Osztály | Példa |
| --- | --- | --- |
| Fő művelet, oldalanként és ablakonként egy | `btn btn-primary` | Kérelem indítása |
| Kilépés, visszavonás | `btn btn-outline-secondary` | Mégse |
| Megnyitott panel saját művelete | `btn btn-outline-primary` | Mentés |
| Lista sorának fő művelete | `btn btn-outline-primary btn-sm` | Kérelem indítása a sablonlistában |
| Lista sorának másodlagos művelete | `btn btn-link btn-sm` ikonnal | Szerkesztés (ceruza) |
| Egyetlen művelet a sorban, vagy művelet a szakaszcím mellett | `btn btn-link btn-sm` | Hozzárendelés, Betöltés |
| Törlés sorban | `btn btn-link btn-sm app-flow__danger` | Törlés |
| Törlés megerősítése ablakban | `btn btn-danger` | Törlés |

- A szöveges gomb rámutatáskor aláhúzást kap, hátteret nem, mert az kilógna a sorból.
- A főgomb a sor jobb szélén áll, balra tőle a **Mégse**.
- A felirat a műveletet nevezi meg („Törlés”), nem „OK”.
- A lista sorában lévő fő művelet nem kitöltött gomb, mert húsz sorban elnyomná a neveket és az oldal főgombját.
- Csak ikonból álló gomb `aria-label` és `title` értéket is kap.
- Ha több sorban azonos felirat szerepel, az `aria-label` a sor nevét is tartalmazza: `Hozzárendelés: Vezetői jóváhagyó`.

## Táblázatok és listák

- Az elválasztóvonal és a rámutatás háttere végigér, a szöveg `--app-row-inset` (0,85 rem) távolságra van a sor szélétől. A fölöttük lévő gombok ugyanehhez a vonalhoz igazodnak.
- A sor neve félkövér. Ha az elem megnyitható, a név a hivatkozás, külön „Megtekintés” gomb nem kell.
- A leírás `InfoTooltip`-be kerül a név mellé. A keresés a leírásban is keres.
- Az azonosításhoz szükséges kiegészítő adat (például az e-mail-cím) a név alatt áll, kisebb, `text-muted` szöveggel.
- A metaadat (létrehozó, dátum) kisebb és halvány. Azt az oszlopot, amely csak a szerkesztőknek mond valamit, csak ők látják. Dátumból a nap elég, ha az időpont nem számít.
- A művelet a jobb szélen van, a fő művelet az utolsó. Oszlopcíme `visually-hidden`, így a képernyőolvasó felolvassa.
- A rendezhető oszlop fejléce `aria-sort` értéket kap. Ha a fejléc keskeny képernyőn is kell a rendezéshez, gombsorként marad meg.
- Az üres érték halvány szöveg: „Nincs kiválasztva”.
- Keskeny képernyőn a fejléc eltűnik, a kiegészítő adat a név alá kerül, a művelet a jobb szélen marad. A határ két-három oszlopnál 576 px, többnél 768 px.

A közös stílust az `app-flow-table` osztály adja: `table table-hover align-middle app-flow-table`. Az oszlopok szélessége és a keskeny képernyős elrendezés az oldal saját osztályába kerül (`app-start-instance__table`, `template-list__table`).

## Lenyíló panel

A mentett összerendelések listája és a mentés űrlapja a szakaszcím alatt nyílik meg.

- Bal oldalon 3 px-es sáv jelzi, nincs háttere és kerete (`app-start-instance__panel`).
- Egyszerre egy panel lehet nyitva, a gombja `aria-expanded` értéket kap.
- A gomb csak akkor látszik, ha van mit megnyitni.
- A sorok alacsonyak, vékony vonal választja el őket.

## Űrlapoldal

A `FormViewer.tsx` elrendezése, a stílusai a `FormViewer.css` fájlban vannak.

- Bal oldalon az űrlap, alatta az állapottörténet, jobb oldalon a részletek, a résztvevők és a hozzászólások. 992 px alatt egymás alá kerülnek: űrlap, oldalsáv, történet.
- **Műveletsáv** (`app-action-bar`, a sablonszerkesztőben is ez van). A gombok az oldal aljához tapadó sávban vannak, így hosszú űrlapnál is elérhetők. Bal oldalon a kilépés és a „Mentetlen módosítások” jelzés, jobb oldalon a fő művelet az utolsó.
- A **Mentés** csak akkor kitöltött gomb, ha nincs mellette beadás vagy elfogadás.
- A résztvevők listája a folyamat sorrendjét követi, az aktuális lépést kitöltött pont, félkövér név és `aria-current="step"` jelöli.
- A más által kitöltendő mező a helyén marad, halvány háttérrel (`--app-soft-bg`).
- **Lista** (`FormListTemplates.tsx`, a sablonszerkesztő előnézete is ezt használja). Az elemeket vékony vonal választja el. Fejlécükben bal oldalon a sorszám („1. elem”), jobb oldalon a fel-le nyíl és a **Törlés** áll. A rövid mezők párban, a hosszúak, a fájlmezők és a csoportok teljes szélességben jelennek meg, 576 px alatt minden egymás alá kerül. Az új elem gombja megnevezi a listát („Új elem: Tételek”). A listán belüli lista behúzva, függőleges vonallal, halkabb címmel és gombbal jelenik meg, a számozása követi a külső elemét („2.1. elem”). Ha az elem egyetlen érték, a gombok a mezővel egy sorban vannak. Nyilak csak legalább két elemnél, gombok csak szerkeszthető listánál látszanak.
- Az állapottörténet függőleges idővonal, eseményenként egy ponttal. Az esemény típusa (`StatusBadge`) és az ügy állapota külön elem. A kiinduló és a célállapot csak tényleges váltásnál látszik együtt („Beadás → Jóváhagyás”).
- A történetben a megjegyzés mindig látszik, a módosított mezők lenyithatók.
- A technikai adatok mindenkinek elérhetők, összecsukva.

## Sablonszerkesztő

A `TemplateBuilder.tsx` elrendezése, a stílusai a `TemplateBuilder.css` fájlban vannak.

- Felül a sablon neve és leírása, alatta a szerepkörök és a folyamat lépései, legalul az űrlap mezői és az előnézet. 1200 px alatt minden egymás alá kerül.
- **Szerepkörök.** Egy táblázat mutatja a nevet és az alapértelmezett hozzárendelést. Egyszerre egy sor szerkeszthető. A szerepkör törlése a sorban van, a hozzárendelésé a kiválasztó ablakban, így a kettő nem keverhető össze. Az azonosító az első névből képződik, átnevezéskor nem változik.
- **Folyamat lépései.** Ugyanolyan táblázat, mint a szerepköröké: egyszerre egy sor szerkeszthető, a többi sima szöveg. A név előtt a sorszám áll, szerkesztéskor a felelősök jelölőnégyzetek. A befejezés szabálya csak legalább két felelősnél látszik, a lehetőségeket a felirat melletti `InfoTooltip` magyarázza el, a szükséges jóváhagyások száma mentéskor nem lehet több a felelősöknél. A szerkesztőben a felirat „lépés”, a futó kérelemnél „állapot”.
- **Mezők.** Csukott állapotban egy sor: név, típus, „Kötelező” jelzés. Áthelyezni a nyilakkal vagy a fogantyúval lehet. A mező kulcsa az első mentésig követi a nevet, utána rögzített, ezt a szerver is ellenőrzi.
- **Feltételes csoport.** Egy jelölőnégyzet, amely bejelölve további mezőket mutat, ezek az űrlapon behúzva, függőleges vonallal jelennek meg. Csoportba nem tehető másik csoport.
- **Mezőtípusok neve.** A vezérlőelem magyar szakneve: egy válaszhoz „Választógomb” vagy „Legördülő lista”, több válaszhoz „Jelölőnégyzet-csoport”, igen/nem kérdéshez „Jelölőnégyzet”.
- **Új mező jogosultsága.** Rejtett, amíg a Jogosultságok oldalon be nem állítják. Mentéskor az üzenet jelzi, hány mezőt nem lát senki.
- Az előnézet széles képernyőn görgetés közben is látszik. Saját görgetősávja nincs, az oldallal együtt gördül.
- A mentés gomb új sablonnál „Sablon mentése”, meglévőnél „Új verzió mentése”, és csak módosítás után aktív.

## Jogosultságok

A `TemplatePermissions.tsx` elrendezése, a stílusai a `TemplatePermissions.css` fájlban vannak.

- Egyszerre egy szerepkör jogosultságai látszanak. A mezők a sorok az űrlap sorrendjében, a lépések az oszlopok, mert mező sok van, lépés kevés. A fejléc görgetéskor a képernyőn marad. Ötnél több oszlopnál a táblázat vízszintesen görgethető, ekkor a mezőnevek oszlopa rögzített.
- Az első, „Minden mező” sor egy lépés összes mezőjét állítja. Eltérő értékeknél „Vegyes” olvasható benne.
- A cella szövegként olvasható, kerete csak rámutatáskor vagy fókusznál van. Az ikon és a szín is jelöl: a „Rejtett” halvány, az „Írás” kiemelt.
- A normalizált séma összecsukva, a táblázat alatt van. Hibás JSON mentésekor magától kinyílik.
- 992 px alatt a lépések a mező neve alá kerülnek.

## Beviteli mezők

- A mező szélessége a várható tartalomhoz igazodik. Névhez 20 rem (320 px) elég.
- A dátum- és számmező legfeljebb 14 rem széles.
- A címke a mező fölött van, a helyőrző nem helyettesíti. Keresőmezőnél elég az `aria-label`.
- Rövid űrlapnál a mező, a jelölőnégyzet és a gomb egy sorban van, keskeny képernyőn egymás alá törik.

## Párbeszédablakok

| Eset | Megoldás |
| --- | --- |
| Visszavonhatatlan művelet megerősítése | `ConfirmDialog` |
| Személy vagy csoport kiválasztása szerepkörhöz | `DirectoryAssignmentModal` |
| Egy művelet, űrlapmezőkkel vagy nélkülük | `ActionDialog` |
| Ettől eltérő felépítésű ablak | `useModalDialog` hook és `app-dialog` osztályok |

Böngészős `window.confirm`, `alert` és `prompt` nem használható.

### Megerősítés

```tsx
{itemToDelete && (
  <ConfirmDialog
    title={t('…deleteTitle')}
    confirmLabel={t('…delete')}
    onConfirm={() => void handleDelete(itemToDelete)}
    onClose={() => setItemToDelete(null)}
  >
    <p className="mb-0">{t('…deleteConfirm', { name: itemToDelete.name })}</p>
    <p className="text-muted mt-2 mb-0">{t('…deleteConsequence')}</p>
  </ConfirmDialog>
)}
```

- A kérdés és a következmény külön sorban van. A következmény csak akkor jelenik meg, ha van.
- A fókusz a **Mégse** gombon indul.
- Megerősítéskor az ablak előbb bezárul, utána fut le az `onConfirm`. Az eredményt toast jelzi.

### Ablak egy művelettel

```tsx
{isRejectOpen && (
  <ActionDialog
    title={t('formViewer.reject')}
    confirmLabel={t('formViewer.reject')}
    confirmVariant="danger"
    isWide
    isBusy={isSending}
    initialFocusRef={commentRef}
    onClose={() => setIsRejectOpen(false)}
    onConfirm={() => void handleReject()}
  >
    {/* mezők */}
  </ActionDialog>
)}
```

- Az ablak a művelet után nyitva marad, a hívó zárja be, ha a művelet sikerült. Hiba esetén így a beírt szöveg megmarad.
- Az `isBusy` a művelet idejére letiltja a gombokat és az Esc billentyűt.
- Az `isWide` a mezőket tartalmazó ablaké, a rövid kérdés a keskeny méretben marad.
- A `ConfirmDialog` erre épül, de a művelet előtt bezár.

### Minden ablakra érvényes

- Az ablak 600 px széles, a megerősítés (`app-dialog--confirm`) 440 px.
- A hook az első mezőre teszi a fókuszt, bent tartja a Tabot, Escre bezár, letiltja a háttér görgetését, és bezáráskor visszaadja a fókuszt.
- A hook csak akkor működik jól, ha az ablak a megnyitáskor kerül a DOM-ba, ezért feltételesen kell megjeleníteni.
- Legördülő listához az `AppSelect` vagy a natív `form-select` való, saját stílus nem kell. A lista sorai kb. 31 px magasak, a kiválasztott elemet pipa jelöli, a háttérszín csak a mutató alatti sort. A natív lista formázását a Chrome és az Edge támogatja, más böngésző a sajátját mutatja.
- Az `AppSelect` lenyitott listájában a nyilak léptetnek, az Esc csak a listát zárja be, az ablakot nem.
- Hosszú listánál csak a találatok görgetődnek, a kereső és a gombok a helyükön maradnak (`app-picker__*`).

## Állapotszínek

Az állapotot és az eseményt a `StatusBadge` mutatja. A `tone` a jelentést adja meg, nem a színt, és az egész alkalmazásban ugyanazt jelenti:

| `tone` | Szín | Jelentés | Példa |
| --- | --- | --- | --- |
| `neutral` | szürke | Még nem vagy már nem aktív, döntés nélküli esemény | Piszkozat, Mentve, Inaktív |
| `info` | kék | Folyamatban van, továbbküldve | Beadva, jóváhagyásra váró lépés, Feltöltés |
| `success` | zöld | Sikeres, lezárult, aktív | Elfogadva, Lezárva, Aktív |
| `warning` | borostyán | Figyelmet kér, eltér a szokásostól | Átugorva, mentésre váró fájl, mentetlen módosítás |
| `danger` | piros | Elutasítás, hiba, törlés | Elutasítva, sikertelen belépés |

- A kérelem állapotának színét a `getStatusTone` adja, így a feladatlistában és az űrlapon azonos.
- A hat színtéma ezeket nem változtatja meg, csak a világos és a sötét mód.
- A szín mellett mindig van felirat. Bootstrap `badge`, `text-bg-*` és `text-success` osztály állapothoz nem használható.
- Szöveg színezéséhez az `app-tone-text app-tone--*` osztálypár való.

## Színek és méretek

Színkód nem kerül a komponensekbe vagy az új stílusokba, csak változó. Így a hat színtéma (kék, zsálya, homok, szilva, terrakotta, grafit) világos és sötét módban is működik.

| Változó | Használat |
| --- | --- |
| `--app-btn-outline-primary-text` | Kiemelőszín: főgomb háttere, szöveges gomb, fókuszgyűrű |
| `--app-btn-outline-danger-text` | Törlés |
| `--app-page-bg` | Ablak háttere, kitöltött gomb felirata |
| `--app-soft-bg` | Kijelölt vagy rámutatott elem háttere |
| `--app-soft-color` | Halvány felirat |
| `--app-border-soft` | Elválasztóvonal |
| `--app-border-strong` | Mezők és másodlagos gombok kerete, a panel sávja |
| `--app-radius-sm` | Gombok és mezők lekerekítése |
| `--app-control-height`, `--app-control-height-sm` | Vezérlők magassága |
| `--app-row-inset` | Sorok belső margója |

## Szóhasználat

| Kifejezés | Jelentés |
| --- | --- |
| Hozzárendelés | Egy szerepkörhöz választott személy vagy csoport |
| Összerendelés | Az összes szerepkör elmentett hozzárendelése együtt |
| Kérelem indítása | Új példány létrehozása sablonból |
| Beadás | Az elindított és kitöltött kérelem továbbküldése az első jóváhagyónak |
| Szereplők | A folyamatban részt vevő szerepkörök |
| Résztvevők | A folyamat lépései és a hozzájuk rendelt személyek egy konkrét kérelemben |

- Egy fogalomnak egy neve van a gombon, a címben és az üzenetben is.
- A megjegyzés rövid: „Megosztva”, nem „mindenki használhatja”. Ami a helyzetből következik, azt nem kell kiírni.
- A dátum és az időpont a `formatDateTime` függvénnyel jelenik meg, percre pontosan, a hét napja nélkül.
- Minden szöveg fordítási kulcs. A kulcs a `types.ts`, `hu.ts` és `en.ts` fájlba is bekerül, a feleslegessé vált kulcs mindháromból törlődik.

## Egy oldal átállítása

1. Írd össze az oldal funkcióit, és jelöld ki az egyetlen fő műveletet.
2. Tedd a gyökérelemre az `app-flow` osztályt és a szélesség osztályát.
3. A kártyák helyére címsor és térköz kerüljön, a ritka funkciók szöveges gomb mögé.
4. Cseréld le a böngészős üzeneteket és az egyedi ablakokat a közös elemekre.
5. Rövidítsd a szövegeket, és igazítsd őket a szóhasználathoz.
6. Töröld a feleslegessé vált stílusokat és fordítási kulcsokat. Előtte keress rá, mert más oldal is használhatja őket.
7. Írj vagy igazíts tesztet a fő műveletre és a megerősítésekre.

**Ellenőrzés:**

- [ ] A korábbi funkciók mind elérhetők.
- [ ] Asztali és 390 px-es szélességen sem lóg ki semmi.
- [ ] Világos és sötét módban, legalább egy másik színtémával is olvasható.
- [ ] Billentyűzettel végigjárható, a fókusz látszik.
- [ ] Üres, betöltési és hibás állapotban is érthető.
- [ ] Magyarul és angolul is elfér a szöveg.
- [ ] A `npm run lint`, az `npm test` és az `npm run build` hibátlan.

## Az átállás állapota

A szélesség oszlop a fenti táblázatból levezetett javaslat, az oldal átalakításakor véglegesíthető.

| Oldal | Szélesség | Állapot | Mire kell figyelni |
| --- | --- | --- | --- |
| `StartInstance.tsx` | 960 px | Kész | – |
| `TemplateList.tsx` | 1200 px | Kész | – |
| `TaskList.tsx` | 1440 px | Kész | Saját eszköztára és kerettel ellátott táblázata van, ezek maradnak |
| `FormViewer.tsx` | 1120 px | Kész | A nyomtatási beállítások ablaka saját méretet használ |
| `TemplateBuilder.tsx` | 1600 px | Kész | Űrlapszakaszok nincsenek, ez külön döntés volt |
| `TemplatePermissions.tsx` | 1200 px | Kész | – |
| `AdminUsers.tsx` | 1400 px | Hátravan | Három `window.confirm`, két egyedi ablak, sok kártya |
| `AdminSsoSection.tsx` | az adminoldal része | Hátravan | Egy `window.confirm` |
| `Profile.tsx` | 640 px | Hátravan | Kártyák |
| `Login.tsx` | 420 px | Hátravan | – |
| `NotFound.tsx`, `WorkflowFileAccessDenied.tsx` | 760 px | Hátravan | – |

A nyomtatási nézet (`FormPrintPreview.tsx`) nem része az átállásnak, mert a papír méretéhez igazodik.
