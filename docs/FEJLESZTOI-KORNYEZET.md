# Fejlesztői környezet

A rendszer elindítása egy frissen klónozott repositoryból, Windowson vagy Linuxon. Minden parancsot a repository gyökeréből kell futtatni, Windowson PowerShellben, Linuxon bashben. Ahol a két rendszer parancsa eltér, mindkettő szerepel, a többi változtatás nélkül használható mindkettőn.

Előfeltételek:

| Rendszer | Szükséges |
| --- | --- |
| Mindkettő | Git, Node.js 24 vagy újabb, npm |
| Windows | Futó Docker Desktop (Linux containers) |
| Linux | Futó Docker Engine a Compose bővítménnyel (`docker compose version`), `curl`, `ss` (iproute2). A felhasználó `sudo` nélkül is használhassa a Dockert (`docker info`) |

A Linux-disztribúciók csomagtárában gyakran régebbi Node.js van, a verziót a `node --version` mutatja.

## 1. Függőségek és `.env`

```shell
npm --prefix backend ci
npm --prefix frontend ci
cp .env.example .env
```

A `.env.example` értékei helyi kipróbáláshoz megfelelnek. Az `ADMIN_EMAIL` és az `ADMIN_PASSWORD` a szuperadmin belépése. A jelszót az első indítás előtt érdemes átírni, mert az adatbázis csak létrehozáskor veszi át.

## 2. Tanúsítványok

A helyi SSO két saját aláírású kulcspárt használ. A titkos kulcsok miatt egyik sincs a repositoryban, ezért klónozás után egyszer létre kell hozni őket:

| Fájlok | Kié | Mire kell |
| --- | --- | --- |
| `mock-idp/cert/server.key`, `server.crt` | mock IdP | Ezzel írja alá a belépési választ |
| `backend/.certs-saml/sp.key`, `sp.crt` | az alkalmazás (SP) | Ezzel írja alá a belépési kérést |

Ezek csak helyi fejlesztéshez valók. Éles környezetben az egyetemi IdP metaadata és külön kulcspár kell: [EGYETEMI-SSO-BEKOTES.md](EGYETEMI-SSO-BEKOTES.md).

**Kulcspárok létrehozása.** A parancs a mock IdP image-ében lévő OpenSSL-t használja, külön telepíteni nem kell. A meglévő kulcsokat felülírja.

Windows:

```powershell
New-Item -ItemType Directory -Force mock-idp/cert, backend/.certs-saml | Out-Null
docker run --rm -v "${PWD}:/repo" -w /repo cirrusid/simplesamlphp:latest sh -c "openssl req -x509 -newkey rsa:2048 -nodes -days 825 -subj '/CN=mock-idp' -keyout mock-idp/cert/server.key -out mock-idp/cert/server.crt && openssl req -x509 -newkey rsa:2048 -nodes -days 825 -subj '/CN=formworkflow-local-sp' -keyout backend/.certs-saml/sp.key -out backend/.certs-saml/sp.crt && chmod 644 mock-idp/cert/server.key backend/.certs-saml/sp.key"
```

Linux (a `--user` miatt a fájlok a saját felhasználóé lesznek, nem a rooté):

```bash
mkdir -p mock-idp/cert backend/.certs-saml
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/repo" -w /repo cirrusid/simplesamlphp:latest sh -c "openssl req -x509 -newkey rsa:2048 -nodes -days 825 -subj '/CN=mock-idp' -keyout mock-idp/cert/server.key -out mock-idp/cert/server.crt && openssl req -x509 -newkey rsa:2048 -nodes -days 825 -subj '/CN=formworkflow-local-sp' -keyout backend/.certs-saml/sp.key -out backend/.certs-saml/sp.crt && chmod 644 mock-idp/cert/server.key backend/.certs-saml/sp.key"
```

**Tanúsítványok beírása a metaadatokba.** A két fél a másik tanúsítványát a verziókezelt metaadatfájlokból ismeri, ezért új kulcs után ezeket is frissíteni kell.

Windows:

```powershell
function Get-CertBody($path) { (Get-Content $path | Where-Object { $_ -notmatch '-----' }) -join '' }
$idpCert = Get-CertBody mock-idp/cert/server.crt
$spCert = Get-CertBody backend/.certs-saml/sp.crt

$file = "$PWD/mock-idp/metadata/idp-metadata.xml"
$text = [IO.File]::ReadAllText($file) -replace '(<ds:X509Certificate>)[^<]*', "`${1}$idpCert"
[IO.File]::WriteAllText($file, $text)

