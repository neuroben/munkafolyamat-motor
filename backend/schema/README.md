# Directus-séma

A `schema.json` a teljes Directus/PostgreSQL adatmodell. A változásokat a Git követi.

| Fájl | Szerep |
| --- | --- |
| `schema.json` | Collectionök, mezők, kapcsolatok, egyedi mezőkorlátok, Studio-metaadatok |
| `prepare.sql` | Az `instance.is_closed` JSON típusú oszlopát logikai típusúvá alakítja |
| `backfill.sql` | Kitölti az `instance.participant_refs` mezőt a mező bevezetése előtti példányoknál |
| `indexes.sql` | A Directus-séma által nem leírt összetett és lekérdezési indexek |
| `migrate.mjs` | Ellenőrzés, alkalmazás, export |
| `Dockerfile` | A migrátor Node-dal és PostgreSQL klienssel |
| `schema.test.mjs` | Adatmodell-szerződés és migrációs védelem |

## Módosítás

1. Módosítsd a `schema.json`-t a kóddal együtt. Összetett indexhez az `indexes.sql`-t is.
2. Futó helyi infrastruktúrán, a repository gyökeréből:

```shell
node backend/schema/migrate.mjs --check
node backend/schema/migrate.mjs --apply
node backend/schema/migrate.mjs --check
node --test backend/schema/schema.test.mjs
```

A `--check` nem módosít semmit: kiírja az eltéréseket, és eltérésnél 1-es kilépési kódot ad. Az `--apply` lefuttatja a `prepare.sql` fájlt, a Directus `/schema/diff` és `/schema/apply` végpontjaival migrál, lefuttatja a `backfill.sql` fájlt, felteszi az indexeket, majd újra ellenőriz. A Directus verzió-, adatbázistípus- és hash-ellenőrzése bekapcsolva marad.

A `schema.json` a Directus verziójához kötött. Directus-frissítés után az `export` vagy a `directus` mező átírása szükséges.

A helyi parancs a `.env` fájlt olvassa. A Directust a `DIRECTUS_PORT` porton éri el, alapértéke 8055, az SQL-t a `database` konténerben futtatja. A Docker-migrátor a `SCHEMA_DIRECTUS_URL=http://directus:8055` címet és `PG*` változókat használ. A migrációhoz adminjog kell (`ADMIN_EMAIL` és `ADMIN_PASSWORD`, vagy `DIRECTUS_TOKEN`).

A migrációt a `directus-bootstrap` szolgáltatás végzi, a helyi indítóscriptek (`start-local.ps1`, `start-local.sh`) ezt automatikusan lefuttatják.

A Studióban végzett szándékos sémamódosítás visszaírása:

```shell
node backend/schema/migrate.mjs --export
```

Export után nézd át a diffet, és commitold a kóddal együtt.

## Törlés

Collection vagy mező törlésénél a migrátor megáll. Szándékos eltávolításhoz, a diff átnézése és adatmentés után:

```shell
node backend/schema/migrate.mjs --apply --allow-destructive
```

A PostgreSQL főverzió-váltás és az adatátalakítás nem a migrátor feladata. A migrátor nem töröl példányrekordokat.

Az indexfájl többször is futtatható. Ismétlődő tagpároknál vagy olvasottsági rekordoknál az egyedi index létrehozása hibával leáll, ilyenkor az adatokat rendezni kell.

## Adatok és jogosultságok

A séma nem tartalmaz adminjelszót, felhasználót, beállításértéket, Directus-szerepkört, policyt, üzleti rekordot vagy feltöltött fájlt. A demóadatokat a `scripts` mappa feltöltői kezelik.
