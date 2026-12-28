# API

A frontend minden adatot a backend `/api` végpontjain kap. A válaszok JSON formátumúak. CLI-, WebSocket- és GraphQL-felület nincs.

## Útvonal-előtagok

Az `edge-nginx` a következő előtagokat szolgálja ki:

| Előtag | Cél |
| --- | --- |
| `/api/` | Backend végpontok |
| `/cms/` | Directus Studio |
| `/directus/` | Directus Studio másodlagos útvonala |
| `/` | Frontend |

A böngésző nem éri el a Directus adatait. A backend admin tokennel kérdez, de a lekérdezéseket maga rögzíti, a kliens nem adhat meg `fields`, `filter` vagy más Directus-paramétert. A `/cms` és a `/directus` útvonalhoz a backend nem ad admin tokent, ezeket a Directus saját belépése védi.

## Hibaválaszok

```json
{
  "error": "ERROR_CODE",
  "message": "Olvasható üzenet",
  "details": {}
}
```

| Hibakód | Jelentés |
| --- | --- |
| `401 AUTHENTICATION_REQUIRED` | Nincs érvényes munkamenet |
| `403 EDITOR_REQUIRED` | Szerkesztői jog kell |
| `403 ADMIN_REQUIRED` | Adminjog kell |
| `503 SESSION_UNAVAILABLE` | A munkamenet nem ellenőrizhető |
| `4xx/502 DIRECTUS_REQUEST_FAILED` | A Directus hibát adott. A 4xx válaszok státusza megmarad, a többi `502` |
| `404` | Ismeretlen `/api` útvonal: `{ "error": "Not Found", "message": "..." }` |

## Hozzáférés

| Végpont | Hozzáférés |
| --- | --- |
| `GET /health`, `/healthz`, `/api/health`, `/api/healthz` | Nyilvános |
| `GET /api/auth/me`, `GET /api/auth/config` | Nyilvános |
| `POST /api/auth/login`, `POST /api/auth/logout`, `DELETE /api/auth/session` | Nyilvános |
| `GET /api/auth/saml/metadata`, `GET /api/auth/saml/login`, `POST /api/auth/saml/acs` | Nyilvános |
| `GET /api/directory/*`, `GET /api/users/:userId/avatar` | Munkamenet |
| `GET /api/profile`, `PATCH /api/profile` | Munkamenet |
| `GET /api/templates`, `GET /api/templates/:templateId` | Munkamenet |
| `GET /api/templates/:templateId/editor`, `POST /api/templates`, `POST /api/templates/:templateId/publish` | Szerkesztő vagy admin |
| `/api/workflow-instances*` | Munkamenet és a példány saját hozzáférési szabályai |
| `/api/assignment-presets*` | Munkamenet, módosításhoz tulajdonos vagy admin |
| `/api/admin/*` | Admin |
| `/api/admin/sso*` | Szuperadmin |
| `/api/admin/login-audit*`, `/api/admin/settings` | Szuperadmin (`login-audit:manage`) |
| `POST`, `DELETE /api/admin/users/:userId/avatar` | Saját képhez munkamenet, máshoz admin |

A szabályok helye a `backend/src/modules/http/routeAccess.ts`. Részletek: [JOGOSULTSAGOK.md](JOGOSULTSAGOK.md).

## Állapot

### `GET /health`, `/healthz`, `/api/health`, `/api/healthz`

Válasz: `{ "status": "ok" }`.

## Hitelesítés

### `GET /api/auth/me`

Az aktuális munkamenet.

```json
{
  "authenticated": true,
  "userId": "directus-user-id",
  "role": "editor",
  "capabilities": ["templates:edit"]
}
```

Munkamenet nélkül:

```json
{
  "authenticated": false,
  "userId": null,
  "role": null,
  "capabilities": []
}
```

A `role` értéke `user`, `editor`, `admin` vagy `superadmin`. A képességek: `templates:edit`, `users:manage`, `settings:manage`, `sso:manage`, `login-audit:manage`.

### `GET /api/auth/config`

A bejelentkező oldal beállításai.

```json
{
  "ssoEnabled": true,
  "ssoButtonLabel": "Bejelentkezés eduID-n keresztül",
  "passwordLoginEnabled": true
}
```

Az `ssoEnabled` akkor igaz, ha az SSO be van kapcsolva, és az IdP ismert. Üres `ssoButtonLabel` esetén a felület a saját alapfeliratát mutatja.

