# Terheléses teszt: a javítás előtti és utáni változat összehasonlítása

- **Mérés napja:** 2026. december 28.
- **Mért rendszer:** a `szakdoga.bencearon.hu` címen futó telepítés
- **Előtte:** `5a83160` commit
- **Utána:** `bc77328` commit

## Összefoglaló

A javítás előtt a rendszer 75–100 egyidejű felhasználónál érezhetően lelassult, 200-nál pedig a mérést le kellett állítani. A javítás után 100 felhasználóig a kérések 95%-a 0,7 másodpercen belül elkészül. 200 felhasználónál a rendszer hiba nélkül működik, de az új ügy indítása lassú. 300 felhasználó már meghaladja a teljesítőképességét. Az interneten keresztül végzett mérés 100 felhasználóig hasonló eredményt adott.

| Egyidejű felhasználó | Olvasás előtte | Olvasás utána | Változás | Írás előtte | Írás utána | Változás |
|---:|---:|---:|---:|---:|---:|---:|
| 50 | 339 ms | 151 ms | −55% | 844 ms | 263 ms | −69% |
| 75 | 1058 ms | 189 ms | −82% | 2778 ms | 345 ms | −88% |
| 100 | 1986 ms | 220 ms | −89% | 7367 ms | 617 ms | −92% |
| 200 | leállítva | 2203 ms | – | leállítva | 14 982 ms | – |
| 300 | nem mért | leállítva | – | nem mért | leállítva | – |

A táblázat a 95. percentilist mutatja: a kérések 95%-a ennyi idő alatt vagy gyorsabban elkészült. Az értékek a szerveren belüli mérésből származnak.

### Mit jelent az „egyidejű felhasználó”?

Olyan felhasználót, aki a mérés teljes ideje alatt megállás nélkül dolgozik, és 5–15 másodpercenként végez egy műveletet. Ez szigorúbb, mint a bejelentkezett felhasználók száma:

| Felhasználó | Terhelés |
|---|---|
| Be van jelentkezve, de nem csinál semmit | gyakorlatilag nincs, mert a felület a háttérben nem küld ismétlődő kéréseket |
| Olvas vagy hosszabban tölt ki egy űrlapot | kevés, csak megnyitáskor és mentéskor |
| 5–15 másodpercenként végez műveletet | a mérés egy egyidejű felhasználója |

100 egyidejű felhasználónál másodpercenként kb. 1,5 új ügy indult, ami óránként kb. 5500 ügynek felel meg. Ha egy valódi felhasználó átlagosan percenként egy műveletet végez, akkor ez a szint nagyjából 600 egyszerre dolgozó embernek felel meg. A percenkénti egy művelet feltételezés, nem mért adat.

## A mérés módja

### Környezet

| | |
|---|---|
| Szerver | virtuális gép, 8 processzormag, 15 GB memória, Ubuntu 26.04 |
| Alkalmazás | 6 Docker-konténer: nginx, frontend, API, Directus, PostgreSQL, Redis |
| Mérőeszköz | k6, ugyanazon a szerveren, legfeljebb 2 processzormaggal |
| Mért cím | az alkalmazás belső címe (`127.0.0.1:8088`) |

### Egy szimulált felhasználó viselkedése

Minden szimulált felhasználónak saját fiókja és munkamenete volt. Körönként ezt csinálta:

1. Megnyitotta a Feladatok oldalt (saját adatok, ügylista, felhasználólista).
2. Ezután véletlenszerűen az alábbiak egyikét végezte:
   - kb. 40%: megnyitott egy rá váró ügyet a megjegyzésekkel együtt, majd jóváhagyta. Ha nem várt rá ügy, helyette újat indított;
   - kb. 30%: új szabadságigénylést hozott létre, kitöltötte és beküldte;
   - kb. 30%: megnézett egy meglévő ügyet.
3. A lépések között 5–15 másodpercet várt.

### Egy mérési szint

- 20 másodperc felfutás, 70 másodperc teljes terhelés, 5 másodperc lefutás.
- A mérés magától leállt, ha a válaszidő 95. percentilise 8 másodperc fölé, vagy a hibás kérések aránya 10% fölé került.
- A szintek sorrendje mindkét változatnál 50, 100, 200, 75 volt. Az új változatnál ezt a 300-as szint követte.
- Mindkét sorozat előtt 314 ügy került a rendszerbe, hogy a listák ne legyenek üresek.

## Részletes eredmények

### Áteresztőképesség és hibák

| Felhasználó | Változat | Kérés összesen | Kérés/mp | Hibás kérés | Beküldött ügy | Jóváhagyott ügy |
|---:|---|---:|---:|---:|---:|---:|
| 50 | előtte | 894 | 8,9 | 0% | 51 | 37 |
| 50 | utána | 889 | 8,9 | 0% | 57 | 36 |
| 75 | előtte | 1282 | 12,8 | 0% | 67 | 52 |
| 75 | utána | 1356 | 13,6 | 0% | 78 | 46 |
| 100 | előtte | 1548 | 15,5 | 0% | 89 | 61 |
| 100 | utána | 1804 | 18,0 | 0% | 110 | 64 |
| 200 | előtte (leállítva) | 548 | 21,2 | 0% | 0 | 0 |
| 200 | utána | 3066 | 30,7 | 0% | 152 | 120 |
| 300 | utána (leállítva) | 913 | 35,4 | 0% | 0 | 0 |

