// Templates for live testing: together they use every field type, completion
// policy and assignment type. They do not change the original HR fixtures.
const field = (key, title, sample, schema, ui, options = {}) => ({ key, sample, schema: { type: 'string', title, ...schema }, ui, ...options });
const text = (key, title, sample, options) => field(key, title, sample, { minLength: 2, maxLength: 300 }, undefined, options);
const note = (key, title, sample, options) => field(key, title, sample, { maxLength: 3000 }, { 'ui:widget': 'textarea' }, options);
const formatted = (key, title, format, sample, options) => field(key, title, sample, { format }, undefined, options);
const integer = (key, title, sample, range = { minimum: 0 }, options) => field(key, title, sample, { type: 'integer', ...range }, undefined, options);
const amount = (key, title, sample, options) => field(key, title, sample, { type: 'number', minimum: 0 }, undefined, options);
const checkbox = (key, title, options) => field(key, title, true, { type: 'boolean' }, undefined, options);
const dropdown = (key, title, values, options) => field(key, title, values[0], { enum: values }, undefined, options);
const radio = (key, title, values, options) => field(key, title, values[0], { enum: values }, { 'ui:widget': 'radio' }, options);
const checkboxes = (key, title, values, options) =>
  field(key, title, values.slice(0, 2), { type: 'array', uniqueItems: true, items: { type: 'string', enum: values } }, { 'ui:widget': 'checkboxes' }, options);

const PDF = ['application/pdf'];
const IMAGES = ['image/png', 'image/jpeg'];
const files = (key, title, allowedMimeTypes, options) => field(key, title, [], {
  type: 'array', default: [],
  items: { type: 'object', properties: {
    fileId: { type: 'string' }, filenameDownload: { type: 'string' }, assetUrl: { type: 'string' }, mimeType: { type: 'string' },
    size: { type: 'number' }, uploadedAt: { type: 'string' }, uploadedBy: { type: 'string' },
  } },
}, { 'ui:field': 'workflow-files', 'ui:options': { allowedMimeTypes, maxFileSize: 5 } }, options);

const propertiesOf = fields => Object.fromEntries(fields.map(f => [f.key, f.schema]));
const requiredOf = fields => fields.filter(f => !f.optional).map(f => f.key);
const uiOf = fields => ({ 'ui:order': fields.map(f => f.key), ...Object.fromEntries(fields.filter(f => f.ui).map(f => [f.key, f.ui])) });
const samplesOf = fields => Object.fromEntries(fields.map(f => [f.key, f.sample]));

const words = (key, title, sample, options) => field(key, title, sample, { type: 'array', items: { type: 'string', default: '' } }, undefined, options);
const list = (key, title, itemFields, options) => field(key, title, [samplesOf(itemFields)], {
  type: 'array', minItems: 1, items: { type: 'object', properties: propertiesOf(itemFields), required: requiredOf(itemFields) },
}, { items: uiOf(itemFields) }, options);
// Same shape as the conditional group of the template editor.
const conditional = (key, title, switchTitle, innerFields, options) => field(key, title, { enabled: true, ...samplesOf(innerFields) }, {
  type: 'object',
  properties: { enabled: { type: 'boolean', title: switchTitle } },
  dependencies: { enabled: { oneOf: [
    { properties: { enabled: { enum: [true] }, ...propertiesOf(innerFields) }, required: requiredOf(innerFields) },
    { properties: { enabled: { enum: [false] } } },
  ] } },
}, { ...uiOf(innerFields), 'ui:order': ['enabled', ...innerFields.map(f => f.key)], 'ui:classNames': 'app-conditional-group' }, { optional: true, ...options });

const optional = { optional: true };
/** Written by the given roles in the given step; everybody else reads it, except the roles in `hiddenFrom`. */
const by = (step, roles, options = {}) => ({ step, writers: roles, ...options });

