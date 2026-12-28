# Egyetemi címtár bekötése (SAML SSO)

Üzemeltetői útmutató: a szuperadmin első belépése, egy valós SAML 2.0 IdP (Shibboleth / eduID) bekötése az admin felületről, és a mock szolgáltatások kikapcsolása.

Az alkalmazásba két módon lehet belépni:

| Belépés | Kinek | Hol |
|---|---|---|
| *Bejelentkezés eduID-n keresztül* gomb | minden felhasználónak | az egyetemi IdP bejelentkező oldalán |
| *Rendszergazdai belépés* (e-mail és jelszó) | csak a szuperadminnak | a `/login` oldalon |

## 1. Előfeltételek

- Végleges HTTPS-hosztnév (a továbbiakban `<host>`). Az `edge-nginx` csak HTTP-n figyel (`127.0.0.1:8088`), a TLS-t elé helyezett reverse proxy zárja le. A proxy a kliens címét `X-Forwarded-For: $remote_addr` fejlécben adja tovább (felülírva, nem hozzáfűzve), mert a jelszavas belépés próbálkozás-korlátja ehhez a címhez kötött.
- Az SP entityID a regisztráció után nem változtatható meg az IdP-oldal módosítása nélkül.

## 2. Szuperadmin és első belépés

A szuperadmin a gyökér `.env` két változójából jön létre:

| Változó | Jelentés |
|---|---|
| `ADMIN_EMAIL` | A szuperadmin e-mail-címe, kisbetűvel |
| `ADMIN_PASSWORD` | A szuperadmin jelszava, legalább 16 karakter |

