// Hungarian procurement-request demo seed: users, tags and a permissioned template.
// Idempotent upsert with fixed UUIDs; safe to re-run.
// Usage: node scripts/seed-hungarian-procurement-demo.mjs
//
// Optional env vars:
//   DIRECTUS_SEED_BASE_URL   default: http://localhost:8055
//   DIRECTUS_DIRECT_URL      default: http://localhost:8055
//   DIRECTUS_ADMIN_EMAIL     fallback: ADMIN_EMAIL from .env
//   DIRECTUS_ADMIN_PASSWORD  fallback: ADMIN_PASSWORD from .env
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const TEMPLATE_DRAFT_PATH = resolve(scriptDir, 'examples/beszerzes-template-draft.json');
const RULES_PATH = resolve(scriptDir, 'examples/beszerzes-permission-rules.json');

const TEMPLATE_ID = 'c4d5e6f7-a8b9-4c0d-9e2f-3a4b5c6d7e01';
const RAW_SCHEMA_VERSION_ID = 'c4d5e6f7-a8b9-4c0d-9e2f-3a4b5c6d7e02';

const DEMO_USERS = [
  {
    email: 'kovacs.anna@demo.hu',
    first_name: 'Anna',
    last_name: 'Kovács',
    title: 'HR munkatárs',
    department: 'Humán erőforrás',
    status: 'active',
  },
  {
    email: 'nagy.bela@demo.hu',
    first_name: 'Béla',
    last_name: 'Nagy',
    title: 'Csoportvezető',
    department: 'Fejlesztés',
    status: 'active',
  },
  {
    email: 'szabo.csilla@demo.hu',
    first_name: 'Csilla',
    last_name: 'Szabó',
    title: 'HR vezető',
    department: 'Humán erőforrás',
    status: 'active',
  },
  {
    email: 'kiss.daniel@demo.hu',
    first_name: 'Dániel',
    last_name: 'Kiss',
    title: 'Szoftverfejlesztő',
    department: 'Fejlesztés',
    status: 'active',
  },
  {
    email: 'toth.eszter@demo.hu',
    first_name: 'Eszter',
    last_name: 'Tóth',
    title: 'Szoftverfejlesztő',
    department: 'Fejlesztés',
    status: 'active',
  },
];

const DEMO_TAGS = [
  {
    collection: 'user_group',
    membershipCollection: 'user_group_member',
    membershipRelationField: 'workflow_user_group_id',
    entity: { name: 'Dolgozók', slug: 'dolgozok', description: 'Beosztott munkatársak', is_active: true },
    members: ['kovacs.anna@demo.hu', 'kiss.daniel@demo.hu', 'toth.eszter@demo.hu'],
  },
  {
    collection: 'user_group',
    membershipCollection: 'user_group_member',
    membershipRelationField: 'workflow_user_group_id',
    entity: { name: 'Vezetők', slug: 'vezetok', description: 'Jóváhagyásra jogosult vezetők', is_active: true },
    members: ['nagy.bela@demo.hu', 'szabo.csilla@demo.hu'],
  },
  {
    collection: 'user_group',
    membershipCollection: 'user_group_member',
    membershipRelationField: 'workflow_user_group_id',
    entity: { name: 'HR', slug: 'hr', description: 'HR feldolgozók', is_active: true },
    members: ['szabo.csilla@demo.hu'],
  },
  {
    collection: 'department',
    membershipCollection: 'department_member',
    membershipRelationField: 'workflow_department_id',
    entity: { name: 'Fejlesztés', slug: 'fejlesztes', description: 'Fejlesztési szervezet', is_active: true },
    members: ['nagy.bela@demo.hu', 'kiss.daniel@demo.hu', 'toth.eszter@demo.hu'],
  },
  {
    collection: 'department',
    membershipCollection: 'department_member',
    membershipRelationField: 'workflow_department_id',
    entity: { name: 'Humán erőforrás', slug: 'human-eroforras', description: 'HR szervezet', is_active: true },
    members: ['kovacs.anna@demo.hu', 'szabo.csilla@demo.hu'],
  },
  {
    collection: 'project',
    membershipCollection: 'project_member',
    membershipRelationField: 'workflow_project_id',
    entity: { name: 'Belső működés', slug: 'belso-mukodes', description: 'Belső működési projekt', is_active: true },
    members: DEMO_USERS.map((user) => user.email),
  },
];

