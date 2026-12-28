# Üzemeltetés

Az éles rendszer karbantartása: mentés, visszaállítás, frissítés, felügyelet, hibakeresés. Az első telepítés leírása: [INFRASTRUKTURA.md](INFRASTRUKTURA.md#első-telepítés).

A példákban a telepítési könyvtár `/srv/apps/formworkflow`, a forráskönyvtár a szerveren klónozott repository. A `scripts/` parancsai a forráskönyvtárból, a `docker compose` parancsok a telepítési könyvtárból futnak.

> A szolgáltatásokat mindig a `scripts/deploy-prod.sh` indítsa, ne kézi `docker compose up`. Fájlos SSO esetén a script tölti be a `docker-compose.sso.yml` fájlt is, nélküle az API SSO-beállítás nélkül indulna el.

## Mentés

A `scripts/backup.sh` futó rendszerről, leállás nélkül készít mentést. Minden mentés egy dátummal elnevezett könyvtár:

| Fájl | Tartalom |
| --- | --- |
| `database.dump` | A teljes adatbázis `pg_dump` formátumban |
| `files.tar.gz` | A `backend/uploads` és a `backend/extensions` könyvtár |
| `env` | A szerver `.env` fájlja |
| `saml.tar.gz` | A `SAML_SECRETS_DIR` tartalma, ha a könyvtár létezik |
| `commit.txt` | A forráskönyvtár commitja a mentéskor |
| `SHA256SUMS` | Ellenőrző összegek |

A Redis tartalmát nem kell menteni: gyorsítótár és munkamenetek vannak benne.

| Környezeti változó | Alapérték | Jelentés |
| --- | --- | --- |
| `PROJECT_DIR` | `/srv/apps/formworkflow` | Telepítési könyvtár |
| `BACKUP_DIR` | `/var/backups/formworkflow` | A mentések helye |
| `BACKUP_KEEP_DAYS` | `14` | Ennél régebbi mentéseket a script töröl. `0` esetén mindet megtartja |

### Beállítás

```bash
sudo install -d -o "$(id -un)" -g "$(id -gn)" -m 700 /var/backups/formworkflow
bash scripts/backup.sh
```

Napi mentés 2:30-kor, a deployt futtató felhasználó `crontab -e` szerkesztőjében, a forráskönyvtár valódi útvonalával:

```text
30 2 * * * bash /home/deploy/munkafolyamat-motor/scripts/backup.sh >>/var/backups/formworkflow/backup.log 2>&1
```

A mentés jelszavakat, titkos kulcsokat és személyes adatokat tartalmaz, ezért csak a tulajdonosa olvashatja. A szerver meghibásodása ellen csak a másik gépen tárolt példány véd: a könyvtárat naponta, titkosítva át kell másolni egy független tárhelyre.

## Visszaállítás

A `scripts/restore.sh` az adatbázist és a feltöltött fájlokat állítja vissza. Megerősítést kér, majd leállítja az alkalmazást.

```bash
bash scripts/restore.sh /var/backups/formworkflow/2026-12-27_023000
bash scripts/deploy-prod.sh
```

- Az adatok a mentés idejére állnak vissza, a későbbi módosítások elvesznek.
- Sérült mentésnél vagy sikertelen betöltésnél a jelenlegi adatbázis változatlan marad.
- Az előző adatbázis `<adatbázisnév>_before_restore` néven megmarad, a következő visszaállítás törli.
- A mentésben nem szereplő feltöltött fájlok a helyükön maradnak.
- Mindenkinek újra be kell jelentkeznie.
- Az `.env` és a SAML-kulcsok nem változnak. Az `.env` `ADMIN_PASSWORD` értékének egyeznie kell a visszaállított adatbázisban érvényes jelszóval, különben a deploy sémamigrációja nem tud belépni.

### Új szerverre

1. Klónozd a repositoryt, és váltsd a mentés commitjára: `git checkout <commit>`.
2. Hozd létre a telepítési könyvtárat az [első telepítés](INFRASTRUKTURA.md#első-telepítés) 1. lépése szerint, de a mentés `env` fájlját másold a helyére `.env` néven.
3. Fájlos SSO esetén csomagold ki a kulcsokat:

   ```bash
   sudo install -d -o "$(id -un)" -g "$(id -gn)" -m 700 /etc/formworkflow /etc/formworkflow/saml
   tar -C /etc/formworkflow/saml -xzf <mentés>/saml.tar.gz
   ```

4. Futtasd a `restore.sh`, majd a `deploy-prod.sh` scriptet.
5. Állítsd be a [reverse proxyt](#reverse-proxy-és-tls) és a napi mentést.

### Próba-visszaállítás

Egy mentés akkor megbízható, ha már sikerült belőle visszaállítani. Évente legalább kétszer érdemes egy külön gépen végigcsinálni az új szerverre szóló lépéseket, majd belépni, megnyitni egy ügyet és letölteni egy csatolmányt.

## Frissítés és visszaállás

1. Készíts mentést még a `git pull` előtt, így a `commit.txt` a futó verziót rögzíti: `bash scripts/backup.sh`.
2. `git pull`, majd `bash scripts/deploy-prod.sh`.
3. Végezd el a [telepítés utáni ellenőrzést](INFRASTRUKTURA.md#a-deploy-menete), és lépj be.

A build közben a régi verzió fut, a konténerek cseréjekor rövid kiesés van.

Ha az új verzió hibás:

| Helyzet | Teendő |
| --- | --- |
| A frissítés nem változtatta meg a sémát és a Directus verzióját | `git checkout <előző commit>`, majd `bash scripts/deploy-prod.sh`. Az adatok megmaradnak |
| A séma vagy a Directus verziója is változott | `git checkout <előző commit>`, `bash scripts/restore.sh <mentés>`, majd `bash scripts/deploy-prod.sh`. A frissítés óta rögzített adatok elvesznek |

A második esetben azért kell visszaállítás, mert a sémamigrátor nem töröl mezőt vagy collectiont, ezért a régi séma telepítése hibával megállna. A változást a `git diff --stat <előző commit> -- backend/schema docker-compose.yml` mutatja. A hiba javítása után a `git switch main` visz vissza a fő ágra.

## Reverse proxy és TLS

Az `edge-nginx` csak a `127.0.0.1:8088` címen, HTTP-n figyel. A TLS-t egy a szerveren futó Nginx zárja le. Tanúsítvány Let's Encryptből:

```bash
sudo certbot certonly --nginx -d <host> --deploy-hook "systemctl reload nginx"
```

`/etc/nginx/conf.d/formworkflow.conf`:

```nginx
server {
    listen 80;
    server_name <host>;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name <host>;

    ssl_certificate     /etc/letsencrypt/live/<host>/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/<host>/privkey.pem;

    client_max_body_size 25m;

    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 300s;

    location / {
        proxy_pass http://127.0.0.1:8088;
    }

    # Directus Studio: csak a megadott hálózatból.
    location ~ ^/(cms|directus)(/|$) {
        allow 192.0.2.0/24;
        deny all;
        proxy_pass http://127.0.0.1:8088;
    }
}
```

- Az `X-Forwarded-For` értéke `$remote_addr` legyen, ne hozzáfűzés. A jelszavas belépés próbálkozás-korlátja ehhez a címhez kötött.
- A `192.0.2.0/24` helyére az üzemeltetők hálózata kerül. Az alkalmazáshoz a Studio nem kell, a felhasználókat a korlátozás nem érinti.
- A `client_max_body_size` egyezzen az `.env` `CLIENT_MAX_BODY_SIZE` értékével. Az API 25 MB-nál nagyobb kérést akkor sem fogad, ha a proxykban nagyobb érték van.
- A tanúsítványt a certbot időzítője újítja meg. Próba: `sudo certbot renew --dry-run`.

A szerveren kívülről csak a 80-as és a 443-as port legyen elérhető, az SSH pedig az üzemeltetők hálózatából.

## Jelszavak és kulcsok cseréje

Az `.env` átírása önmagában nem elég: az adatbázisban is cserélni kell. A sorrend fontos, mert a deploy már az új értékkel lép be.

| Érték | Menete |
| --- | --- |
| `ADMIN_PASSWORD` | 1. A Directus Studióban (`/cms/`) a szuperadmin saját profilján új jelszó, legalább 16 karakter. 2. Ugyanez az `.env` fájlba. 3. `bash scripts/deploy-prod.sh` |
| `POSTGRES_PASSWORD` | 1. Új jelszó az adatbázisban az alábbi paranccsal. 2. Ugyanez az `.env` fájlba. 3. `bash scripts/deploy-prod.sh` |
| `DIRECTUS_SECRET` | Új érték az `.env` fájlba, majd deploy. A Studio bejelentkezései érvénytelenek lesznek |
| SAML-kulcspár | Egyeztetni kell az IdP üzemeltetőjével: [EGYETEMI-SSO-BEKOTES.md](EGYETEMI-SSO-BEKOTES.md#31-az-alkalmazás-sp) |

```bash
docker compose exec database sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "\password"'
```

A csere és a deploy vége között az alkalmazás nem éri el az adatokat, ezért ezt karbantartási időben érdemes végezni. Csere után készíts új mentést, mert a régi mentésekben a régi jelszó van.

Ha a szuperadmin jelszava elveszett, a Directusban parancssorból is beállítható:

```bash
docker compose exec directus node cli.js users passwd --email <ADMIN_EMAIL> --password <új jelszó>
```

## Felügyelet

| Mit | Hogyan | Riasztás |
| --- | --- | --- |
| Elérhetőség | `https://<host>/healthz`: a proxy és az `edge-nginx` | Nem `200` |
| API | `https://<host>/api/healthz`: az API folyamata fut. Az adatbázist nem ellenőrzi | Nem `200` |
| Directus | A szerveren: `curl -fsS http://127.0.0.1:8088/cms/server/ping` | Nem `pong` |
| Konténerek | `docker ps --filter health=unhealthy` | Nem üres a lista |
| Lemezhely | `df -h /srv /var` | 80% felett |
| Mentés | `find /var/backups/formworkflow -maxdepth 1 -name '20*' -mtime -1` | Üres a kimenet |
| TLS-tanúsítvány | Külső figyelő, vagy `sudo certbot certificates` | 14 napon belül lejár |
| SP- és IdP-tanúsítvány | Az *Egyetemi címtár (SAML)* oldal, fájlos SSO esetén `sso-setup.sh check` | 30 napon belül lejár |

Az első két címet külső gépről érdemes figyelni, mert a szerver leállását csak az veszi észre.

## Naplók és hibakeresés

```bash
cd /srv/apps/formworkflow
docker compose ps --all
docker compose logs --tail 200 -f api
docker compose logs directus-bootstrap
```

A konténernaplók mérete korlátozott: szolgáltatásonként öt, egyenként legfeljebb 10 MB-os fájl marad meg. A konténer cseréjekor a naplója is törlődik, ezért hiba után a deploy előtt kell elmenteni. A belépési kísérletek az adatbázisban vannak, az admin felület *Login auditlog* oldalán.

| Jelenség | Hol keresd | Teendő |
| --- | --- | --- |
| `502` minden oldalon | `docker compose ps --all` | Ha az `edge-nginx` nem fut, a külső proxy adja a hibát. Indítás: `bash scripts/deploy-prod.sh` |
| `502` csak az `/api/` alatt | `docker compose logs api` | Az API nem fut vagy újraindul, az ok a napló végén van |
| A deploy a `directus-bootstrap` hibájával áll meg | `docker compose logs directus-bootstrap` | `/auth/login` hibánál az `ADMIN_PASSWORD` nem egyezik a Directusban tárolttal. `Schema would drop` üzenetnél a telepített séma régebbi az adatbázisénál: [visszaállás](#frissítés-és-visszaállás) |
| A Directus nem indul el | `docker compose logs directus database` | Leggyakrabban az adatbázisjelszó tér el az `.env` értékétől |
| A feltöltés hibát ad | `docker compose logs directus` | Jogosultsági hibánál: `sudo chown -R 1000:1000 backend/uploads`. `413` válasznál a proxyk mérethatára a kicsi |
| Sikertelen egyetemi belépés | *Login auditlog* | Hibakódok: [EGYETEMI-SSO-BEKOTES.md](EGYETEMI-SSO-BEKOTES.md#8-gyakori-hibák) |
| Betelt a lemez | `df -h`, `docker system df` | [Takarítás](#rendszeres-teendők), majd `docker compose ps --all`. Az adatbázis könyvtárából tilos kézzel törölni |

## Verziófrissítések

Minden verzióváltást először helyi környezetben kell kipróbálni, és a verziókövetésen keresztül telepíteni.

**Directus.** A `schema.json` a Directus verziójához kötött, ezért a kettő együtt változik:

1. Olvasd el a Directus kiadási megjegyzéseit, és készíts mentést a helyi adatokról is.
2. Írd át az image verzióját a `docker-compose.yml` fájlban, majd indítsd el helyben az új Directust: `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --wait database cache directus`.
3. Exportáld a sémát: `node backend/schema/migrate.mjs --export`, és nézd át a diffet.
4. Futtasd a [README ellenőrzéseit](../README.md#ellenőrzések), indítsd el a teljes helyi környezetet, és próbálj végig egy folyamatot.
5. Commit, majd [frissítés](#frissítés-és-visszaállás) a szerveren.

**PostgreSQL.** Alverzióhoz elég az új image. Főverzióváltáskor (például 18-ról 19-re) az új szerver nem olvassa a régi adatkönyvtárat, az adatokat mentésből kell áttölteni:

1. `bash scripts/backup.sh`, amíg a régi verzió fut.
2. `git pull`, amely az új image-verziót hozza.
3. `bash scripts/restore.sh <mentés>`: az új verzió üres adatbázissal indul, és ebbe töltődnek az adatok.
4. `bash scripts/deploy-prod.sh`.

A régi adatok a `backend/data/database/<főverzió>` könyvtárban maradnak, sikeres ellenőrzés után törölhetők.

**Node.js, Nginx, Redis, npm-csomagok.** A verziók a Dockerfile-okban, a `docker-compose.yml` fájlban, az `.env` `REDIS_IMAGE` értékében és a `package-lock.json` fájlokban vannak. Ismert sebezhetőségek: `npm --prefix backend audit` és `npm --prefix frontend audit`.

## Rendszeres teendők

| Gyakoriság | Teendő |
| --- | --- |
| Hetente | A mentések és a lemezhely ellenőrzése, a belépési napló átnézése |
| Havonta | Az operációs rendszer és a Docker biztonsági frissítései, `npm audit`, régi image-ek törlése |
| Félévente | Próba-visszaállítás, az adminisztrátorok listájának átnézése |
| Évente | A SAML-tanúsítványok lejárata (három évig érvényesek), a jelszavak cseréje, a Directus és a PostgreSQL támogatott verzióinak ellenőrzése |

Minden deploy új image-eket épít, a régiek név nélkül a lemezen maradnak. Törlésük:

```bash
docker image prune -f
docker builder prune -f --filter until=168h
```

Ezek a szerver összes Docker-projektjére hatnak, de csak a használaton kívüli elemeket törlik. A `docker system prune --volumes` parancsot ne használd.

## Szerverigény

Kiinduló érték egy szervezet használatához: 2 processzormag, 4 GB memória, 20 GB szabad lemezterület. Ez becslés, nem terheléses mérés eredménye. Terheletlen állapotban a Directus, az adatbázis, a Redis és az Nginx együtt kb. 350 MB memóriát, az image-ek kb. 3 GB helyet foglalnak. A memóriaigény a deploy buildje alatt a legnagyobb. A lemezigényt hosszabb távon a feltöltött fájlok és a mentések adják.

## Korlátok

- A rendszer egy szerverre és egy API-példányra készült. Több API-példánynál a SAML válasz-kérés párosítás és az írások sorba rendezése nem működik helyesen, lásd [BIZTONSAG.md](BIZTONSAG.md#korlátok).
- Magas rendelkezésre állás nincs: a szerver kiesésekor a rendszer a visszaállításig nem érhető el. Az adatvesztés felső határa a legutóbbi, más gépre másolt mentés kora.

## Személyes adatok

- A belépési napló IP-címet és böngészőazonosítót tárol. A megőrzési idő az admin felületen állítható, alapértéke 365 nap.
- A törölt adatok a mentésekben a `BACKUP_KEEP_DAYS` lejártáig megmaradnak, a másik gépre másolt példányokban az ott beállított ideig.
- A kilépő felhasználó fiókját az adminisztrátor felfüggeszti vagy archiválja. A fiókot nem célszerű törölni, mert a lezárt ügyek szereplőként hivatkoznak rá.
