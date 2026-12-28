# Adatbázis

A perzisztens adattár PostgreSQL + PostGIS, a modellt a Directus kezeli. A Redis gyorsítótárat és munkameneteket tárol. A séma egyetlen forrása a [backend/schema/schema.json](../backend/schema/schema.json), a kezelése a [sémakezelési leírásban](../backend/schema/README.md) található.

## Collectionök

| Collection | Tartalom |
| --- | --- |
| `template` | Sablon címe, leírása, aktuális verziója |
| `template_raw_schema_version` | Verziószám, JSON űrlapmodell, jogosultságséma, sablonazonosító |
| `instance` | Munkafolyamat-példány, szereplők, állapottörténet, lezárás |
| `instance_view` | Felhasználónkénti olvasottság és utolsó megtekintés |
| `instance_comment` | Példányhoz kapcsolódó hozzászólások |
| `user_group`, `user_group_member` | Csoportok és tagságok |
| `department`, `department_member` | Szervezeti egységek és tagságok |
| `project`, `project_member` | Projektek és tagságok |
| `assignment_preset` | Mentett szereplőkiosztás felhasználónként és sablononként |
| `user_profile_setting` | Téma, világos vagy sötét mód, nyelv |
| `app_setting` | Futásidejű alkalmazásbeállítások; az `sso.config` kulcs a felületről mentett SSO-beállítás JSON-ként, az SP titkos kulcsával. Az `instance_number.<név>-<év>` kulcsok a sablonnevenként utoljára kiadott sorszámot őrzik, ezért törölt példány azonosítója nem kerül elő újra; ezeket ne töröld |
| `saml_login_audit` | Sikeres, elutasított és hibás belépési kísérletek |
| `role_change_audit` | Szerepkör-változások: ki, kinek, miről mire, mikor |

A `directus_users` rendszercollection kiegészítései:

| Mező | Tartalom |
| --- | --- |
| `app_role` | Kiosztott alkalmazásbeli szerepkör: `user`, `editor` vagy `admin`, alapértéke `user`. A szuperadmin nem tárolt érték |
| `department` | Az SSO-ból érkező szervezeti egység |
| `workflow_groups`, `workflow_departments`, `workflow_projects` | Kapcsolat a tagsági collectionökhöz |

A többi felhasználói mezőt a Directus adja. Az SSO-azonosító a beépített `external_identifier` mezőben van.

## Adatszabályok

- Az `instance.id` legfeljebb 64 karakteres szöveg: a sablon ékezet nélküli címe, az év és az éven belüli sorszám, például `szabadsagigenyles-2026-0042`. A korábban indított példányok megtartják a régi, véletlen végű azonosítójukat.
- Az `instance.is_closed` nem nullázható logikai mező, alapértéke `false`.
- A változó űrlapadatok és a párhuzamos szereplők állapota JSON-ban van: `template_raw_schema`, `permission_schema`, `actors`, `state_history`.
- Az `instance.participant_refs` a példány lehetséges szereplői kereshető szövegként, például `|user:<id>|group:3|`. Indításkor készül az `actors` mezőből, és a Feladatok lista ezzel szűkíti az adatbázisban a lekérést. A hozzáférésről nem ez dönt: [BIZTONSAG.md](BIZTONSAG.md#élő-tagság).
- A `template_raw_schema_version.template_version` UUID mezőt az átjáró a verzió létrehozásakor írja. Nincs idegen kulcsa, mert új sablonnál a verzió a sablonrekord előtt készül el.
- Az `instance_view` a `(instance_id, user_id)` párra egyedi, a példány vagy a felhasználó törlésekor a rekord is törlődik.
- A `user_profile_setting.user_id`, az `app_setting.key` és a címkék `slug` mezője egyedi. A tagsági párokat összetett egyedi index védi.
- A fájlok `directus_files` rekordok. A munkafolyamathoz tartozásukat a `metadata.workflow` JSON írja le.

## Migráció

A `directus-bootstrap` szolgáltatás a Directus indulása után és az API indulása előtt alkalmazza a sémát. A helyi indító ugyanezt a szolgáltatást futtatja, hiba esetén az indítás megáll.

```shell
node backend/schema/migrate.mjs --check
node backend/schema/migrate.mjs --apply
```

Az űrlapadatok JSON-ban vannak, ezért egy új űrlapmező nem jár adatbázis-változással.
