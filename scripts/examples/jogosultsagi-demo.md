# Jogosultsági demó

A demó egy olyan munkafolyamat-sablont hoz létre, amely többféle mezőt tartalmaz:

- szöveges mező,
- jelölőnégyzet,
- dátummező,
- felsorolás,
- felső szintű fájlfeltöltés,
- lista, benne szöveges mezővel, jelölőnégyzettel, dátummal és fájlfeltöltéssel.

## Feltöltés

```bash
node scripts/seed-directus-permission-demo.mjs
```

Alapértékek:

- Directus API: `http://localhost:8055`, a `DIRECTUS_SEED_BASE_URL` felülírja
- Admin e-mail: `.env` → `ADMIN_EMAIL`
- Admin jelszó: `.env` → `ADMIN_PASSWORD`

## Létrehozott felhasználók

| E-mail | Szerep |
| --- | --- |
| `permission.demo.creator@example.com` | Beadó |
| `permission.demo.jovahagyo@example.com` | Szakmai jóváhagyó |
| `permission.demo.ellenorzo@example.com` | Adatellenőrző |
| `permission.demo.irattar@example.com` | Irattár |
| `permission.demo.penzugy@example.com` | Pénzügy |

Ezek a fiókok nem szerepelnek a mock IdP-ben, ezért velük nem lehet belépni. A sablon a `Permission demo - mixed inputs` néven jelenik meg, a szerepeihez a [HR-demó](../university-demo/README.md) fiókjai is hozzárendelhetők.

## Jogosultsági szabályok

- A `Szakmai jovahagyas` állapotban a szakmai jóváhagyó nem látja a `fo_melleklet` és a `kapcsolodo_tetelek` mezőt.
- Az `Adatellenorzes` állapotban az adatellenőrző látja és szerkesztheti a fájlmezőket is.