$file = "$PWD/mock-idp/metadata/saml20-sp-remote.php"
$text = [IO.File]::ReadAllText($file) -replace "('certData' => ')[^']*", "`${1}$spCert"
[IO.File]::WriteAllText($file, $text)

Copy-Item mock-idp/cert/server.crt mock-idp/metadata/idp-cert.pem
```

Linux:

```bash
cert_body() { grep -v -- '-----' "$1" | tr -d '\r\n'; }
sed -i "s|<ds:X509Certificate>[^<]*|<ds:X509Certificate>$(cert_body mock-idp/cert/server.crt)|" mock-idp/metadata/idp-metadata.xml
sed -i "s|'certData' => '[^']*|'certData' => '$(cert_body backend/.certs-saml/sp.crt)|" mock-idp/metadata/saml20-sp-remote.php
cp mock-idp/cert/server.crt mock-idp/metadata/idp-cert.pem
```

A `git status` ezután három módosított fájlt mutat a `mock-idp/metadata/` mappában. Ezek a saját kulcsaidhoz tartoznak, nem kell commitolni őket.

## 3. Indítás

Windows:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./scripts/start-local.ps1
```

Linux:

```bash
bash scripts/start-local.sh
```

A script elindítja az infrastruktúrát, migrálja a sémát, majd elindítja a backendet és a Vite-ot. A terminál foglalt marad, a `Ctrl+C` a Vite-ot és a backendet állítja le. A lépések és a kapcsolók: [INFRASTRUKTURA.md](INFRASTRUKTURA.md#helyi-fejlesztés).

A Docker-szolgáltatások a háttérben tovább futnak. Leállításuk, az adatok megtartásával:

```shell
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile saml-mock down
```

## 4. Demóadatok és belépés

Az első indítás után, egy második terminálban:

```shell
node scripts/seed-university-demo.mjs
```

Az alkalmazás címe: http://localhost:8088. Belépési lehetőségek:

| Ki | Hogyan |
| --- | --- |
| Beadó | Egyetemi belépés, `ferenc` / `ferenc1234` |
| Jóváhagyó | Egyetemi belépés, `bela` / `bela1234` |
| Szuperadmin | *Rendszergazdai belépés*, a `.env` `ADMIN_EMAIL` és `ADMIN_PASSWORD` értéke |

Gyors próba: Ferenc elindít és bead egy szabadságigénylést az alapértelmezett összerendeléssel, Béla jóváhagyja. A demófiókok `user` szerepkörrel jönnek létre, szerkesztői vagy admin szerepkört a szuperadmin ad. A többi fiók és folyamat: [Egyetemi HR-demó](../scripts/university-demo/README.md).

## Hibaelhárítás

| Jelenség | Ok és megoldás |
| --- | --- |
| A `server.crt` vagy a `server.key` mappa, nem fájl | A környezet a kulcsok létrehozása előtt indult, és a Docker mappát hozott létre a hiányzó fájl helyén. Állítsd le a környezetet, töröld a két üres mappát (Linuxon `sudo rmdir`, mert a rooté), és ismételd meg a 2. lépést |
| A belépés aláírási hibával áll meg | A metaadatokban nem az aktuális tanúsítvány van. Futtasd újra a beírást, majd az alábbi parancsot, és indítsd újra a backendet |
| `SAML_ENABLED=true is required` | A `.env` fájlban a `SAML_ENABLED` értéke legyen `true` |
| Egy port foglalt | Az infrastruktúra portjait a másik program leállításával kell felszabadítani. A 5173-as és a 8081-es porton futó folyamatot a script magától leállítja |
| Linux: `Docker is not reachable` | A Docker nem fut, vagy a felhasználó nem érheti el. Indítás: `sudo systemctl start docker`. Jogosultság: `sudo usermod -aG docker "$USER"`, majd új bejelentkezés. A `docker` csoport tagsága rootjogot ér |
| Linux: `cannot reach the API on host port` | A hoston futó API-t a tűzfal elzárja a konténerek elől. `ufw` esetén: `sudo ufw allow from 172.16.0.0/12 to any port 5173,8081 proto tcp` |
| Linux: `cannot write backend/uploads` | A Directus 1000-es azonosítójú felhasználóként ír. Megoldás: `sudo chown -R 1000:1000 backend/uploads` |

A mock IdP újraindítása új kulcsokkal:

```shell
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile saml-mock up -d --no-deps --force-recreate mock-idp
```
