# Áttekintés

## Az alkalmazás

A Munkafolyamat-motor űrlap- és munkafolyamat-kezelő webalkalmazás. A szerkesztők űrlapsablonokat készítenek állapotokkal, szerepekkel és mezőszintű jogosultságokkal. A felhasználók a sablonokból munkafolyamat-példányokat indítanak, kitöltik és jóváhagyják azokat. Az adminisztrátorok a felhasználókat, a szervezeti címkéket és a beállításokat kezelik. A belépés SAML SSO-val történik.

A rendszer részei:

- **Frontend:** React egyoldalas alkalmazás.
- **Backend:** Fastify átjáró. Ez kezeli a munkameneteket, a jogosultságokat és a munkafolyamat-logikát.
- **Directus:** adatkezelő réteg a PostgreSQL adatbázis fölött. A böngésző nem éri el közvetlenül az adatait.
- **Redis:** munkamenet-tár és Directus-gyorsítótár.
- **Nginx:** egyetlen belépési pont.

## Technológiai stack

| Terület | Technológia |
| --- | --- |
| Nyelvek | TypeScript, JavaScript, CSS, HTML, Shell, PowerShell, SQL |
| Frontend | React 19.3, React Router 8.5 (data router), Vite 8.3 |
| UI és űrlapok | Bootstrap 5, React-Bootstrap, `@rjsf/react-bootstrap`, `@rjsf/validator-ajv8` |
| Interakció és export | `@dnd-kit/*`, `html2canvas`, `jspdf` |
| Backend | Node.js 26, Fastify 5.12, `@fastify/multipart`, Redis kliens 6, `@node-saml/node-saml` 5 |
| Fejlesztői eszközök | Oxlint, TypeScript 7, `tsx`, Vitest 5, jsdom, Testing Library |
| Szolgáltatások | Directus 12.6.1, Redis 8.10, PostgreSQL 18 + PostGIS 3.6, Nginx 1.31 |

## Könyvtárszerkezet

```text
.
├── backend/
│   ├── proxy/Dockerfile        # API-konténer (node:26-alpine)
│   ├── schema/                 # Séma, migrátor, indexek, sémateszt
│   └── src/
│       ├── app/                # buildApp.ts: az alkalmazás összeállítása
│       ├── modules/            # 12 modul, lásd MODULOK.md
│       ├── shared/             # Közös segédek
│       ├── tests/              # Egység- és integrációs tesztek
│       └── types/              # Fastify típusbővítések
├── docs/                       # Műszaki dokumentáció
├── frontend/
│   ├── Dockerfile              # node:26-alpine build + nginx:1.31-alpine
│   ├── nginx/                  # A frontendkonténer Nginx-beállítása
│   └── src/
│       ├── api/ components/ context/ hooks/ i18n/ pages/
│       ├── profile/ router/ test/ theme/ types/ utils/
│       └── vendor/react-json-schema-form-builder/
├── mock-idp/                   # SimpleSAMLphp teszt-IdP (saml-mock profil)
├── nginx/templates/            # Az edge-nginx sablonja
├── scripts/
│   ├── deploy-prod.sh          # Éles telepítés
│   ├── sso-setup.sh            # SSO kulcspár, metadata, konfiguráció-ellenőrzés
│   ├── start-local.ps1         # Helyi indítás Windowson
│   ├── start-local.sh          # Helyi indítás Linuxon
│   ├── seed-*.mjs              # Demóadatok
│   ├── generate-permission-schema.mjs
│   ├── examples/               # Példa sablonvázlatok
│   └── university-demo/        # Egyetemi HR-demó adatai
├── shibboleth/                 # Egyetemi referencia SP (uni-sp)
├── docker-compose.yml          # Alapkonfiguráció, 9 szolgáltatás
├── docker-compose.dev.yml      # Helyi fejlesztés: hoston futó API és Vite
├── docker-compose.saml-mock.yml # Konténeres API a mock IdP-vel
├── docker-compose.sso.yml      # Éles SSO, a deploy-prod.sh tölti be
└── .env.example                # Környezeti változók mintája
```

## Belépési pontok

| Elem | Fájl |
| --- | --- |
| Frontend HTML | `frontend/index.html` |
| Frontend indítás | `frontend/src/main.tsx` |
| Alkalmazásgyökér | `frontend/src/App.tsx` |
| Útvonalak | `frontend/src/router/routes.tsx` |
| Backend indítás | `backend/src/index.ts` |
| Backend összeállítás | `backend/src/app/buildApp.ts` |
| HTTP-kezelés | `backend/src/modules/http/routes.ts` |
| Útvonal-feloldás | `backend/src/modules/proxy/routePolicy.ts` |
| Útvonal-jogosultságok | `backend/src/modules/http/routeAccess.ts` |