### `POST /api/auth/login`

A szuperadmin jelszavas belépése. Törzs: `{ "email": "...", "password": "...", "remember": false }`. Sikeres válasz: `200 { "authenticated": true, "userId": "..." }` és munkamenet-süti.

Hibák: `401 INVALID_CREDENTIALS`, `429 LOGIN_RATE_LIMITED` (5 sikertelen próbálkozás egy IP-címről 15 percen belül), `403 ACCOUNT_INACTIVE`, `404 PASSWORD_LOGIN_DISABLED`, `503 SUPERADMIN_ACCOUNT_MISSING`.

### `POST /api/auth/logout`, `DELETE /api/auth/session`

Kijelentkezés. Törli a munkamenetet és a sütit. Válasz: `{ "authenticated": false, "userId": null }`.

### `GET /api/auth/saml/metadata`

SP-metaadat XML. Kikapcsolt SSO és hiányzó IdP mellett is elérhető. SP-kulcspár esetén tartalmazza az aláíró tanúsítványt és az `AuthnRequestsSigned="true"` jelzést.

### `GET /api/auth/saml/login?return=&remember=&force=`

AuthnRequest indítása, `302` az IdP-re. A `return` csak relatív útvonal lehet.

### `POST /api/auth/saml/acs`

A `SAMLResponse` és a `RelayState` feldolgozása. Siker esetén `Set-Cookie` és `302` az alkalmazásba, hiba esetén `302` a `/login?error=` címre. Munkamenet csak ezen a végponton jön létre. Részletek: [SSO-MUKODES.md](SSO-MUKODES.md).

## Címtár

### `GET /api/directory/users`

Felhasználók listája `{ data }` formában. Mezők: `id`, `firstName`, `lastName`, `name`, `email`, `title`, `role` (beosztás), `isActive`, `department`, `avatarUrl`, `workflowGroups`, `workflowDepartments`, `workflowProjects`.

### `GET /api/directory/tags?type=group|department|project`

Címkék listája. Hibás `type` esetén `400 DIRECTORY_TAG_KIND_INVALID`.

## Sablonok

### `GET /api/templates`

Lapozott sablonlista. Paraméterek: `page` (1-től, alapérték: 1), `perPage` (alapérték: 20, maximum: 100), `search` (legfeljebb 200 karakter). A keresés címre és leírásra vonatkozik, kis- és nagybetűtől függetlenül; a szűrés a lapozás előtt történik. A sorrend `title,id` szerint rögzített, tetszőleges Directus mezők és szűrők nem adhatók át.

Válasz: `{ data: [...], total, page, perPage }`, ahol a `total` a szűrésnek megfelelő összes sablon száma. A listaelemek mezői: `id`, `title`, `description`, `user_created`, `date_created`. A felület 20 sablont jelenít meg oldalanként; új keresés az első oldalról indul. Hiba: `400 PAGINATION_INVALID`, ha az oldalszám túl nagy.

### `GET /api/templates/:templateId`

Sablon és aktív verziója (`raw_schema_version`) a megtekintéshez és az indításhoz. Nem tartalmaz `permission_schema`, `field_rules` és `role_transition_settings` adatot. Hiba: `404 WORKFLOW_TEMPLATE_NOT_FOUND`.

### `GET /api/templates/:templateId/editor`

Ugyanez a jogosultsági szabályokkal, a szerkesztőfelülethez.

### `POST /api/templates`

Sablon létrehozása a 0. verzióval. Ennél a lépésnél a jogosultsági szabályok hiányozhatnak.

```json
{
  "templateRawSchema": {},
  "permissionSchema": {},
  "title": "Cím",
  "description": "Leírás"
}
```

A válasz `problems` mezője felsorolja, mi miatt nem indítható még kérelem a sablonból. Ha nincs ilyen, üres lista. A mentés ettől még sikeres.

| `code` | Jelentés | `names` |
| --- | --- | --- |
| `NO_DECISION_STEP` | Nincs lépés a beadás után | üres |
| `STEP_NOT_VISIBLE` | A lépést nem lehet lezárni, mert a felelősei közül túl kevesen látnak benne mezőt | lépések |
| `SUBMITTER_DECIDES` | A beadó egy későbbi lépés felelőse | lépések |
| `REQUIRED_FIELD_UNREACHABLE` | Kötelező mező, amelyet senki sem tud kitölteni | mezők |

