# Biztonság

A rendszer biztonsági szabályai és műszaki megvalósításuk. A szerepkörökről a [JOGOSULTSAGOK.md](JOGOSULTSAGOK.md) szól.

## Adathozzáférés

- A böngésző nem éri el a Directus adatait, minden adat a saját `/api` végpontokon jön. A Directus saját felülete a `/cms` és a `/directus` útvonalon érhető el, külön Directus-belépéssel.
- A backend admin tokennel kérdez, de a lekérdezéseket rögzíti, a kliens nem ad meg mezőket, szűrőket vagy kapcsolatokat.
- A `/cms` és a `/directus` útvonalhoz a backend nem ad admin tokent. A kérés csak a beállított Directus-címre mehet, más gépnevet az útvonalban nem lehet megadni (`buildUpstreamUrl`).
- Az alkalmazás munkamenet-sütijét a backend egyetlen továbbított kérésben sem adja át a Directusnak.

## Munkamenet

- Munkamenet sikeres SSO-belépéssel, vagy a szuperadmin jelszavas belépésével jön létre. Más belépési mód nincs.
- A szuperadmin jelszavát az API konstans idejű összehasonlítással ellenőrzi; egy IP-címről 15 percen belül 5 hibás próbálkozás után 15 percre zárol. Részletek: [SSO-MUKODES.md](SSO-MUKODES.md#szuperadmin-jelszavas-belépése).
- Az SSO-beállítás csak `sso:manage` képességgel (szuperadmin) olvasható és módosítható. Az SP titkos kulcsa az adatbázisban van, és egyik API-válaszban sem szerepel.
- A munkamenet Redisben van, a süti `HttpOnly`.
- A `SameSite` alapértéke `lax`. Élesben a `docker-compose.sso.yml` bekapcsolja a `Secure` jelzőt.
- Nem aktív vagy törölt felhasználó munkamenete megszűnik.

## Sablonok

- Sablon csak a `POST /api/templates` és a `POST /api/templates/:id/publish` végponton hozható létre vagy módosítható, mindkettő `templates:edit` képességet kér.
- A létrehozás és a közzététel ugyanazt az érvényesítést futtatja a szereplőkre.
- A sablon és a 0. verzió együtt jön létre: hiba esetén a verziórekord törlődik.
- Az első mentéshez nem kell jogosultsági szabály, mert azokat a jogosultsági oldalon állítja be a szerkesztő.
- Mezőket tartalmazó verzió `field_rules` nélkül nem tehető közzé: `400 TEMPLATE_PERMISSION_SCHEMA_REQUIRED`.
- Mentéskor a válasz megnevezi azokat a lépéseket és mezőket, amelyek miatt egy ügy elakadna. Ilyen sablonból nem indítható példány.
- Egy sablon közzététele folyamaton belül sorba rendezett (`withWriteLock`). Egyidejű közzétételnél a vesztes `409 TEMPLATE_VERSION_CONFLICT` választ kap.

## Mezőjogosultságok

- A jogosultság alapértéke a tiltás: a `normalizeFieldRules` minden szerep, állapot és mező hármast `hidden` értékkel indít. Ismeretlen szerepre, állapotra vagy mezőre vonatkozó szabály hatástalan.
- A válasz nem tartalmaz rejtett értéket: a `formData` a látható mezőkre szűrt, az előzményekből a rejtett mezők kimaradnak, a hozzájuk tartozó fájlnevekkel együtt.
- A szerveroldali ellenőrzés a szűretlen állapottal dolgozik (`loadAuthorizedInstanceState`), ez a függvény nem ad vissza adatot a kliensnek.
- Ha a beküldésből hiányzik egy nem írható mező, az változatlan marad. Eltérő értékű, nem írható mező esetén a válasz `403 WORKFLOW_PERMISSION_DENIED`.

## Egyidejű írás

A felület minden mentéssel és döntéssel elküldi a betöltött példány `date_updated` értékét (`expectedDateUpdated`). Ha közben más módosította a példányt, a válasz `409 WORKFLOW_CONCURRENT_MODIFICATION`, és nem íródik semmi. Így senki nem írhat felül olyan adatot, és nem dönthet olyan állapotról, amelyet nem látott.

- A felület ilyenkor betölti a friss állapotot, és mezőnként visszateszi rá a mentetlen módosításokat. A küldést a felhasználónak meg kell ismételnie.
- Ha ugyanazt a mezőt mások is átírták, a felhasználó változata marad az űrlapon, a másik értéket az oldal kiírja. Fájlmezőnél mindkét fél fájljai megmaradnak.
- Ha a mező már nem írható, az oldal kiírja a be nem került szöveget.
- Az `expectedDateUpdated` nélküli API-hívás csak a kérés beolvasása és írása közötti módosítástól véd.

Az írás a `date_updated` mezőre szűrt feltételes frissítés. A Directus ezt nem egyetlen lépésben végzi, ezért egy példány írásait a backend folyamaton belül sorba rendezi (`withWriteLock`). Több párhuzamos backend-folyamatnál ez a sorba rendezés nem érvényesül.

## Példány indítása

Az indításkor a backend a címtárral ellenőriz minden hozzárendelést. Ha a címtár nem érhető el, a művelet leáll: `503 DIRECTORY_UNAVAILABLE`.

| Eset | Válasz |
| --- | --- |
| Ismeretlen vagy nem aktív felhasználó | `WORKFLOW_ASSIGNEE_UNKNOWN` |
| Ismeretlen csoport, szervezeti egység vagy projekt | `WORKFLOW_ASSIGNMENT_SOURCE_UNKNOWN` |
| A megadott tag nem tagja a csoportnak | `WORKFLOW_ASSIGNEE_NOT_A_MEMBER` |
| Kötelező szerephez nincs aktív tag | `WORKFLOW_ASSIGNEE_REQUIRED` |
| Az indító jóváhagyói szerepbe kerülne | `403 WORKFLOW_SELF_APPROVAL_FORBIDDEN` |
| A sablonból indított ügyet nem lehetne befejezni | `400 WORKFLOW_TEMPLATE_NOT_STARTABLE`, az okok listája: [API-LEIRAS.md](API-LEIRAS.md#post-apitemplates) |

Üres taglista egy címkénél a címke összes tagját jelenti, ezt a szerver oldja fel.

## Élő tagság

A példány az indításkor szerepenként tárolja a kiosztás forrását (`actors.states[].roleAssignmentSources`).

- A csoporthoz, szervezeti egységhez vagy projekthez rendelt szerepek minden olvasáskor az aktuális tagság szerint oldódnak fel, gyorsítótár nélkül. Aki belép, azonnal hozzáfér, aki kilép, azonnal elveszíti a hozzáférést.
- A Feladatok lista az adatbázisban csak előszűr a `participant_refs` mezővel, a felhasználó aktuális címkéi szerint. Minden találatra ugyanaz a hozzáférési szabály fut le, ezért a kilépett tag példányai nem jelennek meg.
- A rögzített jóváhagyások érvényesek maradnak, az előzmények nem íródnak át.
- Inaktív címke senkire nem oldódik fel. Ismeretlen címke vagy címtárhiba esetén a címkés szerep üres.
- A név szerinti (`user`) kiosztás az indításkori listát használja. Forrásadat nélküli példány szintén.
- Az indító a 0. lépés után csak olvashat, akkor is, ha az élő tagság jóváhagyói szerepbe tenné.

## Fájlok

- Fájl csak két úton érhető el, mindkettő munkamenethez kötött.
- A munkafolyamat-csatolmány letöltése mezőjogosultságot ellenőriz. A válasz nem gyorsítótárazható.
- A profilkép a `GET /api/users/:userId/avatar` címen érhető el. A fájlt a backend a felhasználói rekordból olvassa, kliens által megadott fájlazonosítót nem fogad el.
- A feltöltött munkafolyamat-fájlok a `workflow-attachments/<instanceId>` mappába kerülnek.
- Mentés nélkül maradt fájlt óránkénti takarítás töröl, a lejárat alapértéke 24 óra.
- Mentés előtt a fájlt csak a feltöltője éri el.

## Belépési napló

Minden belépési kísérlet bekerül a `saml_login_audit` táblába. A napló írásának hibája nem akadályozza a belépést. Részletek: [SSO-MUKODES.md](SSO-MUKODES.md#belépési-napló).

## Korlátok

- A közzététel sorba rendezése folyamatonként érvényes. Több API-példány esetén nincs adatbázis-szintű egyediség a `version_number` mezőn sablononként.
- A `reject` művelet bármely korábbi állapotra visszaléphet.
- A résztvevők a példányválaszban megkapják a sablonverzió vázlatát a jogosultsági szabályokkal együtt, lásd [JOGOSULTSAGOK.md](JOGOSULTSAGOK.md#sablonok-láthatósága).
