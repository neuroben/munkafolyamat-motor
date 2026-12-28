# Egyetemi HR-demó

A közös adatforrás a `users.json`, `tags.json` és a `templates/` könyvtár. A Directus-feltöltő és a PHP mock IdP ugyanazt a `users.json` fájlt használja, így a név, az e-mail, a szervezeti egység és az SSO-fiók összhangban marad.

## Feltöltés

Futó helyi infrastruktúra és migrált séma mellett, a repository gyökeréből:

```shell
npm --prefix backend ci
node scripts/seed-university-demo.mjs
docker compose -f docker-compose.yml -f docker-compose.dev.yml --profile saml-mock up -d --no-deps --force-recreate mock-idp
```

A feltöltő a gyökér `.env` adminadatait és `DIRECTUS_PORT` beállítását használja. Opcionális felülírások: `DIRECTUS_DIRECT_URL`, `DIRECTUS_ADMIN_EMAIL`, `DIRECTUS_ADMIN_PASSWORD`. A backend `tsx` fejlesztői függőségével a tényleges gateway sablonvalidátorát futtatja, még az első adatírás előtt.

Újrafuttatáskor e-mail alapján megtartja a meglévő demófelhasználó azonosítóját; új felhasználónál determinisztikus UUID-t használ. A tageket típus és slug, a tagságot felhasználó és tag, a sablonokat/verziókat stabil UUID alapján keresi. A demóhoz tartozó profilokat és sablondefiníciókat frissíti; nem hoz létre újabb verziót minden futtatáskor. A tagságokat hozzáadja, kézzel felvett tagokat és egyéb rekordokat nem töröl. A sablonverziók bemutató-fixture-ök: újrafuttatáskor visszaállnak a repositoryban tárolt definícióra.

Az admin `admin@example.com` fiókot nem módosítja. A demófelhasználók `user` szerepkörrel jönnek létre, az alkalmazásba SSO-val lépnek be. Szerkesztői vagy admin szerepkört egy adminisztrátor ad a felhasználó adatlapján, vagy az `ADMIN_ALLOWLIST_EMAILS` lista.

## Öt sablon élő teszteléshez

```shell
node scripts/seed-additional-templates.mjs --check
node scripts/seed-additional-templates.mjs
```

Ez külön feltöltés: a meglévő sablonokat, felhasználókat, tagságokat és jogosultságokat nem módosítja. Újrafuttatáskor az azonosító alapján már létező sablonokat megtartja. A demófelhasználóknak és csoportoknak már létezniük kell. A sablonok és a kitöltési példák forrása az `additional-templates.mjs`; feltöltés előtt a tényleges backend-validátor ellenőrzi őket. A `--check` nem ír az adatbázisba.

| Sablon | Folyamat | Amit ki lehet próbálni |
| --- | --- | --- |
| Eszközbeszerzési igény | Beadás → Jóváhagyás (bárki elég: Vezetők vagy Gazdasági Igazgatóság) → Beszerzés (Tímea) | Tétellista legördülővel és számokkal, feltételes csoport fájllal, két szerep által írható keretösszeg. Sándor mindkét jóváhagyó szerepben benne van |
| Külföldi kiküldetés | Beadás → Szakmai és pénzügyi jóváhagyás (mindenki: Vezetők, Pénzügy) → Dékáni döntés (Zoltán) | Dátum és időpont, szöveglista, jelölőnégyzet-csoport, két feltételes csoport, a beadó elől rejtett pénzügyi megjegyzés |
| Rendezvény bejelentése | Beadás → Egyeztetés (legalább kettő: Tanulmányi Osztály, Informatika, Géza) → Engedélyezés (László) | Idő mező, számhatárok, feltételes csoportban jelölőnégyzet-csoport, három párhuzamos szerep |
| Informatikai hibabejelentés | Beadás → Megoldás (Informatika) | Rövid, kétlépéses ügy: alapértelmezett érték, mezőleírás, képfeltöltés, rejtett belső megjegyzés |
| TDK-dolgozat benyújtása | Beadás → Formai ellenőrzés (Tanulmányi ügyintézők) → Bírálat (Béla) → Bizottsági döntés (Vezetők) → Archiválás (Eszter) | Lista soronkénti fájllal, e-mail, webcím és minta szerinti kód, kötelező fájl, rejtett bírálat, lépés átugrása a formai ellenőrzésből |

Beadónak Ferenc vagy Orsolya való: egyik jóváhagyó csoportban sincsenek benne. Az indítóoldalon töltsd be az alapértelmezett összerendelést.

## Belépések

Alkalmazás: http://localhost:8088. Nyomd meg az SSO-belépést. A mock IdP a http://localhost:8089 címen működik. Mind a 18 fiókot a feltöltő hozza létre a Directusban.