A leállított szintek a felfutás közben szakadtak meg, ezért nincs bennük befejezett írási művelet. A leállítást a válaszidő okozta, hibás kérés ott sem volt.

### Válaszidő műveletenként

Minden cellában medián / 95. percentilis, ezredmásodpercben.

| Művelet | 50 előtte | 50 utána | 75 előtte | 75 utána | 100 előtte | 100 utána | 200 utána |
|---|---:|---:|---:|---:|---:|---:|---:|
| Feladatok lista | 207 / 452 | 103 / 198 | 417 / 1073 | 106 / 240 | 689 / 2048 | 114 / 316 | 446 / 2879 |
| Ügy megnyitása | 143 / 367 | 75 / 189 | 397 / 1324 | 96 / 215 | 623 / 2211 | 111 / 272 | 417 / 3100 |
| Ügy létrehozása | 170 / 432 | 132 / 261 | 588 / 1745 | 156 / 323 | 3331 / 8709 | 197 / 655 | 9264 / 19 680 |
| Ügy beküldése | 471 / 881 | 150 / 226 | 935 / 2575 | 190 / 353 | 2922 / 5661 | 198 / 664 | 903 / 3426 |
| Jóváhagyás | 351 / 753 | 145 / 270 | 1086 / 3313 | 176 / 273 | 3671 / 5280 | 200 / 401 | 981 / 4043 |

### Processzorhasználat

A konténereknél 100% egy teljes processzormagot jelent, a szervernél a 100% mind a 8 magot. Az értékek a mérési szint átlagai, zárójelben a legnagyobb mért érték.

| Felhasználó | Változat | Szerver | Directus | API | PostgreSQL |
|---:|---|---:|---:|---:|---:|
| 50 | előtte | 24% | 87% (158%) | 15% (35%) | 8% (22%) |
| 50 | utána | 28% | 46% (106%) | 13% (53%) | 6% (14%) |
| 75 | utána | 32% | 61% (119%) | 19% (50%) | 9% (21%) |
| 100 | előtte | 33% | 110% (167%) | 31% (86%) | 11% (21%) |
| 100 | utána | 33% | 79% (136%) | 22% (62%) | 10% (19%) |
| 200 | előtte (leállítva) | 39% | 139% (167%) | 44% (75%) | 5% (12%) |
| 200 | utána | 40% | 114% (158%) | 31% (61%) | 16% (25%) |
| 300 | utána (leállítva) | 46% | 122% (136%) | 39% (56%) | 12% (17%) |

A szerver értékében a mérőprogram és a gépen futó többi szolgáltatás is benne van. A 75-ös szinthez a javítás előtt nem készült processzormérés.

A szerver egyik szinten sem volt teljesen leterhelve. A korlát a Directus, amely kb. másfél processzormagnál többet nem használt ki.

## Mérés az interneten keresztül

Az új változatot (`bc77328`) egy külső, otthoni hálózatra kötött számítógépről is megmértük, a nyilvános `https://szakdoga.bencearon.hu` címen át. Ebben a mérésben az internet, a Cloudflare és a külső nginx késleltetése is benne van. A felhasználók viselkedése, a feltöltött 314 ügy és a szintek sorrendje ugyanaz volt, mint a szerveren belüli mérésnél. A mérőprogram a böngészőkhöz hasonlóan tömörített válaszokat kért.

Minden cellában medián / 95. percentilis, ezredmásodpercben.

| Felhasználó | Olvasás a szerverről | Olvasás az internetről | Írás a szerverről | Írás az internetről | Hibás kérés |
|---:|---:|---:|---:|---:|---:|
| 50 | 66 / 151 | 128 / 197 | 142 / 263 | 196 / 313 | 0% |
| 75 | 69 / 189 | 143 / 238 | 171 / 345 | 229 / 393 | 0% |
| 100 | 76 / 220 | 153 / 466 | 198 / 617 | 282 / 637 | 0% |

A hálózati út a mediánhoz 0,05–0,08 másodpercet adott hozzá. A 100-as szinten az olvasás 95. percentilise ennél jobban nőtt. Egyetlen mérésből nem dönthető el, hogy ezt a hálózat vagy véletlen ingadozás okozta.

**200 felhasználónál a mérés innen nem adott érvényes eredményt.** Mindhárom próbálkozás megszakadt, a lassabb felfutású is, mert az új kapcsolatok egy része nem jött létre. A szerver naplójában nem volt hibás válasz, tehát ezek a kérések nem jutottak el az alkalmazásig. A mérőprogram IPv4-en kapcsolódott, a közben IPv6-on nyitott próbakapcsolatok mind sikerültek. A valószínű ok az, hogy a router, a szolgáltató vagy a Cloudflare korlátozza az egy címről érkező sok új kapcsolatot. A pontos hely nem ismert. Mivel egy közös intézményi hálózatról érkező sok felhasználónál is előfordulhat hasonló korlát, ezt az éles bevezetés előtt érdemes kipróbálni.

