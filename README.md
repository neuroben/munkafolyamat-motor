# Munkafolyamat-motor

Űrlap- és munkafolyamat-kezelő webalkalmazás. React/Vite frontend, Fastify backend, Directus, PostgreSQL/PostGIS és Redis. A műszaki dokumentáció a [docs](docs/README.md) mappában van.

## Helyi fejlesztés

A környezet Windowson és Linuxon is futtatható. Előfeltétel: Node.js 24 vagy újabb, npm és Docker. Windowson Docker Desktop (Linux containers), Linuxon Docker Engine a Compose bővítménnyel. A parancsokat a repository gyökeréből, Windowson PowerShellben, Linuxon bashben kell futtatni.

```shell
npm --prefix backend ci
npm --prefix frontend ci
cp .env.example .env
```

Friss klónozás után a helyi SSO tanúsítványait is létre kell hozni, ezek nincsenek a repositoryban. A parancsok és a teljes első indítás menete: [fejlesztői környezet](docs/FEJLESZTOI-KORNYEZET.md).

A meglévő `.env` fájlt ne írd felül. A gyökér `.env` tartalmazza a Directus admin belépését és az adatbázis beállításait. Az admin jelszó csak az adatbázis első inicializálásakor állítódik be.

Windows:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./scripts/start-local.ps1
```

Linux:

```bash
bash scripts/start-local.sh
```

A script elindítja a Docker infrastruktúrát, migrálja a sémát és indexeket, majd elindítja a hoston a backendet (`tsx watch`) és a frontendet (Vite). A séma migrációja kötelező: hiba esetén az indítás megáll.

- Alkalmazás: http://localhost:8088
- Directus admin: http://localhost:8055
- Vite: http://localhost:5173
- Backend: http://localhost:8081/api/healthz

A felhasználók SSO-val lépnek be, ezért helyben is kell a `SAML_ENABLED=true` (a `.env.example` alapértéke), az IdP metadata és a [létrehozott tanúsítványok](docs/FEJLESZTOI-KORNYEZET.md#2-tanúsítványok). Másik felhasználóként kijelentkezés után, a mock IdP egy másik fiókjával lehet belépni. A szuperadmin a bejelentkező oldal *Rendszergazdai belépés* űrlapján, az `ADMIN_EMAIL` és `ADMIN_PASSWORD` értékkel lép be. Részletek: [SSO](docs/SSO-MUKODES.md). Egyetemi címtár bekötése a felületről: [üzemeltetői útmutató](docs/EGYETEMI-SSO-BEKOTES.md).

Leállítás: `Ctrl+C`, majd a háttérben futó Docker infrastruktúrához:

```shell
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile saml-mock down
```

## Adatbázisséma

A séma forrása a [`backend/schema/schema.json`](backend/schema/schema.json). A migrációs parancsok és az adatmodell: [backend/schema/README.md](backend/schema/README.md), [docs/ADATBAZIS.md](docs/ADATBAZIS.md).

Futó helyi infrastruktúrán:

```shell
node backend/schema/migrate.mjs --check
node backend/schema/migrate.mjs --apply
```

A séma nem tartalmaz felhasználókat, üzleti rekordokat vagy feltöltött fájlokat. Opcionális magyar bemutatóadatok, a séma migrálása után:

```shell
node scripts/seed-university-demo.mjs
```

Ez 18 munkatársat, 9 csoportot, 6 szervezeti egységet, 2 projektet és három egyetemi HR-sablont tölt fel. A mock SSO ugyanazt a felhasználólistát olvassa. A fiókok, alapértelmezett kiosztások és kipróbálási lépések: [egyetemi demó](scripts/university-demo/README.md).

## Ellenőrzések

```shell
node --test backend/schema/schema.test.mjs
npm --prefix backend run build
npm --prefix backend test
npm --prefix frontend run lint
npm --prefix frontend run build
npm --prefix frontend test
```

## Konténeres futtatás és deploy

Az alapkonfiguráció a gyökér `docker-compose.yml`. A `docker-compose.dev.yml` a helyi fejlesztést állítja be, a `docker-compose.saml-mock.yml` a konténeres API helyi SSO-ját, a `docker-compose.sso.yml` az éles egyetemi SSO-t. Az éles telepítés belépési pontja a `scripts/deploy-prod.sh`. A sémát a `directus-bootstrap` szolgáltatás migrálja. Részletek: [infrastruktúra](docs/INFRASTRUKTURA.md).
