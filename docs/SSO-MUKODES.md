# SAML SSO és belépés

A felhasználók SAML SSO-val lépnek be, egyedül a szuperadmin használ jelszót (lásd [Szuperadmin jelszavas belépése](#szuperadmin-jelszavas-belépése)). Mindkét belépés Redisben tárolt munkamenetet és munkamenet-sütit hoz létre.

```text
[Frontend /login] -- gomb --> [GET /api/auth/saml/login]
    -- AuthnRequest --> [IdP] -- belépés --> [POST /api/auth/saml/acs]
    -- felhasználó feloldása --> [Directus] -- Set-Cookie --> [Frontend]
```

Az egyetemi címtár bekötése: [EGYETEMI-SSO-BEKOTES.md](EGYETEMI-SSO-BEKOTES.md).

## Végpontok

| Végpont | Működés |
| --- | --- |
| `GET /api/auth/config` | Nyilvános: `{ ssoEnabled, ssoButtonLabel, passwordLoginEnabled }` |
| `POST /api/auth/login` | A szuperadmin jelszavas belépése |
| `GET /api/auth/saml/metadata` | SP-metaadat XML. Kikapcsolt SSO és hiányzó IdP mellett is elérhető, így az IdP-regisztráció megelőzheti a bekapcsolást |
| `GET /api/auth/saml/login?return=&remember=&force=` | `302` az IdP-re. A `return` csak relatív útvonal lehet |
| `POST /api/auth/saml/acs` | Ellenőrzi a választ, feloldja a felhasználót, beállítja a sütit, `302` az alkalmazásba vagy a `/login?error=` címre |
| `POST /api/auth/logout` | Törli a munkamenetet |

A visszatérési útvonal csak relatív lehet, ez véd a nyílt átirányítás ellen.

Az `ssoEnabled` akkor igaz, ha az SSO be van kapcsolva, és az IdP SSO-címe és aláíró tanúsítványa ismert. Ekkor a `/login` oldal az eduID-gombot mutatja, `ssoButtonLabel` felirattal, ha az nem üres.

## Szuperadmin jelszavas belépése

A `PasswordLoginService` a `POST /api/auth/login` kérés `{ email, password, remember }` törzsét a `SUPERADMIN_EMAIL` és `SUPERADMIN_PASSWORD` környezeti változóval veti össze. Az e-mail kis- és nagybetű-érzéketlen. Mindkét összehasonlítás SHA-256 kivonaton, konstans idejű `timingSafeEqual` hívással fut, és mindig mindkettő lefut.

| Eset | Válasz |
|---|---|
| Hiányzó `SUPERADMIN_EMAIL` vagy `SUPERADMIN_PASSWORD` | `404 PASSWORD_LOGIN_DISABLED` |
| Hibás e-mail vagy jelszó | `401 INVALID_CREDENTIALS`, ugyanaz a válasz mindkét esetben |
| 5 sikertelen próbálkozás egy IP-címről 15 percen belül | `429 LOGIN_RATE_LIMITED` a 15 perces ablak végéig, helyes jelszóval is |
| A fiók nincs a Directusban | `503 SUPERADMIN_ACCOUNT_MISSING` |
| A fiók nem `active` | `403 ACCOUNT_INACTIVE` |
| Sikeres belépés | `200 { authenticated, userId }` és munkamenet-süti; a számláló nullázódik |

A számláló Redisben van (`login:failures:ip:<cím>`), Redis nélkül memóriában. Az IP-cím az `X-Forwarded-For` fejléc első eleme, ennek hiányában a kapcsolat címe.

## Felhasználó feloldása

A `SamlUserService` sorrendje:

1. keresés `external_identifier` alapján,
2. keresés e-mail alapján, találatnál az ePPN a fiókhoz kötődik,
3. új fiók létrehozása, ha a JIT be van kapcsolva.

| Eset | Válasz |
| --- | --- |
| Ismeretlen felhasználó, JIT kikapcsolva | `403 SAML_USER_UNKNOWN` |
| Az e-mail más ePPN-hez kötött | `403 SAML_USER_CONFLICT` |
| A fiók nem `active` | `403 SAML_USER_INACTIVE` |

Az e-mail-cím kisbetűsítve kerül összehasonlításra. A megjelenő név a vezetéknévvel kezdődik.

A kötés a Directus `external_identifier` mezőjében van, a fiók az alapértelmezett providert használja. Egyedi `provider` értékhez Directus-licenc kellene, ezért az SSO nem használ ilyet.

## Attribútumok

| SAML OID | Név | Backend mező | Directus mező |
| --- | --- | --- | --- |
| `1.3.6.1.4.1.5923.1.1.1.6` | `eduPersonPrincipalName` | `eppn` | `external_identifier` |
| `0.9.2342.19200300.100.1.3` | `mail` | `email` | `email` |
| `2.16.840.1.113730.3.1.241` | `displayName` | névtartalék, magyar sorrenddel | |
| `2.5.4.42`, `2.5.4.4` | `givenName`, `sn` | `firstName`, `lastName` | `first_name`, `last_name` |
| `2.5.4.11` | `ou` | `department` | `department` |
| `1.3.6.1.4.1.5923.1.1.1.1` | `eduPersonAffiliation` | `affiliation` | |
| `1.3.6.1.4.1.99999.2.1` (mock) | `niifPersonOrgID` | `niifPersonOrgID` | |

A feloldás OID-t, FriendlyName-et és rövid nevet is elfogad. Az ePPN tartaléka a `NameID`, az e-mailé az e-mail formátumú ePPN.

## Megjegyzés és kijelentkezés

- A bejelentkező oldal „Jegyezze meg a bejelentkezést ezen a böngészőben" jelölőnégyzetének alapállapota üres. Bejelölve tartós süti jön létre, jelöletlenül a böngésző bezárásáig él.
- A választás egyszer használható, 5 perces szerveroldali rekordban utazik (Redis, tartalékként memória), a `RelayState` ennek átlátszatlan azonosítója.
- Kijelentkezés után és a jelölés nélkül az AuthnRequest `ForceAuthn="true"` értékkel megy, az IdP újra kéri a belépési adatokat.
- Lejárt vagy újrahasznált belépési folyamat a `/login?error=saml_expired` címre irányít.
- A kijelentkezés a helyi munkamenetet szünteti meg, Single Logout nincs.

## Beállítások

Az SSO-beállításnak két forrása van:

| Forrás | Mikor érvényes | Hol |
| --- | --- | --- |
| Adatbázis | Ha van mentett beállítás | `app_setting` tábla, `sso.config` kulcs, JSON |
| Környezet | Amíg nincs mentett beállítás | `SAML_*` változók és kulcsfájlok |

**Adatbázis.** A szuperadmin az *Egyetemi címtár (SAML)* oldalon menti (`PATCH /api/admin/sso`). A JSON mezői: `enabled`, `publicBaseUrl`, `spEntityId` (üresen a metaadat-URL), `idpMetadataUrl`, `idpEntityId`, `idpMetadataXml` (csak a kiválasztott IdP `EntityDescriptor` eleme), `spPrivateKey`, `spCertificate`, `jitProvisioning`, `validateInResponseTo`, `loginButtonLabel`, `updatedAt`, `updatedBy`. Az ACS-cím és a metaadat-URL a `publicBaseUrl`-ből képződik (`/api/auth/saml/acs`, `/api/auth/saml/metadata`). Az első mentés a környezeti értékekből indul, a fájlból olvasott SP-kulcspárral együtt.

Az SP-kulcspárt a `POST /api/admin/sso/sp-keypair` készíti: 3072 bites RSA, önaláírt X.509 v3 tanúsítvány, SHA-256 aláírással, három év érvényességgel, `CN=<a nyilvános cím hosztja>`. A tanúsítványt a `selfSignedCertificate.ts` DER-kódolással állítja elő, külső függőség nélkül. A titkos kulcs egyik API-válaszban sem szerepel.

**Környezet.**

| Változó | Jelentés |
| --- | --- |
| `SAML_ENABLED` | SSO bekapcsolása |
| `SAML_SP_ENTITY_ID`, `SAML_SP_ACS_URL`, `SAML_SP_METADATA_URL` | SP azonosítók |
| `SAML_IDP_METADATA_PATH` | Egyetlen IdP metaadatfájlja |
| `SAML_SP_PRIVATE_KEY_PATH`, `SAML_SP_CERT_PATH` | SP kulcspár, alapértéke `.certs-saml/sp.key` és `.crt` |
| `SAML_JIT_PROVISIONING` | Ismeretlen felhasználó automatikus létrehozása |
| `SAML_FRONTEND_BASE_URL` | Az alkalmazás címe az átirányításokhoz |
| `SAML_VALIDATE_IN_RESPONSE_TO` | Válasz-kérés párosítás ellenőrzése. A kérésazonosítókat memóriában tárolja, ezért csak egy API-példánnyal működik |

**Futásidejű csere.** A `ReloadingSamlRuntime` tartja a mindenkori beállítást és a hozzá tartozó SAML-klienst. Mentés után azonnal, egyébként percenként újraolvassa a beállítást, a klienst pedig csak tényleges változáskor építi újra, mert az a függő kérésazonosítókat memóriában tárolja. Ha az adatbázis átmenetileg nem érhető el, az utolsó beállítással dolgozik tovább.

**IdP-metaadat.** Az `idpMetadata.ts` egyetlen IdP-t és föderációs aggregátumot is feldolgoz; aggregátumból az `entityID` választja ki az IdP-t (`400 SAML_IDP_ENTITY_REQUIRED`, ha nincs megadva, `400 SAML_IDP_ENTITY_NOT_FOUND`, ha nem szerepel). A letöltés HTTPS-t kér (HTTP csak `localhost` és pont nélküli hosztnév esetén), átirányítás után is, legfeljebb 20 MB-ot és 20 másodpercet enged.

## Mock környezet

A `saml-mock` Compose-profil szolgáltatásai:

| Szolgáltatás | Cím | Szerep |
| --- | --- | --- |
| `mock-idp` | http://localhost:8089 | SimpleSAMLphp teszt-IdP 18 demófiókkal |
| `uni-sp` | http://localhost:3000 | Egyetemi referencia SP Pythonban |

A helyi indítóscript (`scripts/start-local.ps1`, Linuxon `scripts/start-local.sh`) ezeket automatikusan elindítja. Kézi indítás:

```shell
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile saml-mock up -d mock-idp uni-sp
```

Konténeres API-hoz a `docker-compose.saml-mock.yml` köti be a SAML-beállításokat.

**Demófiókok.** A 18 fiók forrása a `scripts/university-demo/users.json`. Ezt csak olvashatóan kapja meg a mock IdP, a SAML-attribútumokat az `authsources.php` építi belőle. A Directusba a `node scripts/seed-university-demo.mjs` tölti fel őket. Fiókok és folyamatok: [Egyetemi HR-demó](../scripts/university-demo/README.md).

**Tanúsítványok.** A mock IdP és a helyi SP kulcspárja nincs verziókezelve. Létrehozásuk és beírásuk a metaadatokba: [FEJLESZTOI-KORNYEZET.md](FEJLESZTOI-KORNYEZET.md#2-tanúsítványok). Az SP-regisztráció a `mock-idp/metadata/saml20-sp-remote.php` fájlban van.

**Referencia SP.** A `shibboleth/` az egyetemtől kapott kód, környezeti változóból állítható entity ID-kkal, fájlból olvasható metadatával (`IDP_METADATA_FILE`) és futásidejű kulcsgenerálással (`Dockerfile.dev`). `uni-sp` néven ugyanazzal a mock IdP-vel fut.

A mock IdP csak OID-névvel küld attribútumot, FriendlyName nélkül. Az egyetemi referencia SP `niifPersonOrgID` keresése FriendlyName alapján működik, ezért a mock ellen nem talál értéket.

## Frontend

- `/login`: eduID-gomb és összecsukható *Rendszergazdai belépés* űrlap, `?return=` és `?error=` kezeléssel, magyarul és angolul. Kikapcsolt SSO mellett az űrlap rögtön látszik.
- `pages/AdminSsoSection.tsx`: a szuperadmin SSO-beállító oldala.
- `RequireAuth`: bejelentkezés nélkül a `/login?return=...` címre irányít.
- `UserContext`: a munkamenetet a backendtől kérdezi le, automatikus munkamenetet nem hoz létre.
- `api/authConfig.ts`: a `GET /api/auth/config` választ gyorsítótárazza.
- A hitelesítési végpontok `{ data }` burkolat nélküli JSON-t adnak, ezekhez a `gatewayJson` használandó, a burkolt válaszokhoz a `gatewayData`.

## Belépési napló

Minden ACS-kísérlet és jelszavas belépési kísérlet bekerül a `saml_login_audit` collectionbe. A napló hibája nem akadályozza a belépést.

| Mező | Tartalom |
| --- | --- |
| `outcome` | `success`, `denied`, `error` |
| `resolution` | SSO: `matched`, `claimed`, `jit_created`, `rejected_unknown`, `rejected_conflict`, `rejected_inactive`, `invalid_response`, `expired_flow`, `resolution_failed`. Jelszó: `password_login`, `rejected_credentials`, `rejected_rate_limited`, `rejected_inactive`, `resolution_failed` |
| Azonosítók | ePPN, e-mail, név, szervezeti egység, felhasználó, IdP entity ID |
| Hiba | Hibakód és részletek |
| Kliens | IP-cím, user agent |

A nyers SAML XML nem kerül tárolásra. Az IP-cím és a user agent személyes adat.

**Megőrzés.** A `login_audit.retention_days` beállítás alapértéke 365 nap, minimuma 7, a `0` kikapcsolja az automatikus törlést. Napi időzítő törli a lejárt sorokat, és a szuperadmin kézzel is indíthatja a törlést.

**Felület.** *Adminisztráció → Bejelentkezés és SSO*:

- *Login auditlog*: táblázat, megőrzési beállítás és kézi törlés kizárólag a szuperadminnak (`login-audit:manage`),
- *Egyetemi címtár (SAML)*: a teljes SSO-beállítás, csak a szuperadminnak. Lépései: [EGYETEMI-SSO-BEKOTES.md](EGYETEMI-SSO-BEKOTES.md#3-bekötés-az-admin-felületről).
