# Modulok

## Könyvtárak

### Frontend

| Útvonal | Szerep |
| --- | --- |
| `frontend/src/api` | API-hívások. A `httpClient.ts` adja a `gatewayFetch`, `gatewayData` és `gatewayJson` függvényeket |
| `frontend/src/components` | Újrahasznosítható felületi elemek, útvonalvédelem (`RequireAuth`, `RequireCapability`) |
| `frontend/src/context` | A felhasználói munkamenet és a toastok contextje |
| `frontend/src/hooks` | Oldalszintű és funkciószintű hookok |
| `frontend/src/i18n` | Fordítások, provider, `useI18n` |
| `frontend/src/pages` | Útvonalszintű oldalak |
| `frontend/src/profile` | Profiloldal elemei: téma, nyelv, profilkép |
| `frontend/src/router` | Útvonalfa, URL-minták, elrendezések, hibahatár, 404, dokumentumcím, navigációs jelző |
| `frontend/src/test` | Vitest-beállítás, `renderWithRouter` teszthelper |
| `frontend/src/theme` | Téma és világos vagy sötét mód |
| `frontend/src/types` | Típusdefiníciók |
| `frontend/src/utils` | Segédfüggvények |
| `frontend/src/vendor/react-json-schema-form-builder` | Beágyazott űrlapépítő, lásd [URLAPEPITO-KAPCSOLODAS.md](URLAPEPITO-KAPCSOLODAS.md) |

### Backend

| Útvonal | Szerep |
| --- | --- |
| `backend/src/app` | Alkalmazás-összeállítás, Fastify indítása |
| `backend/src/modules/admin-users` | Felhasználókezelés, szerepkörök, aktivitás, címkék, profilkép |
| `backend/src/modules/assignments` | Hozzárendelési minták |
| `backend/src/modules/auth-core` | Munkamenet, süti, hitelesítési kontextus, szerepkörök és képességek (`authorization.ts`), szuperadmin jelszavas belépése és próbálkozás-korlátja |
| `backend/src/modules/comments` | Hozzászólások |
| `backend/src/modules/directory` | Címtár, tényleges szerepkör, tagságok |
| `backend/src/modules/directus` | Directus-kliensek |
| `backend/src/modules/http` | Kérések kezelése, útvonalak jogosultsági táblája (`routeAccess.ts`) |
| `backend/src/modules/profile` | Saját profilbeállítások |
| `backend/src/modules/proxy` | Útvonal-feloldás (`routePolicy.ts`), továbbítás a Directus felé |
| `backend/src/modules/saml` | SSO, futásidőben cserélhető SSO-beállítás (`ssoConfigService.ts`, `samlRuntime.ts`), IdP-metaadat, SP-tanúsítvány, belépési napló |
| `backend/src/modules/settings` | Futásidejű beállítások |
| `backend/src/modules/workflow` | Sablonok olvasása, példányok, hozzáférés, fájlok |
| `backend/src/shared` | Konfiguráció, hibák, sütik, fejlécek, URL-ek, lapozás |
| `backend/src/tests` | Egység- és integrációs tesztek |
| `backend/src/types` | Fastify típusbővítések |

### Egyéb

| Útvonal | Szerep |
| --- | --- |
| `backend/schema` | Séma, migrátor, indexek |
| `docs` | Dokumentáció |
| `mock-idp` | Teszt-IdP |
| `shibboleth` | Referencia SP |
| `nginx` | Az `edge-nginx` sablonja |
| `scripts` | Telepítés, helyi indítás, demóadatok |

## Importfüggések

A frontend és a backend között nincs forráskódbeli import, HTTP-n kapcsolódnak.

### Frontend

```text
main.tsx      -> App.tsx, theme
App.tsx       -> router, context, i18n, theme
router        -> pages, components, context, i18n
pages         -> hooks, components, context, api, i18n, types, utils
hooks         -> api, context, i18n, types, utils
components    -> api, context, hooks, i18n, theme, types, utils
context       -> api, components, types
api           -> types, utils
utils         -> api, types
vendor/...    -> components, i18n, utils
```

### Backend

```text
index.ts             -> app, shared
app                  -> shared, modules/*
modules/http         -> auth-core, directus, proxy, workflow, admin-users, assignments,
                        comments, directory, profile, saml, settings, shared
modules/workflow     -> directus, shared
modules/proxy        -> directus, shared
modules/admin-users  -> auth-core, directory (csak típus), directus, workflow, shared
modules/directory    -> admin-users, auth-core, directus, shared
modules/directus     -> shared
modules/auth-core    -> saml (csak típus), shared
tests                -> app, modules/*, shared
```

Az összeállítás központja a `backend/src/app/buildApp.ts`. A `modules/http` köti össze a szolgáltatásokat a HTTP-réteggel.

A `madge --circular` sem a `frontend/src`, sem a `backend/src` könyvtárban nem talál körkörös importot.

## Közös segédek

### Frontend