const PERMISSIONS = new Set(['hidden', 'read', 'write']);

const usage = () => {
  process.stdout.write([
    'Usage: node scripts/seed-hungarian-procurement-demo.mjs',
    '',
    'Optional env vars:',
    '  DIRECTUS_SEED_BASE_URL   default: http://localhost:8055',
    '  DIRECTUS_DIRECT_URL      default: http://localhost:8055',
    '  DIRECTUS_ADMIN_EMAIL     fallback: ADMIN_EMAIL from .env',
    '  DIRECTUS_ADMIN_PASSWORD  fallback: ADMIN_PASSWORD from .env',
    '',
  ].join('\n'));
};

const parseEnvFile = (filePath) => {
  if (!existsSync(filePath)) {
    return {};
  }

  return readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .reduce((acc, line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) {
        return acc;
      }

      const separatorIndex = trimmed.indexOf('=');
      if (separatorIndex <= 0) {
        return acc;
      }

      const key = trimmed.slice(0, separatorIndex).trim();
      const value = trimmed.slice(separatorIndex + 1).trim();
      acc[key] = value;
      return acc;
    }, {});
};

const readJson = (filePath) => JSON.parse(readFileSync(filePath, 'utf8'));

const normalizeBaseUrl = (value) => value.replace(/\/+$/, '');

const asArray = (value) => {
  if (value === '*' || typeof value === 'undefined') {
    return ['*'];
  }

  return Array.isArray(value) ? value : [value];
};

const ensurePermission = (value, context) => {
  if (!PERMISSIONS.has(value)) {
    throw new Error(`${context}: permission must be one of hidden/read/write.`);
  }

  return value;
};

const getTemplateFields = (templateDraft) => {
  const properties = templateDraft?.schema_json?.properties;

  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) {
    throw new Error('template draft schema_json.properties must be an object.');
  }

  return Object.keys(properties);
};

const getTemplateRoles = (templateDraft) => {
  if (!Array.isArray(templateDraft?.roles) || templateDraft.roles.length === 0) {
    throw new Error('template draft roles must be a non-empty array.');
  }

  return templateDraft.roles.map((role, index) => {
    const roleName = typeof role?.roleName === 'string' ? role.roleName.trim() : '';
    if (!roleName) {
      throw new Error(`template draft roles[${index}].roleName is required.`);
    }

    return roleName;
  });
};

const getTemplateStates = (templateDraft) => {
  if (!Array.isArray(templateDraft?.states) || templateDraft.states.length === 0) {
    throw new Error('template draft states must be a non-empty array.');
  }

  return templateDraft.states.map((state, index) => {
    const stateIndex = Number(state?.index);
    if (!Number.isInteger(stateIndex)) {
      throw new Error(`template draft states[${index}].index must be an integer.`);
    }

    return stateIndex;
  });
};

const expandValues = (requestedValues, allowedValues, label, ruleIndex) => {
  if (requestedValues.length === 1 && requestedValues[0] === '*') {
    return allowedValues;
  }

  return requestedValues.map((value) => {
    if (!allowedValues.includes(value)) {
      throw new Error(`rules.overrides[${ruleIndex}]: unknown ${label} "${value}".`);
    }

    return value;
  });
};

const buildBaseRuleMap = (roleNames, stateIndexes, fieldKeys, defaultPermission) => {
  const ruleMap = new Map();

  for (const roleName of roleNames) {
    for (const stateIndex of stateIndexes) {
      for (const fieldKey of fieldKeys) {
        ruleMap.set(`${roleName}::${stateIndex}::${fieldKey}`, defaultPermission);
      }
    }
  }

  return ruleMap;
};