### `POST /api/templates/:templateId/publish`

Új verzió közzététele. Az előző mezőkön felül `expectedCurrentVersionId` is kell. A válaszban itt is van `problems`.

| Hiba | Eset |
| --- | --- |
| `400 TEMPLATE_PERMISSION_SCHEMA_REQUIRED` | Mezőket tartalmazó vázlat `field_rules` nélkül |
| `400 TEMPLATE_PERMISSION_SCHEMA_INVALID` | Hibás jogosultsági séma |
| `400 WORKFLOW_CONFIGURATION_INVALID` | Hibás állapot- vagy szerepbeállítás |
| `400 TEMPLATE_FIELD_KEY_CHANGED` | Egy elmentett mező új kulcsot kapott. A `details` a `title`, `previousKey` és `nextKey` értéket tartalmazza |
| `409 TEMPLATE_VERSION_CONFLICT` | Közben más verzió készült |

## Munkafolyamat-példányok

A csoporthoz, szervezeti egységhez vagy projekthez rendelt szerepek minden olvasáskor az aktuális tagság szerint oldódnak fel. Részletek: [BIZTONSAG.md](BIZTONSAG.md#élő-tagság).

### `GET /api/workflow-instances/mine?limit=&offset=`

A felhasználó példányai: amelyeket indított, vagy amelyekben szerepe van. A `limit` alapértéke 50, maximuma 200.

A Feladatok oldal az összes jogosult példány összefoglalóját kéri le, legfeljebb 200 elemű részletekben. Az adatok csak teljes betöltés után jelennek meg. A szűrés, a nézetek szerinti csoportosítás és a rendezés a teljes összefoglaló-listán történik; a felület ezután az aktív csoportból lapoz 20 elemenként. A fő- és alfülek számlálói a szűrés utáni teljes találatszámot jelzik. Fülváltás és szűrőmódosítás az első megjelenített oldalra visz. Az összefoglalók nem tartalmaznak kitöltött űrlapadatokat; nagy állománynál a kezdeti betöltés több kérést igényel.

```json
{
  "data": [
    {
      "id": "szabadsagigenyles-2026-0042",
      "templateId": "template-1",
      "templateTitle": "Szabadságigénylés",
      "templateRawSchemaVersionId": "raw-v1",
      "createdBy": "user-1",
      "dateCreated": "2026-06-23T10:00:00.000Z",
      "dateUpdated": "2026-06-23T12:00:00.000Z",
      "currentStepIndex": 1,
      "isClosed": false,
      "actors": { "states": [] }
    }
  ],
  "total": 42,
  "limit": 50,
  "offset": 0
}
```

### `POST /api/workflow-instances`

Példány indítása. A létrehozó a munkamenetből adódik, a kezdő lépés a 0.

```json
{
  "template_id": "template-1",
  "assignments": {
    "vezeto": {
      "type": "group",
      "sourceId": "group-id",
      "sourceLabel": "Vezetők",
      "sourceKind": "group",
      "actorIds": []
    }
  }
}
```

Az `assignments` kulcsai a sablon szerepei. A `type` értéke `user`, `group`, `department` vagy `project`. Válasz: `201`, `{ "data": { ... } }` a létrehozott rekorddal. Hibakódok: [BIZTONSAG.md](BIZTONSAG.md#példány-indítása).

### `GET /api/workflow-instances/:id`, `GET /api/workflow-instances/:id/print`

A példány megnyitása. A két végpont válasza azonos.

```json
{
  "data": {
    "instance": {},
    "template": { "id": "template-1", "title": "Minta", "description": "" },
    "rawSchemaVersion": { "id": "raw-v1", "versionNumber": 1 },
    "draftPayload": {},
    "formData": {},
    "accessContext": {
      "currentStepIndex": 0,
      "assignedRoles": [],
      "effectiveRoles": [],
      "activeRoleName": "",
      "activeRoleNames": [],
      "stateOwnerRoleNames": [],
      "completionPolicy": null,
      "approvedRoleNames": [],
      "pendingRoleNames": [],
      "permissionMap": {},
      "writableFieldKeys": [],
      "visibleFieldKeys": [],
      "canOpenForm": true,
      "noAccessReason": null,
      "isCreator": false,
      "isAssignedToCurrentStep": false,
      "canSaveDraft": false,
      "canStart": false,
      "canTransition": false
    },
    "schemaForRender": {},
    "uiSchemaForRender": {},
    "changedSinceSeen": { "seenAt": null, "fields": [] }
  }
}
```

A `formData` és az előzmények a látható mezőkre szűrtek. A `draftPayload` a sablonverzió teljes vázlata.

Hozzáférés hiányában: `403 WORKFLOW_ACCESS_DENIED`, a `details.noAccessReason` értéke `not_assigned` vagy `no_visible_fields`.

### `PATCH /api/workflow-instances/:id/draft`

Vázlat mentése. Törzse `{ "formData": {}, "expectedDateUpdated": null }`, vagy közvetlenül a mezőobjektum. A válasz azonos a megnyitáséval.

Az `expectedDateUpdated` a megnyitáskor kapott `instance.date_updated` érték, még nem módosított példánynál `null`. Eltérésnél a válasz `409`. Ha hiányzik, a szerver nem ellenőrzi, melyik állapotból dolgozott a kliens.

| Hiba | Eset |
| --- | --- |
| `403 WORKFLOW_PERMISSION_DENIED` | Nincs írási jog |
| `409 WORKFLOW_CONCURRENT_MODIFICATION` | Közben más módosította a példányt |

### `POST /api/workflow-instances/:id/transitions/:action`

Állapotátmenet. Az `action` értéke `start`, `approve`, `close-approve` vagy `reject`. Minden törzsmező opcionális.

```json
{
  "formData": { "fieldA": "érték" },
  "targetStateIndex": 2,
  "comment": "Jóváhagyva",
  "roleName": "szakmai",
  "expectedDateUpdated": "2026-01-01T10:00:00.000Z"
}
```

A válasz azonos a megnyitáséval. Párhuzamos állapotok: [PARHUZAMOS-SZEREPEK.md](PARHUZAMOS-SZEREPEK.md).

| Hiba | Eset |
| --- | --- |
| `400 WORKFLOW_APPROVER_ROLE_REQUIRED` | Több függő szerepnél hiányzik a `roleName` |
| `400 WORKFLOW_ROLE_NOT_PENDING` | A megadott szerep nem függő |
| `400 WORKFLOW_REQUIRED_FIELDS_MISSING` | Üres kötelező mező. `start` esetén csak a beadó által írható mezőkre, jóváhagyáskor az addigi lépések felelősei által írható mezőkre, lezáráskor minden írható mezőre vonatkozik. Feltételes csoportban csak bejelölt jelölőnégyzetnél, a mező neve ilyenkor `csoport.mező` |
| `400 WORKFLOW_FIELD_TYPE_INVALID` | A mező értéke nem a sémában megadott típusú |
| `403 WORKFLOW_PERMISSION_DENIED` | Nincs jogosultság az átmenethez |
| `403 WORKFLOW_SELF_APPROVAL_FORBIDDEN` | Az indító nem dönthet |
| `403 WORKFLOW_STATUS_JUMP_FORBIDDEN` | A szerep nem ugorhat állapotot |
| `409 WORKFLOW_CONCURRENT_MODIFICATION` | Közben más módosította a példányt |

## Hozzászólások

Írni és olvasni a példány résztvevői tudnak. A hozzászólások nem szerkeszthetők és nem törölhetők, lezárt példányon csak olvashatók. Az elutasítás indoklása az állapottörténet `comment` mezőjébe kerül.

### `GET /api/workflow-instances/:id/comments`

Válasz: `{ "data": [{ "id", "instanceId", "authorUserId", "body", "createdAt" }] }`, időrendben.

### `POST /api/workflow-instances/:id/comments`

Törzs: `{ "body": "Szöveg" }`, legfeljebb 2000 karakter. Válasz: `201` és a létrehozott hozzászólás.

Hibák: `400 COMMENT_BODY_REQUIRED`, `400 COMMENT_BODY_TOO_LONG`, `403 WORKFLOW_ACCESS_DENIED`, `403 COMMENT_INSTANCE_CLOSED`, `404 WORKFLOW_INSTANCE_NOT_FOUND`.

## Fájlok

### `POST /api/workflow-instances/:id/fields/:fieldPath/files`

Ideiglenes feltöltés `multipart/form-data` formában, egy vagy több `files` mezővel. Írási jogot kér a mező felső szintű kulcsára. Nem módosítja a példány adatait.

```json
{
  "data": {
    "files": [
      {
        "fileId": "uuid",
        "filenameDownload": "dokumentum.pdf",
        "assetUrl": "/api/workflow-instances/instance/fields/attachments/files/uuid/dokumentum.pdf",
        "mimeType": "application/pdf",
        "size": 1234,
        "uploadedAt": "2026-07-16T19:20:58.448Z",
        "uploadedBy": "user-id",
        "staged": true
      }
    ]
  }
}
```

### `DELETE /api/workflow-instances/:id/fields/:fieldPath/files/:fileId`

A felhasználó saját, még nem mentett fájlját dobja el. Válasz: `204`. Mentett fájl a következő mentés vagy állapotváltás űrlapadatából kihagyva törlődik.

### `GET /api/workflow-instances/:id/fields/:fieldKey/files/:fileId[/:filename]?preview=1`

Fájl letöltése mezőjogosultság-ellenőrzéssel, gyorsítótár nélkül. Böngészős navigációnál `401` és `403` helyett `302` a `/workflow-file-access-denied` címre.

### Életciklus

- A vázlatmentés és az állapotátmenet véglegesíti a küldött ideiglenes fájlokat.
- Az űrlapadatból kihagyott fájlok a sikeres mentés után törlődnek.
- A mentés nélkül maradt fájlokat óránkénti takarítás törli. Lejáratuk alapértéke 24 óra (`WORKFLOW_FILE_STAGING_TTL_SECONDS`).
- Mentés előtt a fájlt csak a feltöltője éri el, utána a mezőjogosultság érvényes.

### `GET /api/users/:userId/avatar?v=:fileId`

Felhasználó profilképe. A fájlt a backend a felhasználói rekordból olvassa. A `v` csak a böngésző gyorsítótárát frissíti, a szerver nem használja.

- Fejlécek: `Cache-Control: private, max-age=86400`, `X-Content-Type-Options: nosniff`.
- Hiba: `404 AVATAR_NOT_FOUND`, ha nincs kép, vagy a felhasználó nem létezik.

## Hozzárendelési minták

Mentett szerep–felhasználó vagy szerep–csoport kiosztások sablononként. Az indítóoldal üresen nyílik, innen tölthető be az alapértelmezett kiosztás (`defaultAssignments`) vagy egy mentett minta.

### `GET /api/assignment-presets?templateId=<id>`

A sablon saját és nyilvános mintái név szerint. Hiba: `400 PRESET_TEMPLATE_ID_REQUIRED`.

### `POST /api/assignment-presets`

```json
{
  "templateId": "c4d5e6f7-...",
  "name": "Standard jóváhagyók",
  "isPublic": false,
  "assignments": {
    "szakmai": { "type": "user", "sourceId": "user-id", "sourceLabel": "Kovács Anna", "actorIds": ["user-id"] }
  }
}
```

Hibák: `400 PRESET_TEMPLATE_ID_REQUIRED`, `400 PRESET_NAME_REQUIRED`, `400 PRESET_ASSIGNMENTS_REQUIRED`, `400 PRESET_ROLE_UNKNOWN`, `400 PRESET_ASSIGNMENT_INVALID`, `404 WORKFLOW_TEMPLATE_NOT_FOUND`.

### `PATCH /api/assignment-presets/:id`, `DELETE /api/assignment-presets/:id`

Módosítás vagy törlés a tulajdonosnak és az adminnak. Törléskor a válasz `{ "data": { "deleted": <id> } }`. Hibák: `403 PRESET_FORBIDDEN`, `404 PRESET_NOT_FOUND`.

## Profil

A felhasználó témája, módja és nyelve a `user_profile_setting` collectionben van. Témák: `blue`, `sage`, `sand`, `plum`, `terracotta`, `graphite`, mindegyik világos és sötét móddal.

### `GET /api/profile`

Saját beállítások. Sor hiányában az alapértékek: `default`, `light`, `hu`.

### `PATCH /api/profile`

```json
{
  "themeName": "sage",
  "themeMode": "dark",
  "locale": "en"
}
```

Mindhárom mező opcionális. Hibák: `400 PROFILE_THEME_NAME_INVALID`, `400 PROFILE_THEME_MODE_INVALID`, `400 PROFILE_LOCALE_INVALID`.

## Adminisztráció

### Felhasználók

| Végpont | Törzs vagy paraméter |
| --- | --- |
| `GET /api/admin/users` | `search`, `status`, `department`, `project`, `page`, `perPage`, `sortBy`, `sortDir` |
| `GET /api/admin/users/:userId` | |
| `GET /api/admin/users/:userId/activity` | `includeRelated=1`, `page`, `perPage` |
| `PATCH /api/admin/users/:userId/profile` | `first_name`, `last_name`, `email`, `title`, `department`, `status` |
| `PATCH /api/admin/users/:userId/role` | `{ "role": "user" \| "editor" \| "admin" }` |
| `PATCH /api/admin/users/:userId/status` | `{ "status": "active" }` |
| `PATCH /api/admin/users/:userId/status-toggle` | |
| `PATCH /api/admin/users/:userId/archive` | |
| `PATCH /api/admin/users/:userId/tags/:tagTypeKey` | `{ "targetIds": [] }` |
| `POST /api/admin/users/bulk/tag-assign` | `{ userIds, tagTypeKey, tagIds, operation }` |
| `PATCH /api/admin/users/bulk/archive` | `{ userIds }` |
| `PATCH /api/admin/users/bulk/status-toggle` | `{ userIds }` |

A `PATCH /api/admin/users/:userId/role` elfogadott értékei: `user`, `editor`, `admin`. A szerepkör-módosítás hibái: `400 ROLE_INVALID`, `403 OWN_ROLE_LOCKED`, `404 USER_NOT_FOUND`, `409 ROLE_LOCKED`. A saját fiók nem függeszthető fel és nem archiválható: `403 OWN_STATUS_LOCKED`. Zárolt szerepkörű fiók e-mail-címének módosítása, felfüggesztése vagy archiválása: `409 ROLE_LOCKED`. Konfigurált adminisztrátor e-mail-címének megadása más fióknál: `409 EMAIL_RESERVED`.

### Címkék

| Végpont | Törzs |
| --- | --- |
| `GET /api/admin/tag-types` | |
| `GET /api/admin/tags/:tagTypeKey` | |
| `POST /api/admin/tags/:tagTypeKey` | `{ name, slug, description, isActive }` |
| `PATCH /api/admin/tags/:tagTypeKey/:tagId` | Ugyanezek |
| `DELETE /api/admin/tags/:tagTypeKey/:tagId` | Archiválás |

### Belépési napló és beállítások

Kizárólag szuperadmin férhet hozzá (`login-audit:manage`); hiányzó jogosultságnál `403 SUPERADMIN_REQUIRED`. A megőrzési idő kezelése és a kézi törlés is ezt a jogosultságot igényli. Az adminfelület sima adminnál nem jeleníti meg és nem tölti be a naplót.

| Végpont | Feladat |
| --- | --- |
| `GET /api/admin/login-audit` | Napló, paraméterei: `page`, `perPage`, `outcome`, `search` |
| `POST /api/admin/login-audit/purge` | Lejárt sorok törlése, válasza `{ deleted, retentionDays, cutoff }`. `retentionDays = 0` esetén `400 LOGIN_AUDIT_PURGE_DISABLED` |
| `GET /api/admin/settings` | Beállítások listája |
| `PATCH /api/admin/settings` | `{ "settings": {} }`, hibás értéknél `400 SETTING_VALUE_INVALID` |

### SSO-beállítás (szuperadmin)

Hiányzó `sso:manage` képességnél a válasz `403 SUPERADMIN_REQUIRED`.

| Végpont | Feladat |
| --- | --- |
| `GET /api/admin/sso` | A mindenkori beállítás, titkos kulcs nélkül |
| `PATCH /api/admin/sso` | Mentés; csak a megadott mezők változnak |
| `POST /api/admin/sso/idp-preview` | `{ url }` vagy `{ xml }` metaadat IdP-listája, mentés nélkül: `{ entities: [{ entityId, displayName, ssoUrl }] }` |
| `POST /api/admin/sso/sp-keypair` | Új SP-kulcspár és tanúsítvány |

A `GET` és a módosító végpontok válasza:

```json
{
  "data": {
    "source": "database",
    "enabled": true,
    "ready": true,
    "publicBaseUrl": "https://urlap.egyetem.hu",
    "spEntityId": "https://urlap.egyetem.hu/api/auth/saml/metadata",
    "spEntityIdOverride": "",
    "spAcsUrl": "https://urlap.egyetem.hu/api/auth/saml/acs",
    "spMetadataUrl": "https://urlap.egyetem.hu/api/auth/saml/metadata",
    "spCertificate": "-----BEGIN CERTIFICATE-----...",
    "spCertificateInfo": { "fingerprintSha256": "A2:BC:...", "subject": "CN=urlap.egyetem.hu", "validTo": "2029-11-07T10:00:00.000Z", "expired": false },
    "spPrivateKeyPresent": true,
    "idpMetadataUrl": "https://metadata.eduid.hu/current/href.xml",
    "idpEntityId": "https://idp.egyetem.hu/idp/shibboleth",
    "idpSsoUrl": "https://idp.egyetem.hu/idp/profile/SAML2/Redirect/SSO",
    "idpCertificateInfo": { "fingerprintSha256": "4C:D8:...", "subject": "CN=idp.egyetem.hu", "validTo": "2030-01-01T00:00:00.000Z", "expired": false },
    "jitProvisioning": false,
    "validateInResponseTo": true,
    "loginButtonLabel": "",
    "updatedAt": "2026-11-08T11:00:00.000Z",
    "updatedBy": "directus-user-id"
  }
}
```

A `source` értéke `environment`, amíg nincs mentett beállítás.

A `PATCH` törzsének mezői: `enabled`, `publicBaseUrl`, `spEntityId`, `idpMetadataUrl`, `idpMetadataXml`, `idpEntityId`, `refreshIdpMetadata`, `jitProvisioning`, `validateInResponseTo`, `loginButtonLabel`. Hibák:

| Hiba | Ok |
| --- | --- |
| `400 SSO_CONFIG_INVALID` | Hibás mezőérték, például nem HTTPS nyilvános cím vagy metaadat-URL |
| `400 SSO_CONFIG_INCOMPLETE` | Bekapcsolás nyilvános cím, IdP-metaadat vagy SP-kulcspár nélkül |
| `400 SAML_IDP_METADATA_INVALID` | A metaadatban nincs használható IdP |
| `400 SAML_IDP_ENTITY_REQUIRED`, `400 SAML_IDP_ENTITY_NOT_FOUND` | Aggregátumban hiányzó vagy ismeretlen `idpEntityId` |
| `400 SAML_IDP_METADATA_REQUIRED` | Új IdP metaadat nélkül |
| `502 SAML_IDP_METADATA_FETCH_FAILED` | A metaadat-URL nem érhető el |
| `413 SAML_IDP_METADATA_TOO_LARGE` | 20 MB-nál nagyobb metaadat |

### Profilkép

#### `POST /api/admin/users/:userId/avatar`

`multipart/form-data`, `file` mezővel. Elfogadott formátumok: JPEG, PNG, WebP.

```json
{
  "fileId": "directus-file-id",
  "filenameDownload": "avatar.png",
  "assetUrl": "/api/users/directus-user-id/avatar?v=directus-file-id"
}
```

Hibák: `400 MISSING_FILE`, `400 EMPTY_FILE`, `400 UNSUPPORTED_FILE`, `415 UNSUPPORTED_MEDIA_TYPE`.

#### `DELETE /api/admin/users/:userId/avatar`

Leveszi a profilképet a felhasználóról.

## Munkamenet-süti

| Jellemző | Érték |
| --- | --- |
| Név | `formworkflow_session` (`PROXY_SESSION_COOKIE_NAME`) |
| Tárolás | Redis |
| `HttpOnly` | Igen |
| `SameSite` | Alapértéke `lax` |
| `Secure` | `PROXY_SESSION_COOKIE_SECURE`, élesben bekapcsolva |
| `Path` | Alapértéke `/` |
| `Domain` | Opcionális |

## CORS

| Fejléc | Érték |
| --- | --- |
| `Access-Control-Allow-Methods` | `GET,POST,PATCH,PUT,DELETE,OPTIONS` |
| `Access-Control-Allow-Headers` | `Authorization,Content-Type,X-Requested-With` |
| `Access-Control-Allow-Origin` | A `CORS_ORIGIN` lista eleme |
| `Access-Control-Allow-Credentials` | `true`, ha az origin nem `*` |
