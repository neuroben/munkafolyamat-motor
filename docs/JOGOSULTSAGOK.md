# Jogosultságok

## Szerepkörök

Minden felhasználónak pontosan egy szerepköre van, a magasabb tartalmazza az alacsonyabbat.

| Művelet | Felhasználó | Szerkesztő | Admin | Szuperadmin |
| --- | --- | --- | --- | --- |
| Sablonlista, sablon megtekintése és indítása | ✓ | ✓ | ✓ | ✓ |
| Saját feladatok és példányok, kitöltés, jóváhagyás, hozzászólás | ✓ | ✓ | ✓ | ✓ |
| Saját profil és profilkép | ✓ | ✓ | ✓ | ✓ |
| Saját hozzárendelési minta, nyilvános minta használata | ✓ | ✓ | ✓ | ✓ |
| Sablon létrehozása, szerkesztése, közzététele, jogosultságai | | ✓ | ✓ | ✓ |
| Felhasználók, csoportok, szervezeti egységek, projektek kezelése | | | ✓ | ✓ |
| Más felhasználó szerepkörének módosítása | | | ✓ | ✓ |
| Belépési napló és megőrzési ideje | | | | ✓ |
| Egyetemi címtár (SAML / Shibboleth) beállítása | | | | ✓ |
| Belépés jelszóval | | | | ✓ |

**A szerepkör nem ad hozzáférést példányadathoz.** Egy példányt az lát, aki indította, vagy akinek a sablon szerint szerepe van benne. Ez a szerkesztőre és az adminokra is igaz.

A szerkesztő minden sablont szerkeszthet.

## Tényleges szerepkör

A kiosztható szerepkör helye a `directus_users.app_role` mező: `user`, `editor` vagy `admin`, alapértéke `user`. A szuperadmin nem tárolt érték, és nem osztható ki.

A tényleges szerepkört a `DirectoryService` ebben a sorrendben határozza meg:

1. **szuperadmin**, ha az e-mail-cím a `SUPERADMIN_EMAIL` értéke, vagy a Directus-szerepkör, illetve annak szülője `admin_access` policyhoz kapcsolódik;
2. **admin**, ha az e-mail-cím szerepel az `ADMIN_ALLOWLIST_EMAILS` listán;
3. egyébként az `app_role` értéke.