const buildFieldRules = (roleNames, stateIndexes, fieldKeys, ruleMap) => {
  const fieldRules = [];

  for (const roleName of roleNames) {
    for (const stateIndex of stateIndexes) {
      for (const fieldKey of fieldKeys) {
        fieldRules.push({
          roleName,
          stateIndex,
          fieldKey,
          permission: ruleMap.get(`${roleName}::${stateIndex}::${fieldKey}`) ?? 'hidden',
        });
      }
    }
  }

  return fieldRules;
};

const buildRoleTransitionSettings = (roleNames, rawSettings) => {
  if (!Array.isArray(rawSettings)) {
    return [];
  }

  return rawSettings.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`role_transition_settings[${index}] must be an object.`);
    }

    const roleName = typeof item.roleName === 'string' ? item.roleName.trim() : '';
    if (!roleNames.includes(roleName)) {
      throw new Error(`role_transition_settings[${index}]: unknown roleName "${roleName}".`);
    }

    return {
      roleName,
      allowStatusJump: item.allowStatusJump === true,
    };
  });
};

const buildPermissionSchema = (templateDraft, rulesConfig) => {
  const roleNames = getTemplateRoles(templateDraft);
  const stateIndexes = getTemplateStates(templateDraft);
  const fieldKeys = getTemplateFields(templateDraft);
  const defaultPermission = ensurePermission(
    rulesConfig.defaultPermission ?? 'write',
    'rules.defaultPermission',
  );
  const overrides = Array.isArray(rulesConfig.overrides) ? rulesConfig.overrides : [];
  const ruleMap = buildBaseRuleMap(roleNames, stateIndexes, fieldKeys, defaultPermission);

  overrides.forEach((override, ruleIndex) => {
    if (!override || typeof override !== 'object' || Array.isArray(override)) {
      throw new Error(`rules.overrides[${ruleIndex}] must be an object.`);
    }

    const permission = ensurePermission(override.permission, `rules.overrides[${ruleIndex}]`);
    const resolvedRoleNames = expandValues(asArray(override.roleName), roleNames, 'roleName', ruleIndex);
    const resolvedStateIndexes = expandValues(asArray(override.stateIndex), stateIndexes, 'stateIndex', ruleIndex)
      .map((value) => Number(value));
    const resolvedFieldKeys = expandValues(asArray(override.fieldKey), fieldKeys, 'fieldKey', ruleIndex);

    for (const roleName of resolvedRoleNames) {
      for (const stateIndex of resolvedStateIndexes) {
        for (const fieldKey of resolvedFieldKeys) {
          ruleMap.set(`${roleName}::${stateIndex}::${fieldKey}`, permission);
        }
      }
    }
  });

  return {
    template_id: typeof rulesConfig.template_id === 'string' ? rulesConfig.template_id : TEMPLATE_ID,
    field_rules: buildFieldRules(roleNames, stateIndexes, fieldKeys, ruleMap),
    role_transition_settings: buildRoleTransitionSettings(roleNames, rulesConfig.role_transition_settings),
  };
};

const readErrorBody = async (response) => {
  try {
    const text = await response.text();
    return text || response.statusText;
  } catch {
    return response.statusText;
  }
};

const createDirectusClient = ({ baseUrl, token }) => {
  const request = async (path, options = {}) => {
    const url = new URL(path, `${baseUrl}/`);
    const headers = new Headers(options.headers ?? {});
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body ?? null,
    });

    if (!response.ok) {
      const errorBody = await readErrorBody(response);
      const error = new Error(`${options.label ?? 'Directus request failed'} (${response.status}): ${errorBody}`);
      error.status = response.status;
      throw error;
    }

    if (options.expectEmpty) {
      return null;
    }

    return response.json();
  };
  return { request };
};