const catalog = [
  {
    slug: 'eszkozbeszerzes', title: 'Eszközbeszerzési igény',
    description: 'Tételes beszerzési igény. Elég a vezető vagy a gazdasági terület jóváhagyása.',
    roles: {
      vezeto: ['Vezető', { type: 'group', ref: 'vezetok' }],
      gazdasagi: ['Gazdasági jóváhagyó', { type: 'department', ref: 'gazdasagi' }],
      beszerzo: ['Beszerző', { type: 'user', ref: 'timea' }],
    },
    steps: [['Jóváhagyás', ['vezeto', 'gazdasagi'], { mode: 'any-of' }], ['Beszerzés', ['beszerzo']]],
    fields: [
      text('igeny_targya', 'Igény tárgya', 'Oktatólabor bővítése'),
      radio('beszerzes_tipusa', 'Beszerzés típusa', ['Új eszköz', 'Csere', 'Bővítés']),
      list('tetelek', 'Tételek', [
        text('megnevezes', 'Megnevezés', '27 colos monitor'),
        dropdown('kategoria', 'Kategória', ['Informatika', 'Bútor', 'Laboreszköz', 'Egyéb']),
        integer('darab', 'Darabszám', 4, { minimum: 1 }),
        amount('egysegar', 'Egységár (Ft)', 74990.5),
      ]),
      dropdown('koltseghely', 'Költséghely', ['MUSZ-2026-01', 'MUSZ-2026-02', 'INF-2026-01']),
      formatted('hatarido', 'Szükséges legkésőbb', 'date', '2027-02-15'),
      conditional('palyazat', 'Pályázati forrás', 'Pályázatból fizetjük', [
        text('azonosito', 'Pályázat azonosítója', 'GINOP-2.3.4-15'),
        formatted('elszamolas', 'Elszámolás határideje', 'date', '2027-06-30'),
        files('szerzodes', 'Támogatói szerződés', PDF, optional),
      ]),
      files('arajanlatok', 'Árajánlatok', PDF, optional),
      note('indoklas', 'Indoklás', 'A labor munkaállomásainak bővítése a párhuzamos gyakorlatokhoz.'),
      amount('jovahagyott_keret', 'Jóváhagyott keret (Ft)', 300000, by(1, ['vezeto', 'gazdasagi'], optional)),
      note('dontes_indoklasa', 'Döntés indoklása', 'Az igény megalapozott.', by(1, ['vezeto', 'gazdasagi'], optional)),
      text('rendeles_szama', 'Rendelés száma', 'R-2027-0012', by(2, ['beszerzo'])),
      formatted('szallitas', 'Várható szállítás', 'date', '2027-02-01', by(2, ['beszerzo'])),
    ],
  },
  {
    slug: 'kulfoldi-ut', title: 'Külföldi kiküldetés',
    description: 'Külföldi út engedélyezése. A szakmai és a pénzügyi jóváhagyás is kell, majd a dékán dönt.',
    roles: {
      szakmai: ['Szakmai jóváhagyó', { type: 'group', ref: 'vezetok' }],
      penzugy: ['Pénzügyi jóváhagyó', { type: 'group', ref: 'penzugy' }],
      dekan: ['Dékán', { type: 'user', ref: 'zoltan' }],
    },
    steps: [['Szakmai és pénzügyi jóváhagyás', ['szakmai', 'penzugy'], { mode: 'all-of' }], ['Dékáni döntés', ['dekan']]],
    fields: [
      text('uticel', 'Úticél és fogadó intézmény', 'Bécsi Műszaki Egyetem'),
      radio('ut_celja', 'Út célja', ['Konferencia', 'Kutatás', 'Oktatás']),
      formatted('indulas', 'Indulás', 'date-time', '2027-03-10T06:30:00.000Z'),
      formatted('hazaerkezes', 'Hazaérkezés', 'date-time', '2027-03-12T18:00:00.000Z'),
      words('orszagok', 'Érintett országok', ['Ausztria', 'Szlovákia'], optional),
      checkboxes('kozlekedes', 'Közlekedés', ['Vonat', 'Autóbusz', 'Repülő', 'Saját gépkocsi']),
      conditional('szallas', 'Szállás', 'Szállást kérek', [
        integer('ejszakak', 'Éjszakák száma', 2, { minimum: 1, maximum: 30 }),
        text('igeny', 'Szállásigény', 'Egyágyas szoba', optional),
      ]),
      conditional('eloleg', 'Előleg', 'Előleget kérek', [
        amount('osszeg', 'Előleg összege (Ft)', 80000),
        text('bankszamla', 'Bankszámlaszám', '11773016-11111018-00000000'),
      ]),
      checkbox('biztositas', 'Van érvényes utasbiztosításom'),
      files('meghivo', 'Meghívó vagy program', [...PDF, ...IMAGES], optional),
      amount('elfogadott_koltseg', 'Elfogadott költség (Ft)', 210000, by(1, ['szakmai', 'penzugy'], optional)),
      note('szakmai_velemeny', 'Szakmai vélemény', 'Az út illeszkedik a tanszék kutatási tervéhez.', by(1, ['szakmai'], optional)),
      note('penzugyi_megjegyzes', 'Belső pénzügyi megjegyzés', 'A keret a K+F sorról terhelhető.', by(1, ['penzugy'], { optional: true, hiddenFrom: ['beado'] })),
      radio('dekani_dontes', 'Dékáni döntés', ['Támogatom', 'Feltétellel támogatom'], by(2, ['dekan'])),
    ],
  },
  {
    slug: 'rendezveny', title: 'Rendezvény bejelentése',
    description: 'Egyetemi rendezvény egyeztetése. Három területből legalább kettőnek jóvá kell hagynia.',
    roles: {
      terem: ['Teremfelelős', { type: 'department', ref: 'tanulmanyi' }],
      informatika: ['Informatika', { type: 'group', ref: 'informatika' }],
      munkavedelem: ['Munkavédelem', { type: 'user', ref: 'geza' }],
      engedelyezo: ['Engedélyező', { type: 'user', ref: 'laszlo' }],
    },
    steps: [['Egyeztetés', ['terem', 'informatika', 'munkavedelem'], { mode: 'at-least', threshold: 2 }], ['Engedélyezés', ['engedelyezo']]],
    fields: [
      text('nev', 'Rendezvény neve', 'Robotikai nyílt nap'),
      dropdown('tipus', 'Típus', ['Nyílt nap', 'Konferencia', 'Verseny', 'Ünnepség']),
      formatted('nap', 'Dátum', 'date', '2027-04-14'),
      formatted('kezdes', 'Kezdés', 'time', '14:00:00'),
      integer('letszam', 'Várható létszám', 120, { minimum: 1, maximum: 1000 }),
      radio('helyszin', 'Helyszín', ['Egyetemi terem', 'Aula', 'Szabadtér']),
      checkboxes('technika', 'Technikai igény', ['Projektor', 'Hangosítás', 'Élő közvetítés', 'Külön Wi-Fi'], optional),
      conditional('vendeglatas', 'Vendéglátás', 'Lesz vendéglátás', [
        integer('adag', 'Adagok száma', 100, { minimum: 1 }),
        checkboxes('etrend', 'Étrend', ['Vegetáriánus', 'Vegán', 'Gluténmentes', 'Laktózmentes'], optional),
      ]),
      files('program', 'Részletes program', PDF, optional),
      text('kijelolt_terem', 'Kijelölt terem', 'A-102', by(1, ['terem'], optional)),
      note('informatikai_feladatok', 'Informatikai feladatok', 'Külön hálózat a bemutatónak.', by(1, ['informatika'], optional)),
      checkboxes('biztonsagi_feltetelek', 'Biztonsági feltételek', ['Tűzoltó készülék', 'Elsősegély', 'Portaszolgálat'], by(1, ['munkavedelem'], optional)),
      text('engedely_szama', 'Engedély száma', 'E-2027-031', by(2, ['engedelyezo'])),
    ],
  },
  {
    slug: 'hibabejelentes', title: 'Informatikai hibabejelentés',
    description: 'Rövid, kétlépéses bejelentés. A megoldást az informatika rögzíti.',
    roles: { informatikus: ['Informatikus', { type: 'group', ref: 'informatika' }] },
    steps: [['Megoldás', ['informatikus']]],
    fields: [
      dropdown('tema', 'Hiba jellege', ['Hálózat', 'Számítógép', 'Nyomtató', 'Egyetemi rendszer']),
      field('surgosseg', 'Sürgősség', 'Sürgős', { enum: ['Ráér', 'Normál', 'Sürgős'], default: 'Normál' }, { 'ui:widget': 'radio' }),
      checkboxes('erintett_rendszerek', 'Érintett rendszerek', ['Neptun', 'Moodle', 'Levelezés', 'Nem tudom'], optional),
      field('leltari_szam', 'Leltári szám', 'SZE-004512', { maxLength: 30, description: 'Az eszköz matricáján található.' }, undefined, optional),
      formatted('hiba_ideje', 'Mikor jelentkezett?', 'date-time', '2027-01-11T08:15:00.000Z', optional),
      note('leiras', 'A hiba leírása', 'A tanári gép nem éri el a hálózati meghajtót.'),
      files('kepernyokepek', 'Képernyőképek', IMAGES, optional),
      conditional('visszahivas', 'Visszahívás', 'Telefonos visszahívást kérek', [
        text('telefon', 'Telefonszám', '+36 30 123 4567'),
        checkboxes('idosav', 'Mikor hívhatunk?', ['Délelőtt', 'Délután'], optional),
      ]),
      note('belso_megjegyzes', 'Belső megjegyzés', 'Lejárt a gép tanúsítványa.', by(1, ['informatikus'], { optional: true, hiddenFrom: ['beado'] })),
      radio('eredmeny', 'Eredmény', ['Megoldva', 'Eszközcsere szükséges', 'Nem reprodukálható'], by(1, ['informatikus'])),
      note('megoldas', 'Megoldás leírása', 'A tanúsítványt megújítottuk, a meghajtó elérhető.', by(1, ['informatikus'])),
    ],
  },
  {
    slug: 'tdk', title: 'TDK-dolgozat benyújtása',
    description: 'Dolgozat ellenőrzése, bírálata és elfogadása öt lépésben. A formai ellenőr átugorhatja a bírálatot.',
    roles: {
      ellenor: ['Formai ellenőr', { type: 'group', ref: 'tanulmanyi-ugyintezok' }, { allowStatusJump: true }],
      biralo: ['Bíráló', { type: 'user', ref: 'bela' }],
      bizottsag: ['Bizottság', { type: 'group', ref: 'vezetok' }],
      archivalo: ['Archiváló', { type: 'user', ref: 'eszter' }],
    },
    steps: [['Formai ellenőrzés', ['ellenor']], ['Bírálat', ['biralo']], ['Bizottsági döntés', ['bizottsag']], ['Archiválás', ['archivalo']]],
    fields: [
      text('cim', 'Dolgozat címe', 'Munkafolyamatok modellezése'),
      dropdown('szekcio', 'Szekció', ['Informatika', 'Gépészet', 'Villamosmérnöki', 'Építészet']),
      list('szerzok', 'Szerzők', [
        text('nev', 'Név', 'Nagy Ferenc'),
        field('neptun', 'Neptun-kód', 'ABC123', { pattern: '^[A-Z0-9]{6}$' }),
        formatted('email', 'E-mail', 'email', 'nagy.ferenc@demo.hu'),
        files('igazolas', 'Jogviszony-igazolás', PDF, optional),
      ]),
      words('kulcsszavak', 'Kulcsszavak', ['munkafolyamat', 'űrlap'], optional),
      formatted('weboldal', 'Projekt weboldala', 'uri', 'https://example.org/tdk', optional),
      conditional('titkositas', 'Titkosítás', 'A dolgozat titkosítását kérem', [
        note('ok', 'Titkosítás oka', 'Ipari partner üzleti titka.'),
        formatted('lejarat', 'Titkosítás vége', 'date', '2029-12-31'),
      ]),
      files('dolgozat', 'Dolgozat', PDF),
      checkbox('nyilatkozat', 'A dolgozat a szerzők saját munkája'),
      checkboxes('formai_hibak', 'Formai hibák', ['Hiányos irodalomjegyzék', 'Terjedelem', 'Ábrák minősége'], by(1, ['ellenor'], optional)),
      integer('pontszam', 'Pontszám (0–100)', 87, { minimum: 0, maximum: 100 }, by(2, ['biralo'], { optional: true, hiddenFrom: ['beado'] })),
      note('biralat', 'Bírálat', 'Átgondolt felépítés, gondos értékelés.', by(2, ['biralo'], { optional: true, hiddenFrom: ['beado'] })),
      radio('bizottsagi_dontes', 'Bizottsági döntés', ['Elfogadva', 'Elutasítva'], by(3, ['bizottsag'])),
      text('irattari_szam', 'Irattári szám', 'TDK-2027-018', by(4, ['archivalo'])),
    ],
  },
];