1. Az első indítás előtt töltse ki a két változót, cserélje le a többi mintaértéket (`DIRECTUS_KEY`, `DIRECTUS_SECRET`, `POSTGRES_PASSWORD`), és állítsa be a `PROXY_SESSION_COOKIE_SECURE=true` értéket. Ha a felületről állítja be az SSO-t, a `SAML_ENABLED` legyen `false`. A Directus **az adatbázis első inicializálásakor** létrehozza a fiókot Directus-adminként.
2. Futtassa a deployt (`scripts/deploy-prod.sh`, az első telepítés menete: [INFRASTRUKTURA.md](INFRASTRUKTURA.md#első-telepítés)). Ez ellenőrzi a fenti értékeket, és hiba esetén a futó rendszer érintése nélkül leáll.
3. Nyissa meg a `https://<host>/login` oldalt. Amíg az SSO nincs beállítva, a rendszergazdai űrlap rögtön látszik; utána a *Rendszergazdai belépés* hivatkozás nyitja meg.
4. Lépjen be az `ADMIN_EMAIL` és `ADMIN_PASSWORD` értékkel.

Az API a jelszót a környezeti változóval veti össze (`SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`, a Compose ezeket az `ADMIN_EMAIL` és `ADMIN_PASSWORD` értékéből adja át). Egy IP-címről 15 percen belül 5 sikertelen próbálkozás után a belépés 15 percre zárolódik (`429 LOGIN_RATE_LIMITED`). Minden kísérlet bekerül a belépési naplóba.

Az API és a sémamigrátor ugyanezzel a fiókkal éri el a Directust, ha nincs `DIRECTUS_TOKEN`. A Directusban beállított jelszónak ezért egyeznie kell az `ADMIN_PASSWORD` értékével, és a fiók nem törölhető.

## 3. Bekötés az admin felületről

*Adminisztráció → Bejelentkezés és SSO → Egyetemi címtár (SAML)*. A menüpontot csak a szuperadmin látja. A beállítás négy lépés.

### 3.1. Az alkalmazás (SP)

1. *Az alkalmazás nyilvános címe*: `https://<host>`. A *Mostani cím* gomb a böngésző címsorából tölti ki. Ebből képződik:
   - entityID és SP-metaadat: `https://<host>/api/auth/saml/metadata`,
   - ACS-cím (HTTP-POST): `https://<host>/api/auth/saml/acs`.
2. *Egyedi entityID*: csak akkor kell kitölteni, ha az IdP más azonosítóval regisztrálta az alkalmazást.
3. *Kulcspár generálása*: a szerver 3072 bites RSA-kulcsot és három évig érvényes, önaláírt tanúsítványt készít `CN=<host>` névvel. A titkos kulcs az adatbázisban marad, a felület csak a tanúsítványt és az ujjlenyomatát mutatja.

Új kulcspár generálása után az SP-metaadatot újra regisztrálni kell az IdP-nél; addig a belépés nem működik.

### 3.2. Regisztráció az IdP-nél

Az IdP üzemeltetőjének (egyetemi informatika, eduID-föderáció) átadandó:

- az SP-metaadat URL-je: `https://<host>/api/auth/saml/metadata` (entityID, ACS és az SP-tanúsítvány);
- a kért attribútumok listája (a felület táblázatban mutatja):

| Attribútum | OID | Kötelező | Felhasználás |
|---|---|---|---|
| `eduPersonPrincipalName` | `1.3.6.1.4.1.5923.1.1.1.6` | igen* | Tartós azonosító (`external_identifier`) |
| `mail` | `0.9.2342.19200300.100.1.3` | igen* | E-mail, első belépéskori párosítás |
| `givenName`, `sn` | `2.5.4.42`, `2.5.4.4` | ajánlott | Név |
| `displayName` | `2.16.840.1.113730.3.1.241` | ajánlott | Név, ha a fentiek hiányoznak |
| `ou` | `2.5.4.11` | ajánlott | Szervezeti egység |
| `eduPersonAffiliation` | `1.3.6.1.4.1.5923.1.1.1.1` | opcionális | Beolvasott, nem tárolt érték |

\* Az ePPN hiányában a `NameID`, a mail hiányában az e-mail formátumú ePPN a tartalék érték. Ha így sem áll elő mindkettő, a belépés sikertelen.

**Kérendő IdP-beállítások:**

- a Response **és** az Assertion is legyen aláírva, különben a belépés `SAML_RESPONSE_INVALID` hibával elutasul;
- az Assertion ne legyen titkosítva (az SP ezt nem kezeli).

### 3.3. Az egyetemi IdP

1. *IdP-metaadat URL*: egyetlen IdP metaadata vagy egy föderációs aggregátum, például az eduID.hu metaadata. A cím `https://` kell legyen; `http://` csak `localhost` és pont nélküli (konténer-) hosztnév esetén elfogadott. Átirányítás után is ez a szabály érvényes.
2. *IdP-k betöltése*: a szerver letölti a metaadatot (legfeljebb 20 MB, 20 másodperc), és listázza a benne szereplő IdP-ket. Egy IdP esetén automatikusan kiválasztja.
3. *Az egyetem IdP-je*: aggregátum esetén ki kell választani az egyetem IdP-jét.
4. URL helyett a metaadat XML-ként is beilleszthető (*Metaadat beillesztése XML-ként*).

Mentéskor az adatbázisba csak a kiválasztott IdP `EntityDescriptor` eleme kerül. A felület mutatja az IdP SSO-címét, az aláíró tanúsítvány lejáratát és SHA-256 ujjlenyomatát; az ujjlenyomatot egyeztessék az IdP üzemeltetőjével.

A metaadat letöltése mentéskor történik, ha az URL vagy a kiválasztott IdP megváltozott, vagy ha a *Metaadat újraletöltése mentéskor* be van jelölve. IdP-tanúsítványcserekor ezzel kell frissíteni. A metaadat XML-aláírását az alkalmazás nem ellenőrzi, a hitelességet a HTTPS-kapcsolat adja.

### 3.4. Bekapcsolás

| Beállítás | Jelentés |
|---|---|
| *Egyetemi bejelentkezés bekapcsolva* | Bekapcsolva a `/login` oldalon megjelenik az eduID-gomb |
| *A gomb felirata* | Legfeljebb 80 karakter; üresen „Bejelentkezés eduID-n keresztül” |
| *Automatikus fióklétrehozás (JIT)* | Bekapcsolva minden, az IdP által hitelesített felhasználónak fiók készül, felhasználó szerepkörrel. Kikapcsolva csak az előre felvett felhasználó léphet be, másnak `SAML_USER_UNKNOWN` (403) a válasz |
| *Csak a saját kérésre adott válasz elfogadása (InResponseTo)* | A kérésazonosítókat az API memóriája tárolja, ezért több API-példány esetén ki kell kapcsolni |

Bekapcsolt állapot csak akkor menthető, ha van nyilvános cím, IdP-metaadat és SP-kulcspár (`400 SSO_CONFIG_INCOMPLETE`). A mentett beállítás azonnal érvényes, újraindítás nem kell. Más API-példányok legfeljebb egy percen belül olvassák be.

A belépést privát böngészőablakban érdemes kipróbálni, így a szuperadmin munkamenete megmarad. Ha az SSO hibás, a szuperadmin jelszóval továbbra is belép, és javíthatja a beállítást.

## 4. Beállítás környezeti változóval

A felületről mentett beállítás az `app_setting` tábla `sso.config` sorában tárolódik, és elsőbbséget élvez. Amíg ilyen sor nincs, az API a környezeti változókat használja; a felület ezt jelzi („A mostani értékek a környezeti változókból származnak”). Az első mentés átveszi a környezeti értékeket, a fájlból olvasott SP-kulcspárral együtt, így az IdP-nél regisztrált kulcs megmarad.

A fájlos változat lépései:

```bash
sudo install -d -o <deploy-felhasználó> -m 700 /etc/formworkflow /etc/formworkflow/saml
bash scripts/sso-setup.sh init <host> https://idp.egyetem.hu/idp/shibboleth
```

Az `init` létrehozza az `sp.key` és `sp.crt` fájlt (meglévő kulcspárt nem ír felül), letölti az `idp-metadata.xml` fájlt, és kiírja a szerver `.env`-jébe másolandó sorokat. A kulcsok a `/srv/apps/formworkflow` könyvtáron kívül vannak, mert a deploy `rsync --delete` lépése törölné őket. A fájlos változat egyetlen IdP metaadatát fogadja el; föderációs aggregátumhoz a felületi beállítás való.

```bash
bash scripts/sso-setup.sh check /srv/apps/formworkflow/.env
```

A deploy minden futáskor elvégzi ugyanezt az ellenőrzést; a fájlos SSO-beállításra csak `SAML_ENABLED=true` esetén terjed ki, ilyenkor a `docker-compose.sso.yml` fájlt is bevonja. Hiba esetén az éles rendszer érintése nélkül leáll. Az overlay bekapcsolja a `Secure` sütit és a `SAML_VALIDATE_IN_RESPONSE_TO` ellenőrzést. A metaadat fájlból csak API-indításkor olvasódik be.

## 5. További adminisztrátorok

A szuperadmin vagy egy admin az *Adminisztráció* felületen, a felhasználó adatlapján állítja be a szerepkört (felhasználó, szerkesztő, admin). Ehhez a felhasználónak léteznie kell: JIT mellett az első belépése hozza létre, JIT nélkül a Directus Studióban (`https://<host>/cms/`) kell felvenni.

Az `ADMIN_ALLOWLIST_EMAILS` vesszővel elválasztott címei (`admin@egyetem.hu,masik@egyetem.hu`) API-újraindítás után zárolt adminok.

## 6. Mock szolgáltatások kikapcsolása

Éles környezetben a mock automatikusan kimarad: a `mock-idp` és a `uni-sp` a `saml-mock` profilhoz tartozik, a deploy pedig minden futáskor eltávolítja őket, ha léteznek. A `check` hibát jelez, ha a metadata a mock IdP-é.

Kézzel a következőkre kell figyelni:

1. Éles környezetben ne használja a `docker-compose.saml-mock.yml` fájlt és a `--profile saml-mock` kapcsolót.
2. Éles adatbázisba ne fusson a `scripts/seed-university-demo.mjs`. A demófiókok a valós címtárral ütközhetnek. Ha már lefutott, a demóadatokat el kell távolítani.
3. Ha az admin felületen a mock IdP volt beállítva, a valós IdP metaadatával kell felülírni.

Helyi fejlesztésnél a `start-local.ps1` és a `start-local.sh` mindig elindítja a mockot, és `SAML_ENABLED=true` nélkül leáll.

## 7. Ellenőrzés

| Lépés | Elvárt eredmény |
|---|---|
| `GET https://<host>/api/auth/config` | `ssoEnabled: true`, `passwordLoginEnabled: true` |
| `GET https://<host>/api/auth/saml/metadata` | SP-metaadat a `https://` címekkel és az SP-tanúsítvánnyal |
| `docker compose ... ps` | Nincs `mock-idp` és `uni-sp` |
| *Egyetemi címtár (SAML)* | „Működik” állapot, a valós IdP adatai és ujjlenyomata |
| Belépés privát ablakban az eduID-gombbal | Sikeres belépés az IdP-n keresztül |
| *Login auditlog* | `success` bejegyzés; a szuperadminé `password_login` feloldással |
| Kilépés, majd újbóli belépés | Az IdP újra kéri a hitelesítést |
| Fel nem vett felhasználó belépése JIT nélkül | Elutasítás (`SAML_USER_UNKNOWN`) |

## 8. Gyakori hibák

| Hibakód | Ok | Teendő |
|---|---|---|
| `SAML_IDP_METADATA_INVALID` | A metaadatban nincs IdP, `HTTP-Redirect` SSO-cím vagy aláíró tanúsítvány | Ellenőrizze a metaadatot |
| `SAML_IDP_ENTITY_REQUIRED` | Aggregátum, IdP kiválasztása nélkül | Válassza ki az egyetem IdP-jét |
| `SAML_IDP_METADATA_FETCH_FAILED` | A metaadat-URL nem érhető el | Ellenőrizze az URL-t és a szerver kimenő hálózatát |
| `SSO_CONFIG_INCOMPLETE` | Bekapcsolás hiányzó nyilvános cím, IdP vagy kulcspár mellett | Pótolja a hiányzó részt |
| `SAML_RESPONSE_INVALID` | Hiányzó aláírás, rossz IdP-tanúsítvány, audience- vagy időeltérés | Ellenőrizze az aláírást, a metaadatot, az entityID-t és az órákat |
| `SAML_USER_UNKNOWN` | A felhasználó nincs felvéve, a JIT ki van kapcsolva | Vegye fel a felhasználót, vagy kapcsolja be a JIT-et |
| `SAML_USER_CONFLICT` | Az e-mail-cím már másik ePPN-hez van kötve | Javítsa a felhasználó `external_identifier` mezőjét |
| `SAML_USER_INACTIVE` | A fiók felfüggesztett vagy archivált | Állítsa vissza a fiókot aktívra az admin felületen |
| `SAML_DISABLED` | Az SSO ki van kapcsolva | Kapcsolja be az admin felületen |
| `INVALID_CREDENTIALS`, `LOGIN_RATE_LIMITED` | Hibás szuperadmin-jelszó, illetve túl sok próbálkozás | Ellenőrizze az `ADMIN_PASSWORD` értékét; zároláskor várjon 15 percet |
| `SUPERADMIN_ACCOUNT_MISSING` | Az `ADMIN_EMAIL` fiók nincs a Directusban (az e-mail az első indítás után változott) | Hozza létre a fiókot ezzel a címmel a Directus Studióban |

## 9. Üzemeltetési tudnivalók

- A kilépés a helyi munkamenetet szünteti meg, Single Logout nincs.
- Az SP titkos kulcsa az adatbázisban tárolódik, ezért az adatbázis-mentést ennek megfelelően kell védeni.
- A belépési napló IP-címet és user agentet tárol, ezek személyes adatok, és szerepelniük kell az adatkezelési tájékoztatóban.
- Az API az IdP első aláíró tanúsítványát használja, ezért IdP-kulcscserekor a metaadatot az átállással egy időben kell újraletölteni.

További részletek: [SSO-MUKODES.md](SSO-MUKODES.md), [JOGOSULTSAGOK.md](JOGOSULTSAGOK.md).