const loginDirect = async (directUrl, email, password) => {
  const response = await fetch(new URL('auth/login', `${directUrl}/`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  if (!response.ok) {
    return null;
  }

  const payload = await response.json();
  return payload?.data?.access_token ?? null;
};

const getFirstItem = async (client, collectionOrEndpoint, filterParams = {}, isUsersEndpoint = false) => {
  const query = new URLSearchParams({
    limit: '1',
    ...filterParams,
  });
  const endpoint = isUsersEndpoint ? collectionOrEndpoint : `items/${collectionOrEndpoint}`;
  const payload = await client.request(`${endpoint}?${query.toString()}`, {
    label: `Failed to load ${collectionOrEndpoint}`,
  });
  return Array.isArray(payload?.data) ? payload.data[0] ?? null : null;
};

const ensureUser = async (client, user) => {
  const existing = await getFirstItem(client, 'users', {
    'filter[email][_eq]': user.email,
    fields: 'id,email,first_name,last_name,title,department,status',
  }, true);

  const payload = {
    first_name: user.first_name,
    last_name: user.last_name,
    email: user.email,
    title: user.title,
    department: user.department,
    status: user.status,
  };

  if (existing?.id) {
    await client.request(`users/${encodeURIComponent(existing.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      label: `Failed to update user ${user.email}`,
    });
    return existing.id;
  }

  const created = await client.request('users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    label: `Failed to create user ${user.email}`,
  });

  return created?.data?.id;
};

const ensureTagEntity = async (client, config) => {
  const existing = await getFirstItem(client, config.collection, {
    'filter[slug][_eq]': config.entity.slug,
    fields: 'id,name,slug,description,is_active',
  });

  const payload = {
    name: config.entity.name,
    slug: config.entity.slug,
    description: config.entity.description,
    is_active: config.entity.is_active,
  };

  if (existing?.id) {
    await client.request(`items/${config.collection}/${encodeURIComponent(String(existing.id))}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      label: `Failed to update ${config.collection} ${config.entity.slug}`,
    });
    return String(existing.id);
  }

  const created = await client.request(`items/${config.collection}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    label: `Failed to create ${config.collection} ${config.entity.slug}`,
  });

  return String(created?.data?.id ?? '');
};

const ensureMembership = async (client, config, userId, tagId) => {
  const existing = await getFirstItem(client, config.membershipCollection, {
    'filter[directus_user_id][_eq]': userId,
    [`filter[${config.membershipRelationField}][_eq]`]: tagId,
    fields: `id,directus_user_id,${config.membershipRelationField}`,
  });

  if (existing?.id) {
    return;
  }

  await client.request(`items/${config.membershipCollection}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      directus_user_id: userId,
      [config.membershipRelationField]: tagId,
    }),
    label: `Failed to create ${config.membershipCollection} membership`,
  });
};

const upsertRawSchemaVersion = async (client, creatorId, rawSchemaPayload) => {
  const existing = await getFirstItem(client, 'template_raw_schema_version', {
    'filter[id][_eq]': RAW_SCHEMA_VERSION_ID,
    fields: 'id',
  });

  if (existing?.id) {
    await client.request('items/template_raw_schema_version', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        keys: [RAW_SCHEMA_VERSION_ID],
        data: rawSchemaPayload,
      }),
      label: 'Failed to update raw schema version',
    });
  } else {
    await client.request('items/template_raw_schema_version', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: RAW_SCHEMA_VERSION_ID,
        user_created: creatorId,
        ...rawSchemaPayload,
      }),
      label: 'Failed to create raw schema version',
    });
  }
};

