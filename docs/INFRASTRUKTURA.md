# Infrastruktúra

## Docker Compose

| Fájl | Szerep |
| --- | --- |
| `docker-compose.yml` | Alapkonfiguráció, 9 szolgáltatás |
| `docker-compose.dev.yml` | Helyi fejlesztés: az API és a Vite a hoston fut, az infrastruktúra portjai `127.0.0.1`-en érhetők el |
| `docker-compose.saml-mock.yml` | A konténeres API-t a mock IdP-hez köti |
| `docker-compose.sso.yml` | Éles SSO, a `deploy-prod.sh` tölti be |

### Szolgáltatások

| Szolgáltatás | Szerep | Elérés | Függőség | Tárolás |
| --- | --- | --- | --- | --- |
| `edge-nginx` | Egyetlen belépési pont (`nginx:1.31-alpine`) | `${EDGE_BIND_HOST:-127.0.0.1}:${EDGE_BIND_PORT:-8088}:80` | `api` | `./nginx/templates` |
| `frontend` | Buildelt frontend Nginx-ben (`nginx:1.31-alpine`) | Belső `4173` | | |
| `api` | Fastify átjáró (`node:26-alpine`) | Belső `8080` | `directus`, `directus-bootstrap`, `cache` | |
| `directus` | Adatkezelés és Studio (`directus/directus:12.6.1`) | Belső `8055` | `database`, `cache` | `./backend/uploads`, `./backend/extensions` |
| `directus-bootstrap` | Sémamigráció (`node:26-alpine`, PostgreSQL klienssel) | | `directus` | `./backend/schema` |
| `database` | PostgreSQL + PostGIS (`postgis/postgis:18-3.6-alpine`) | Belső `5432` | | `./backend/data/database` |
| `cache` | Redis (`${REDIS_IMAGE:-redis:8}`) | Belső `6379` | | |
| `mock-idp` | SimpleSAMLphp teszt-IdP, `saml-mock` profil | Helyben `127.0.0.1:${MOCK_IDP_PORT:-8089}` | | |
| `uni-sp` | Egyetemi referencia SP, `saml-mock` profil | Helyben `127.0.0.1:${UNI_SP_PORT:-3000}` | `mock-idp` | |

### Hálózat

Minden szolgáltatás a `formworkflow-private` bridge hálózaton van. Kívülről csak az `edge-nginx` érhető el.

| Útvonal | Cél |
| --- | --- |
| `/` | `frontend` |
| `/api/` | `api` |
| `/cms/`, `/directus/` | `api`, onnan a Directus |

Az `edge-nginx` alapból a `127.0.0.1` címre köt, éles környezetben TLS-t lezáró reverse proxy áll elé.

### Helyi fejlesztés

Az indítóscript Windowson a `scripts/start-local.ps1`, Linuxon a `scripts/start-local.sh`. Mindkettő a következőket végzi:

1. elindítja a `database`, `cache` és `directus` szolgáltatást,
2. lefuttatja a sémamigrációt,
3. elindítja a `mock-idp` és `uni-sp` szolgáltatást,
4. a hoston elindítja az API-t (`tsx watch`, 8081-es port),
5. elindítja az `edge-nginx` szolgáltatást, ami a hoston futó API-ra és Vite-ra mutat,
6. füstteszteket futtat,
7. elindítja a Vite-ot (5173-as port).

`SAML_ENABLED=true` nélkül leáll, mert másképp nem lehet belépni.

| Windows | Linux | Hatás |
| --- | --- | --- |
| `-Fresh` | `--fresh` | Újra létrehozza a `database` és a `cache` konténert, az adatbázis fájljai megmaradnak |
| `-SkipFrontend` | `--skip-frontend` | A Vite nem indul el, az API a háttérben fut tovább |
| `-SkipBackend` | `--skip-backend` | A hoston futó API nem indul el |

A Linux-script indulás előtt ellenőrzi a Node.js verzióját és a helyi tanúsítványokat is.

## Telepítés

Az éles rendszer Linux-szerveren fut. Szükséges: Docker Engine a Compose bővítménnyel, Git, `rsync` és `openssl`. A deployt futtató felhasználónak hozzá kell férnie a Dockerhez és írnia kell a telepítési könyvtárat.

### Első telepítés

A forráskönyvtár és a telepítési könyvtár két külön mappa: a repositoryt a szerver egy tetszőleges könyvtárába kell klónozni, a deploy onnan másol a telepítési könyvtárba. A parancsok a klónozott repository gyökeréből futnak.