export const additionalTemplates = catalog.map((entry) => {
  const fields = entry.fields.map(f => ({ step: 0, writers: ['beado'], hiddenFrom: [], ...f }));
  const roles = [
    { roleName: 'beado', displayName: 'Beadó', cardinality: 'single', required: false },
    ...Object.entries(entry.roles).map(([roleName, [displayName, binding]]) => (
      { roleName, displayName, cardinality: binding.type === 'user' ? 'single' : 'multi', required: true }
    )),
  ];
  const labelOf = roleName => roles.find(role => role.roleName === roleName).displayName;
  const state = (index, name, owners, completionPolicy) => ({
    index, name, actor: labelOf(owners[0]), ownerRoleName: owners[0], ownerRoleNames: owners, ...(completionPolicy ? { completionPolicy } : {}),
  });
  const states = [
    state(0, 'Beadás', ['beado']),
    ...entry.steps.map(([name, owners, policy], index) => state(index + 1, name, owners, policy)),
    { ...state(entry.steps.length + 1, 'Lezárt', ['beado']), isTerminal: true },
  ];
  const permissionOf = (role, stateIndex, f) =>
    f.step === stateIndex && f.writers.includes(role) ? 'write' : f.hiddenFrom.includes(role) ? 'hidden' : 'read';
  const submitted = fields.filter(f => f.step === 0);
  return {
    slug: `minta-${entry.slug}`, title: entry.title, description: entry.description,
    bindings: Object.fromEntries(Object.entries(entry.roles).map(([roleName, [, binding]]) => [roleName, binding])),
    draft: {
      roles, states,
      schema_json: { type: 'object', title: entry.title, description: entry.description, properties: propertiesOf(fields), required: requiredOf(fields) },
      ui_schema_json: uiOf(fields),
      field_rules: states.flatMap(s => roles.flatMap(({ roleName }) => fields.map(f => (
        { roleName, stateIndex: s.index, fieldKey: f.key, permission: permissionOf(roleName, s.index, f) }
      )))),
      role_transition_settings: roles.map(({ roleName }) => ({ roleName, allowStatusJump: entry.roles[roleName]?.[2]?.allowStatusJump === true })),
    },
    sampleFormData: samplesOf(submitted),
    // What the later steps fill in.
    sampleDecisionData: samplesOf(fields.filter(f => f.step > 0)),
  };
});