const upsertTemplate = async (client, creatorId, templatePayload) => {
  const existing = await getFirstItem(client, 'template', {
    'filter[id][_eq]': TEMPLATE_ID,
    fields: 'id',
  });

  if (existing?.id) {
    await client.request('items/template', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        keys: [TEMPLATE_ID],
        data: templatePayload,
      }),
      label: 'Failed to update template',
    });
  } else {
    await client.request('items/template', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: TEMPLATE_ID,
        user_created: creatorId,
        ...templatePayload,
      }),
      label: 'Failed to create template',
    });
  }
};

const main = async () => {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    usage();
    return;
  }

  const envFromFile = parseEnvFile(resolve(process.cwd(), '.env'));
  const baseUrl = normalizeBaseUrl(
    process.env.DIRECTUS_SEED_BASE_URL
      || process.env.DIRECTUS_BASE_URL
      || 'http://localhost:8055'
  );
  const directUrl = normalizeBaseUrl(process.env.DIRECTUS_DIRECT_URL || 'http://localhost:8055');
  const adminEmail = process.env.DIRECTUS_ADMIN_EMAIL || envFromFile.ADMIN_EMAIL || '';
  const adminPassword = process.env.DIRECTUS_ADMIN_PASSWORD || envFromFile.ADMIN_PASSWORD || '';

  if (!adminEmail) {
    throw new Error('Missing admin email. Set DIRECTUS_ADMIN_EMAIL or fill ADMIN_EMAIL in .env.');
  }

  const templateDraft = readJson(TEMPLATE_DRAFT_PATH);
  const rulesConfig = readJson(RULES_PATH);
  const permissionSchema = buildPermissionSchema(templateDraft, rulesConfig);

  // Prefer a real login token; fall back to the proxy client, which relies
  // on the gateway injecting admin authorization.
  let client = createDirectusClient({ baseUrl });
  let adminUser = null;
  try {
    adminUser = await getFirstItem(client, 'users', {
      'filter[email][_eq]': adminEmail,
      fields: 'id,email',
    }, true);
  } catch (error) {
    if (error?.status !== 401 && error?.status !== 403) {
      throw error;
    }
  }

  if (!adminUser && adminPassword) {
    const token = await loginDirect(directUrl, adminEmail, adminPassword);
    if (!token) {
      throw new Error('Direct login failed; check DIRECTUS_ADMIN_EMAIL/DIRECTUS_ADMIN_PASSWORD.');
    }

    client = createDirectusClient({ baseUrl: directUrl, token });
    adminUser = await getFirstItem(client, 'users', {
      'filter[email][_eq]': adminEmail,
      fields: 'id,email',
    }, true);
  }

  const creatorId = adminUser?.id;
  if (!creatorId) {
    throw new Error(`Admin user id could not be resolved for ${adminEmail}.`);
  }

  const userIdsByEmail = {};
  for (const user of DEMO_USERS) {
    const userId = await ensureUser(client, user);
    if (!userId) {
      throw new Error(`Failed to resolve Directus user id for ${user.email}.`);
    }

    userIdsByEmail[user.email] = userId;
  }

  const createdTagIds = {};
  for (const config of DEMO_TAGS) {
    const tagId = await ensureTagEntity(client, config);
    createdTagIds[config.entity.slug] = tagId;

    for (const email of config.members) {
      await ensureMembership(client, config, userIdsByEmail[email], tagId);
    }
  }

  await upsertRawSchemaVersion(client, creatorId, {
    template_raw_schema: templateDraft,
    version_number: 1,
    permission_schema: permissionSchema,
  });

  await upsertTemplate(client, creatorId, {
    title: templateDraft.schema_json.title,
    description: templateDraft.schema_json.description,
    raw_schema_version: RAW_SCHEMA_VERSION_ID,
  });

  process.stdout.write(`${JSON.stringify({
    ok: true,
    templateId: TEMPLATE_ID,
    rawSchemaVersionId: RAW_SCHEMA_VERSION_ID,
    templateTitle: templateDraft.schema_json.title,
    demoUsers: DEMO_USERS.map((user) => user.email),
    demoTags: createdTagIds,
  }, null, 2)}\n`);
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
