# Architektúra

A rendszer kliens-szerver felépítésű webalkalmazás. A saját kód két részből áll: egy React egyoldalas alkalmazásból és egy Fastify átjáróból. Az adatok a Directus kezelésében, PostgreSQL-ben vannak. A böngésző kizárólag az átjárón keresztül jut adathoz, az átjáró pedig minden kérésnél érvényesíti a jogosultságokat.

## Komponensek

```text
[Böngésző: React alkalmazás]
          |
          v
[edge-nginx]
    |            |
    | /          | /api/, /cms/, /directus/
    v            v
[frontend]   [Fastify átjáró] ------> [Redis: munkamenetek]
                 |      |
                 |      +-----------> [SAML IdP]
                 v
             [Directus] ------------> [PostgreSQL + PostGIS]
```

### Frontend

| Feladat | Hely |
| --- | --- |
| Oldalak | `pages/` |
| Újrahasznosítható felületi elemek | `components/` |
| Oldalszintű logika | `hooks/` |
| API-hívások | `api/` |
| Közös állapot | `context/`, `i18n/`, `theme/` |
| Útvonalak | `router/` |

Az útvonalkezelést a `react-router` data routere végzi. Az útvonalfa a `router/routes.tsx`, az URL-minták és a linképítők a `router/paths.ts` fájlban vannak.

A felhasználó adatait és képességeit a `UserContext` tartja. Ez a munkamenetet a `GET /api/auth/me` végpontról olvassa, és csak bejelentkezett felhasználónak tölti be a címtárat.

### Backend

A backend egyetlen HTTP-belépési ponttal rendelkező átjáró. A feladatai:

- munkamenet-kezelés Redisben,
- SAML-belépés,
- útvonalankénti jogosultság-ellenőrzés,
- munkafolyamat-logika: állapotátmenetek, mezőjogosultságok, párhuzamos szerepek,
- sablonok, felhasználók és fájlok kezelése.

A Directus felé admin tokennel fordul, a lekérdezéseket a backend rögzíti. A kliens nem ad meg mezőket vagy szűrőket.

### Külső szolgáltatások

| Szolgáltatás | Szerep |
| --- | --- |
| Directus | Adatkezelés, fájltárolás, adminisztrációs Studio |
| PostgreSQL + PostGIS | Adatbázis |
| Redis | Munkamenetek, SAML relay-állapot, Directus-gyorsítótár |
| SAML IdP | Felhasználók hitelesítése |

## Rétegek

### Frontend

1. **Megjelenítés:** `pages/`, `components/`
2. **Oldalszintű logika és állapot:** `hooks/`, `context/`, `i18n/`, `theme/`
3. **Integráció:** `api/`
4. **Közös elemek:** `types/`, `utils/`

### Backend

| Réteg | Elemek | Feladat |
| --- | --- | --- |
| HTTP | `app/buildApp.ts`, `modules/http/routes.ts`, `modules/http/routeAccess.ts` | Fastify indítása, útvonalak, jogosultsági kapu, hibakezelés |
| Alkalmazás | `workflowInstanceService`, `templateReadService`, `adminUsersService`, `avatarService`, `samlService`, `sessionCookieService` | Üzleti folyamatok |
| Integráció | `modules/directus/*`, `redisSessionStore`, `proxyService` | Directus és Redis elérése |
| Közös | `shared/*` | Konfiguráció, hibák, fejlécek, sütik, URL-ek |

## Tervezési minták

| Minta | Megvalósítás |
| --- | --- |
| Szolgáltatásréteg | `WorkflowInstanceService`, `TemplateReadService`, `AvatarService` és társaik |
| Átjáró (BFF) | A böngésző minden adatot a saját `/api` végpontokon kap |
| Deklaratív útvonal-feloldás | `routePolicy.ts`: a kérésből típusos útvonalobjektumot képez |
| Deklaratív jogosultság | `routeAccess.ts`: minden útvonaltípushoz kötelező szabály tartozik, a TypeScript ellenőrzi a teljességet |
| Függőséginjektálás | `buildApp()` állítja össze a függőségeket, tesztben felülírhatók |
| Dekorátor | `ActiveUserAuthContextResolver` a munkamenet-feloldót egészíti ki státusz-ellenőrzéssel |
| Provider és egyedi hook | `UserProvider`, `ToastProvider`, `I18nProvider`, `ThemeProvider` |
| Adapter | `DirectusApiClient`, `DirectusUsersClient`, `DirectusFilesClient` |

## Munkafolyamat-hozzáférés

A `workflowAccess.ts` tiszta, szinkron függvényekből áll. A csoport-, szervezeti és projektkiosztások élő tagságát a szolgáltatásréteg oldja fel, és kész `LiveRoleActors` térképként adja át. Így a hozzáférési szabályok adatbázis nélkül tesztelhetők.

Kapcsolódó dokumentumok: [JOGOSULTSAGOK.md](JOGOSULTSAGOK.md), [BIZTONSAG.md](BIZTONSAG.md), [PARHUZAMOS-SZEREPEK.md](PARHUZAMOS-SZEREPEK.md).