| Útvonal | Szerep |
| --- | --- |
| `frontend/src/types/index.ts`, `frontend/src/types.ts` | Központi típus-export |
| `frontend/src/api/httpClient.ts` | Egységes HTTP-kliens. `gatewayData`: `{ data }` válaszokhoz, `gatewayJson`: burkolat nélküli válaszokhoz |
| `frontend/src/api/authSession.ts` | Munkamenet lekérdezése, kijelentkezés |
| `frontend/src/api/authConfig.ts` | SSO-kapcsoló gyorsítótárazása |
| `frontend/src/api/getTemplates.ts` | Sablonok olvasása gyorsítótárral |
| `frontend/src/api/getUsers.ts` | Memóriabeli címtár (`USERS_BY_ID`, `USERS_ARRAY`) |
| `frontend/src/components/ActionDialog.tsx` | Közös ablak egy művelethez, a `ConfirmDialog` is erre épül |
| `frontend/src/components/StatusBadge.tsx` | Állapot- és eseménycímke egységes jelentésű színekkel |
| `frontend/src/components/FormViewerSidebar.tsx` | A kérelem részletei, résztvevői és technikai adatai az űrlap mellett |
| `frontend/src/components/TemplateRolesSection.tsx`, `TemplateStepsSection.tsx` | A sablonszerkesztő szerepkörei és lépései |
| `frontend/src/components/ConfirmDialog.tsx` | Megerősítő ablak visszavonhatatlan művelethez, lásd [DIZAJN-RENDSZER.md](DIZAJN-RENDSZER.md) |
| `frontend/src/hooks/useModalDialog.ts` | Párbeszédablakok közös fókusz- és billentyűkezelése |
| `frontend/src/utils/assignmentTypeLabel.ts` | A hozzárendelés típusának felirata |
| `frontend/src/utils/TemplateBuilderUtils.ts` | Űrlapépítő segédek |
| `frontend/src/utils/conditionalGroup.ts` | A feltételes csoport felépítése, a látható mezői és a feliratai |
| `frontend/src/components/conditionalGroupBuilderInput.ts`, `ConditionalGroupCardBody.tsx` | A feltételes csoport mezőtípusa a sablonszerkesztőben |
| `frontend/src/utils/savedFieldTitles.ts` | A már mentett, ezért rögzített kulcsú mezők |
| `frontend/src/utils/adminAuditUtils.ts` | Felhasználói aktivitás nézet adatai |
| `frontend/src/utils/apiError.ts`, `directusError.ts` | Hibák feldolgozása |
| `frontend/src/utils/avatarFile.ts` | Profilkép-fájl ellenőrzése |
| `frontend/src/utils/changedFieldHighlights.ts` | Változott mezők kiemelése |
| `frontend/src/utils/formPrintUtils.ts` | Nyomtatási nézet |
| `frontend/src/utils/formViewerPermissions.ts`, `formViewerUtils.ts` | Űrlapnézet jogosultságai és segédei |
| `frontend/src/utils/instanceHistoryTimelineModel.ts` | Állapottörténet modellje |
| `frontend/src/utils/permissionSchemaUtils.ts`, `templateRulesUtils.ts` | Jogosultsági séma és mezőszabályok |
| `frontend/src/utils/slugify.ts` | Slug-képzés |
| `frontend/src/utils/taskListUtils.ts` | Feladatlista szűrése |
| `frontend/src/utils/templateDraftImportExport.ts`, `templateWorkflowUtils.ts` | Sablonvázlat és szerepek normalizálása |
| `frontend/src/utils/workflowFileState.ts`, `workflowInstanceUtils.ts` | Példányok és fájlok segédei |

### Backend

| Útvonal | Szerep |
| --- | --- |
| `backend/src/shared/config.ts` | Konfiguráció betöltése |
| `backend/src/shared/errors.ts` | `AppError` hibamodell |
| `backend/src/shared/cookies.ts`, `headers.ts`, `url.ts` | Süti-, fejléc- és URL-segédek |
| `backend/src/shared/pagination.ts` | Lapozás |
| `backend/src/shared/timestamps.ts` | Időzóna nélkül tárolt időbélyegek megjelölése UTC-ként |
| `backend/src/shared/concurrency.ts` | Párhuzamossági korlát |
| `backend/src/modules/auth-core/types.ts` | Munkamenet-interfészek |
| `backend/src/modules/workflow/types.ts` | Munkafolyamat-típusok |
| `backend/src/modules/workflow/conditionalGroups.ts` | A feltételes csoport felismerése, kötelező mezői és a kikapcsolt csoport adatainak eldobása |
| `backend/src/modules/workflow/templateFieldKeys.ts` | A mentett mezőkulcsok változásának felismerése új sablonverziónál |
| `backend/src/modules/workflow/workflowInstanceId.ts` | A példányok olvasható azonosítója: sablonnév, év és sorszám |
| `backend/src/modules/proxy/routePolicy.ts` | Útvonaltípusok és feloldás |

A konstansok a hozzájuk tartozó modulokban vannak, külön `constants` könyvtár nincs.