| Belépőnév | Jelszó | Név | E-mail | Beosztás |
| --- | --- | --- | --- | --- |
| anna | anna1234 | Kovács Anna | kovacs.anna@demo.hu | HR-ügyintéző |
| bela | bela1234 | Nagy Béla | nagy.bela@demo.hu | Tanszékvezető |
| csilla | csilla1234 | Szabó Csilla | szabo.csilla@demo.hu | HR-vezető |
| daniel | daniel1234 | Kiss Dániel | kiss.daniel@demo.hu | Rendszergazda |
| eszter | eszter1234 | Tóth Eszter | toth.eszter@demo.hu | Tanulmányi ügyintéző |
| ferenc | ferenc1234 | Nagy Ferenc | nagy.ferenc@demo.hu | Oktató |
| judit | judit1234 | Farkas Judit | farkas.judit@demo.hu | HR-ügyintéző |
| katalin | katalin1234 | Varga Katalin | varga.katalin@demo.hu | Bérügyintéző |
| laszlo | laszlo1234 | Kovács László | kovacs.laszlo@demo.hu | Intézetigazgató |
| monika | monika1234 | Balogh Mónika | balogh.monika@demo.hu | Pénzügyi ügyintéző |
| norbert | norbert1234 | Molnár Norbert | molnar.norbert@demo.hu | Pénzügyi ügyintéző |
| orsolya | orsolya1234 | Németh Orsolya | nemeth.orsolya@demo.hu | Oktató |
| peter | peter1234 | Takács Péter | takacs.peter@demo.hu | Rendszergazda |
| reka | reka1234 | Szalai Réka | szalai.reka@demo.hu | Tanulmányi ügyintéző |
| sandor | sandor1234 | Horváth Sándor | horvath.sandor@demo.hu | Gazdasági vezető |
| timea | timea1234 | Lakatos Tímea | lakatos.timea@demo.hu | Beszerző |
| zoltan | zoltan1234 | Tóth Zoltán | toth.zoltan@demo.hu | Dékáni jóváhagyó |
| geza | geza1234 | Papp Géza | papp.geza@demo.hu | Munkavédelmi koordinátor |

## Szervezet és alapértelmezett kiosztások

A `tags.json` tartalmazza a 9 csoport, 6 szervezeti egység és 2 projekt teljes tagságát. A projektek: **Oktatói továbbképzés** és **Egyetemi beléptetés**. A felhasználó profiljának `department` értéke és a szervezeti tagság a közös listában egyezik.

| Sablon | Státuszok | Jóváhagyók |
| --- | --- | --- |
| Szabadságigénylés | Beadás → Vezetői jóváhagyás → Lezárt | Vezetők csoport |
| Konferencia- és továbbképzési kérelem | Beadás → HR-előellenőrzés → Párhuzamos szakmai és pénzügyi jóváhagyás → Tanulmányi véglegesítés → Lezárt | HR-ügyintézők, Vezetők, Pénzügy csoportok; Tanulmányi Osztály szervezeti egység |
| Új egyetemi munkatárs beléptetése | Beadás → HR-jóváhagyás → Munkaügyi előkészítés → Informatikai előkészítés → Munkavédelmi ellenőrzés → Lezárt | Csilla, Katalin, Informatika csoport, Géza |

A „Lezárt” státuszt az alkalmazás futásidőben generálja. A definíciós fájlokban a teljes 3/5/6 státusz látható, a feltöltő a natív tárolási modellnek megfelelően 2/4/5 üzleti státuszt és azok jogosultságait menti.

A párhuzamos státusz `all-of`: a szakmai és a pénzügyi szerepből is kell egy jóváhagyás. Egy csoportos szerephez a csoport bármely jogosult tagjának döntése elegendő; nem kell minden csoporttagnak külön jóváhagynia. A két szerep egymás mezőit csak olvassa. A státuszátugrás minden szerepnél tiltott.

## Kipróbálás

Indíts **Ferenc** vagy **Orsolya** fiókjával: egyikük sem tagja az alapértelmezett jóváhagyó csoportoknak, így nem ütköznek önjóváhagyási tiltásba.

1. Válassz sablont az alkalmazásban, majd az indítóoldalon töltsd be a sablon alapértelmezett összerendelését. A beadó mindig a bejelentkezett felhasználó. A csoportok aktuális tagsága feloldódik a jóváhagyókhoz.
2. Szabadságnál töltsd ki a kérelem mezőit; Béla vezetőként lezárhatja.
3. Konferenciánál Anna végzi a HR-előellenőrzést. Béla szakmai jóváhagyása után a folyamat még vár; Mónika pénzügyi jóváhagyása után Eszter tanulmányi véglegesítéséhez jut.
4. Beléptetésnél Csilla → Katalin → Dániel vagy Péter → Géza sorrendben halad a folyamat.

Közvetlen indítóoldalak:

- Szabadság: http://localhost:8088/instance/start/337045ea-129e-4610-a567-a2a47da5a947
- Konferencia: http://localhost:8088/instance/start/c19e152c-6e43-47dc-9c15-5f69c6e437d7
- Beléptetés: http://localhost:8088/instance/start/07057db1-008c-4a89-b6bb-416f4ee70ba1

## Ellenőrzések

Adatbázis nélküli definíció- és gateway-validáció:

```shell
node --test scripts/university-demo/demo.test.mjs
```

Teljes élő ellenőrzés, a feltöltés és mock SSO indítása után:

```shell
node scripts/university-demo/verify.mjs
```

Ez újrafuttatja a seedet, ellenőrzi a rekordszámok változatlanságát és az admin megőrzését, a tagságokat, mind a 18 tényleges SAML-belépést, valamint Ferenc és Orsolya mindhárom teljes folyamatát. A közepes folyamatnál ellenőrzi a párhuzamos várakozást és az idegen mező írásának tiltását. A hat létrehozott tesztpéldányt és a tesztmunkameneteket végül eltakarítja. A sikeres tesztbelépések auditbejegyzései megmaradnak.