## Mi változott a két változat között?

**1. A Feladatok lista szűrése az adatbázisban történik.** Korábban az API minden lekérésnél az összes felhasználó összes ügyét betöltötte, és maga válogatta ki a megfelelőket. Most az ügy szereplői egy külön mezőben (`instance.participant_refs`) is szerepelnek, így az adatbázis csak a szóba jöhető ügyeket adja vissza. A hozzáférésről továbbra is az API jogosultsági szabálya dönt, minden ügynél külön.

**2. Az ügy betöltése kevesebb kérésből áll.** Egy betöltés korábban háromszor kérte le ugyanazt az ügyet, és kétszer az olvasottsági adatot. Most mindkettőt egyszer kéri le. A megjegyzések és a fájlok végpontjai már nem kezelik az olvasottságot.

**A lista tartalma nem változott.** A régi és az új kód listáinak összehasonlítása 19 felhasználóval és 306 véletlenszerű ügy mellett, hat tagsági helyzetben történt: alapállapot, kilépő csoporttagok, új osztálytagság, kikapcsolt osztály, üres csoportok és felfüggesztett felhasználó. A végleges kóddal minden felhasználó listája mind a hat helyzetben megegyezett.

## Következő szűk keresztmetszet

Az alábbi adatok a szerveren belüli mérés naplóiból származnak.

**1. Új ügy létrehozása.** Egy űrlapból egyszerre csak egy ügy jöhet létre, hogy a sorszámok egymás után következzenek. Az egyszerre érkező indítások ezért egymásra várnak. 200 felhasználónál:

| | |
|---|---:|
| Létrehozás teljes ideje (medián) | 9,3 mp |
| Ebből várakozás a sorban (medián) | 8,9 mp |
| Az ügy tényleges létrehozása (medián) | 0,24 mp |
| Érkező indítások | 2,5 / mp |
| Kiszolgálható indítások | 2,3 / mp |

Több indítás érkezett, mint amennyit a rendszer ki tudott szolgálni, ezért a sor folyamatosan nőtt. Az összes létrehozási idő 95%-a várakozás volt. A mérésben minden felhasználó ugyanazt az űrlapot indította. Ez a legkedvezőtlenebb eset, mert minden űrlapnak külön sora van.

Lehetséges javítás: csak a sorszám kiosztása maradjon sorban, az ügyek mentése pedig párhuzamosan fusson.

**2. A Directus kapacitása.** A Directus egyetlen folyamatban fut, és 200 felhasználónál ez telik meg. Emiatt minden kérése lelassul, a sorszám kiosztása is. Lehetséges javítás: a Directus indítása több folyamattal. Ennek hatását még nem mértük.

**A felhasználó ellenőrzése nem önálló szűk keresztmetszet.** 200 felhasználónál a Directus-kérések 19%-át adta. Terheletlenebb állapotban, 50 felhasználónál átlagosan 28 ms alatt elkészült, a többi kérés 26 ms alatt. Az ellenőrzések közel fele 30 másodpercen belüli ismétlés volt, ezek összevonhatók. A mérés ezt a terhelést felnagyítja, mert minden körben újra lekérte a munkamenetet, a valódi felület viszont csak az oldal betöltésekor.

## A mérés korlátai

- **Egy mérés szintenként.** A kisebb eltérések véletlenszerűek is lehetnek. A 75 és 100 felhasználónál mért többszörös különbség ennél jóval nagyobb.
- **A régi és az új változat összevetésében a hálózat nincs benne.** Ez a mérés a szerveren belül futott. Az interneten keresztül csak az új változat mérése készült el, 100 felhasználóig.
- **A belépés nincs benne.** A munkamenetek előre elkészültek, a SAML-belépés terhelhetőségét ez a teszt nem mutatja.
- **A szerveren belüli mérésnél a mérőprogram ugyanazon a gépen futott**, így a processzoridő egy részét ő használta. Ez mindkét változatnál azonos volt.
- **Az ügyek száma nem volt végig azonos.** A régi sorozat előtt egy 10 felhasználós próba is lefutott, 28 beküldött üggyel. Az új változat viszont több ügyet dolgozott fel, ezért a későbbi szintjei több üggyel indultak: 50 felhasználónál 316, 100-nál 379, 200-nál 500, 75-nél 698, 300-nál 785 volt a rendszerben.
- **Az új változat első mérése érvénytelen volt**, mert a feltöltés közben a kérések 76%-a hibára futott. A felhasználólista 45 másodperces gyorsítótára még nem tartalmazta az új tesztfelhasználókat. Ennek számai nem szerepelnek itt, a táblázatok a megismételt mérésből származnak.