1. Telepítési könyvtár és `.env`:

   ```bash
   sudo install -d -o "$(id -un)" -g "$(id -gn)" /srv/apps/formworkflow
   install -m 600 .env.example /srv/apps/formworkflow/.env
   ```

2. A `/srv/apps/formworkflow/.env` kitöltése:

   | Változó | Éles érték |
   | --- | --- |
   | `DIRECTUS_KEY`, `DIRECTUS_SECRET`, `POSTGRES_PASSWORD` | Három külön véletlen érték, például az `openssl rand -hex 32` kimenete |
   | `ADMIN_EMAIL` | A szuperadmin valódi e-mail-címe, kisbetűvel |
   | `ADMIN_PASSWORD` | Legalább 16 karakter |
   | `PUBLIC_URL` | `https://<host>/cms` |
   | `CORS_ORIGIN` | `https://<host>` |
   | `SERVER_NAME` | `<host>` |
   | `PROXY_SESSION_COOKIE_SECURE` | `true` |
   | `SAML_ENABLED` | `false`, ha az SSO az admin felületről lesz beállítva. A fájlos változat: [EGYETEMI-SSO-BEKOTES.md](EGYETEMI-SSO-BEKOTES.md#4-beállítás-környezeti-változóval) |

   A `POSTGRES_PASSWORD` és az `ADMIN_PASSWORD` csak az adatbázis létrehozásakor érvényesül, ezért az első indítás előtt kell véglegesíteni.

3. A beállítások ellenőrzése, majd telepítés:

   ```bash
   bash scripts/sso-setup.sh check /srv/apps/formworkflow/.env
   bash scripts/deploy-prod.sh
   ```

4. A Directus 1000-es azonosítójú felhasználóként ír a feltöltések könyvtárába. Ha a deployt más azonosítójú felhasználó futtatja (`id -u`), a könyvtár tulajdonosát egyszer át kell állítani:

   ```bash
   sudo chown -R 1000:1000 /srv/apps/formworkflow/backend/uploads
   ```

5. TLS-t lezáró reverse proxy beállítása a `127.0.0.1:8088` cím elé. A továbbítandó fejléc: [EGYETEMI-SSO-BEKOTES.md](EGYETEMI-SSO-BEKOTES.md#1-előfeltételek).
6. Belépés szuperadminként, majd az egyetemi címtár bekötése: [EGYETEMI-SSO-BEKOTES.md](EGYETEMI-SSO-BEKOTES.md#2-szuperadmin-és-első-belépés).

### Frissítés

A forráskönyvtárban `git pull`, majd újra `bash scripts/deploy-prod.sh`. A `.env`, az adatbázis és a feltöltött fájlok megmaradnak, a sémamigráció automatikusan lefut.

### A deploy menete

A telepítés a szerveren kézzel indul a `scripts/deploy-prod.sh` futtatásával. A telepítési könyvtár a `PROJECT_DIR` környezeti változóval adható meg, alapértéke `/srv/apps/formworkflow`. Előtte a [README ellenőrzéseit](../README.md#ellenőrzések) kell lefuttatni.

A script lépései:

1. megköveteli a szerveroldali `.env` fájlt,
2. lefuttatja az `sso-setup.sh check` ellenőrzést, és hiba esetén a futó rendszer érintése nélkül leáll. Hiba a megmaradt mintaérték, a 16 karakternél rövidebb szuperadmin-jelszó és a kikapcsolt `PROXY_SESSION_COOKIE_SECURE`. `SAML_ENABLED=true` esetén a fájlos SSO-beállítást is ellenőrzi, és bevonja a `docker-compose.sso.yml` fájlt,
3. `rsync --delete` paranccsal szinkronizál, kihagyva a `.env`, `.git`, `.runtime`, `backend/uploads`, `backend/extensions` és `backend/data` elemeket,
4. ellenőrzi a Compose-konfigurációt,
5. eltávolítja a mock szolgáltatásokat,
6. elindítja a `database` és `cache` szolgáltatást,
7. buildeli és elindítja a `directus`, `api`, `frontend` és `edge-nginx` szolgáltatást.

Telepítés után a `/healthz`, az `/api/healthz` és a `/cms/` címnek kell válaszolnia. Ellenőrzés a szerveren:

```bash
curl -fsS http://127.0.0.1:8088/healthz
curl -fsS http://127.0.0.1:8088/api/healthz
curl -fsSL -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8088/cms/server/ping
```

## Környezeti változók

A minta a gyökér `.env.example` fájlja.

### Infrastruktúra

| Változó | Jelentés |
| --- | --- |
| `REDIS_IMAGE` | Redis image, a mintában `redis:8.10` |
| `DIRECTUS_PORT` | A Directus host portja helyben, és a sémamigrátor alapcíme |
| `DIRECTUS_KEY`, `DIRECTUS_SECRET` | Directus kulcsok |
| `DIRECTUS_TOKEN` | Opcionális statikus Directus token az API-nak |
| `LICENSE_KEY` | Opcionális Directus-licenc |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Adatbázis |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | A szuperadmin: a Directus első indításkor létrehozza, az alkalmazásba jelszóval lép be vele. Az API és a sémamigrátor is ezt használja, ha nincs `DIRECTUS_TOKEN` |
| `ADMIN_ALLOWLIST_EMAILS` | Vesszővel elválasztott e-mail-címek, amelyek mindig adminisztrátorok |
| `PUBLIC_URL` | A Directus nyilvános címe |
| `CORS_ORIGIN` | Engedélyezett originek a Directusnak és az API-nak |
| `CACHE_ENABLED` | Directus-gyorsítótár |
| `SERVER_NAME` | Az `edge-nginx` `server_name` értéke |
| `EDGE_BIND_HOST`, `EDGE_BIND_PORT` | Az `edge-nginx` címe és portja |
| `CLIENT_MAX_BODY_SIZE` | Nginx feltöltési korlát |
| `DIRECTUS_INTERNAL_URL` | A Directus belső címe az API-nak |
| `FILES_INTERNAL_URL` | Az API innen tölti a kiadott fájlokat |
| `WORKFLOW_FILE_STAGING_TTL_SECONDS` | Ideiglenes fájlok lejárata |
| `LOGIN_AUDIT_RETENTION_DAYS` | A belépési napló megőrzési idejének alapértéke |

### SSO

Az SSO a szuperadmin admin felületén állítható be, az ott mentett beállítás elsőbbséget élvez a változókkal szemben. A változók leírása: [SSO-MUKODES.md](SSO-MUKODES.md#beállítások). A fájlos változatban a `SAML_SECRETS_DIR` adja a kulcspár és az IdP metadata könyvtárát.

### Backend

| Változó | Jelentés |
| --- | --- |
| `PORT` | Az API portja, alapértéke `8080` |
| `DIRECTUS_URL` | A Directus címe |
| `FILES_UPSTREAM` | A fájlok forrása |
| `DIRECTUS_ADMIN_EMAIL`, `DIRECTUS_ADMIN_PASSWORD` | Directus-belépés |
| `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD` | A szuperadmin jelszavas belépése; a Compose és a helyi indítóscript az `ADMIN_EMAIL`, `ADMIN_PASSWORD` értékből adja |
| `PROXY_REDIS_URL` | Redis címe |
| `PROXY_SESSION_COOKIE_NAME` | A süti neve |
| `PROXY_SESSION_TTL_SECONDS` | A munkamenet élettartama, alapértéke 24 óra |
| `PROXY_SESSION_COOKIE_SECURE`, `PROXY_SESSION_COOKIE_SAME_SITE`, `PROXY_SESSION_COOKIE_PATH`, `PROXY_SESSION_COOKIE_DOMAIN` | Süti-jellemzők |
| `PROXY_PROFILE_PICTURE_FOLDER_NAME` | A profilképek Directus-mappája |

### Compose

| Változó | Jelentés |
| --- | --- |
| `FRONTEND_IMAGE`, `API_IMAGE` | Image-nevek |
| `FRONTEND_UPSTREAM`, `API_UPSTREAM`, `CMS_UPSTREAM` | Az `edge-nginx` célcímei |
| `API_DEV_PORT` | Helyben az API portja, alapértéke `8081` |

### Frontend

| Változó | Jelentés |
| --- | --- |
| `VITE_PROXY_API_BASE_URL` | Az API alapcíme, alapértéke `/api` |
| `VITE_DEV_PROXY_TARGET` | A Vite-proxy célja, alapértéke `http://localhost:8088` |
| `VITE_VISUALIZER_OPEN` | A bundle-elemző megnyitása |

## Titokkezelés

- Éles környezetben a titkok a szerver `.env` fájljában vannak, a telepítés nem írja felül.
- Az SP kulcspár és az IdP metadata a `SAML_SECRETS_DIR` könyvtárban van, a telepítési könyvtáron kívül.
- A titkok környezeti változóként jutnak a konténerekbe.
- Docker Secrets és külső titokkezelő nincs használatban.