Az 1. és 2. esetben a szerepkör **zárolt**: a konfigurációból származik, a felületről nem módosítható. A `SUPERADMIN_EMAIL` a gyökér `.env` `ADMIN_EMAIL` értéke, ezt a fiókot a Directus az első indításkor hozza létre. Az első belépés menete: [EGYETEMI-SSO-BEKOTES.md](EGYETEMI-SSO-BEKOTES.md#2-szuperadmin-és-első-belépés).

A felhasználók kérései a backenden át, admin tokennel érik el a Directust, ezért a szerepköröket az alkalmazás érvényesíti, nem a Directus. Az alkalmazásbeli admin nem kap Directus-adminjogot.

## Képességek

| Szerepkör | Képességek |
| --- | --- |
| `user` | nincs |
| `editor` | `templates:edit` |
| `admin` | `templates:edit`, `users:manage`, `settings:manage` |
| `superadmin` | `templates:edit`, `users:manage`, `settings:manage`, `sso:manage`, `login-audit:manage` |

A megfeleltetés helye: `backend/src/modules/auth-core/authorization.ts`.

## Útvonalak védelme

A `backend/src/modules/http/routeAccess.ts` `ROUTE_ACCESS` táblája minden útvonaltípushoz szabályt rendel. A TypeScript hibát ad, ha egy útvonalnak nincs szabálya.

| Szabály | Jelentés |
| --- | --- |
| `public` | Nem kell munkamenet |
| `session` | Bármely bejelentkezett felhasználó, az elemszintű ellenőrzést a kezelő végzi |
| képesség | A szerepkörnek rendelkeznie kell vele |
| `own-or-users-manage` | A saját rekord, vagy `users:manage` képesség |
| `session-in-handler` | A kezelő maga válaszol, böngészős átirányítással |

Az ellenőrzés minden kérés kezelése előtt lefut. Válaszok:

| Helyzet | Válasz |
| --- | --- |
| Nincs munkamenet | `401 AUTHENTICATION_REQUIRED` |
| Munkamenet-tár vagy Directus nem elérhető | `503 SESSION_UNAVAILABLE` |
| Hiányzó `templates:edit` | `403 EDITOR_REQUIRED` |
| Hiányzó `users:manage` vagy `settings:manage` | `403 ADMIN_REQUIRED` |
| Hiányzó `sso:manage` vagy `login-audit:manage` | `403 SUPERADMIN_REQUIRED` |

A belépési napló olvasása, a lejárt sorok kézi törlése és a megőrzési idő kezelése kizárólag szuperadmin számára engedélyezett (`login-audit:manage`). A sima admin a felületen nem látja a menüpontot, közvetlen URL-lel vagy API-hívással sem fér hozzá.

## Felhasználói állapot

Csak `active` státuszú felhasználó dolgozhat a rendszerben.

- Belépéskor a nem aktív fiók `403 SAML_USER_INACTIVE` elutasítást kap.
- Futó munkamenetnél az `ActiveUserAuthContextResolver` ellenőrzi a státuszt. Nem aktív vagy törölt felhasználó munkamenete törlődik.
- A pozitív eredmény 30 másodpercig érvényes. Az admin felületen végzett módosítás azonnal üríti. Több API-példány esetén a többi példányon legfeljebb 30 másodperc a késés.

## Szerepkör-kezelés

Az admin a felhasználó adatlapján állítja be a szerepkört (`PATCH /api/admin/users/:userId/role`).

- Kiosztható érték: `user`, `editor`, `admin`; más érték, a `superadmin` is, `400 ROLE_INVALID`.
- A saját szerepkör nem módosítható (`403 OWN_ROLE_LOCKED`).
- Zárolt szerepkör (szuperadmin, listás admin) nem módosítható (`409 ROLE_LOCKED`).
- Saját fiók nem függeszthető fel és nem archiválható (`403 OWN_STATUS_LOCKED`).
- Zárolt szerepkörű fiók e-mail-címe nem módosítható, a fiók nem függeszthető fel és nem archiválható (`409 ROLE_LOCKED`). Neve, beosztása módosítható, felfüggesztett fiókja újra aktiválható. Csoportos műveletnél egyetlen zárolt fiók is a teljes kérést elutasítja.
- A szuperadmin és a listás adminok e-mail-címe más fióknak nem adható meg (`409 EMAIL_RESERVED`), mert a zárolt szerepkör a címhez kötődik.

Ezekből következik, hogy legalább egy aktív admin mindig marad, hiszen a módosítást végző admin megmarad. A szuperadmin jelszavas belépése nem függ az SSO-tól, így hibás SSO-beállítás mellett is van, aki javítsa.

Minden változást a `role_change_audit` tábla rögzít a módosító azonosítójával. A Directus aktivitásnaplója a szolgáltatásfiókot mutatja, ezért ez a napló a hiteles forrás.

## Sablonok láthatósága

| Végpont | Jog | Tartalom |
| --- | --- | --- |
| `GET /api/templates` | munkamenet | Azonosító, cím, leírás, létrehozó, dátum |
| `GET /api/templates/:id` | munkamenet | Aktív verzió, `permission_schema`, `field_rules` és `role_transition_settings` nélkül |
| `GET /api/templates/:id/editor` | `templates:edit` | Teljes szerkesztői adat a jogosultsági szabályokkal |

A példányok résztvevői a `GET /api/workflow-instances/:id` válaszban megkapják a példány sablonverziójának teljes vázlatát (`draftPayload`), a jogosultsági szabályokkal együtt. A frontend ebből jeleníti meg a szereplőket és az állapotokat. A válasz űrlapadata (`formData`) és előzményei a felhasználó számára látható mezőkre szűrtek.

Az a mező, amelyhez nincs jogosultsági szabály, rejtett. A szerver és a szerkesztőfelület ugyanígy értelmezi, ezért egy új mező addig nem látszik, amíg a Jogosultságok oldalon be nem állítják. A feltételes csoport egy mezőnek számít, a szabálya minden mezőjére érvényes.

## Címtár

A `GET /api/directory/users` minden bejelentkezett felhasználónak elérhető, mert a hozzárendeléshez és a nevek megjelenítéséhez kell. Mezői: azonosító, név, e-mail, beosztás, szervezeti egység, címkék, profilkép, `isActive`.

Az inaktív felhasználók `isActive: false` értékkel szerepelnek, mert a korábban lezajlott példányok nevei ebből jelennek meg. Szerepkör és részletes státusz csak az `/api/admin/*` végpontokon érhető el.

## Felület

A frontend a `GET /api/auth/me` válaszában kapott képességekből dolgozik.

- A `RequireCapability` védi a sablonszerkesztő, a jogosultsági és az admin oldalakat.
- A `TemplateList` a létrehozás és a szerkesztés gombját csak `templates:edit` képességgel mutatja.
- A navigáció Admin menüpontja `users:manage` képességhez kötött.
- Az admin oldal *Egyetemi címtár (SAML)* menüpontja `sso:manage` képességhez kötött.
- A felhasználó adatlapján a szuperadmin szerepköre megjelenik, de nem választható.

A frontend ellenőrzései a felületet alakítják, a védelmet a backend adja.

## Directus Studio

A `/cms` és a `/directus` útvonal a Directus Studiót szolgálja ki. A backend ezekhez nem ad admin tokent, a Directus saját belépése védi őket. Az elérésük hálózati korlátozását a telepítési környezet tűzfala vagy TLS-proxyja végezheti.
