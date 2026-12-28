import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

export const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
const readJson = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
export function loadDemo() {
  return { users: readJson('./users.json'), tags: readJson('./tags.json'), templates: readdirSync(new URL('./templates/', import.meta.url)).filter(name => name.endsWith('.json')).sort().map(name => readJson(`./templates/${name}`)) };
}

export function stableId(name) {
  const bytes = createHash('sha256').update(`formworkflow:university-demo:${name}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString('hex');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

export const tagTypes = {
  group: { collection: 'user_group', members: 'user_group_member', key: 'workflow_user_group_id' },
  department: { collection: 'department', members: 'department_member', key: 'workflow_department_id' },
  project: { collection: 'project', members: 'project_member', key: 'workflow_project_id' },
};

export function validateDemo(demo) {
  const logins = new Set();
  const emails = new Set();
  for (const user of demo.users) {
    for (const key of ['login','password','email','first_name','last_name','title','department','departmentSlug','orgId']) {
      if (typeof user[key] !== 'string' || !user[key].trim()) throw new Error(`Missing ${key} for ${user.login}`);
    }
    if (logins.has(user.login) || emails.has(user.email)) throw new Error(`Duplicate demo identity: ${user.login}`);
    logins.add(user.login); emails.add(user.email);
  }
  const tags = new Map();
  for (const tag of demo.tags) {
    const key = `${tag.type}:${tag.slug}`;
    if (!tagTypes[tag.type] || tags.has(key)) throw new Error(`Invalid or duplicate tag: ${key}`);
    if (!tag.members.length || new Set(tag.members).size !== tag.members.length) throw new Error(`Empty or duplicate membership: ${key}`);
    for (const login of tag.members) if (!logins.has(login)) throw new Error(`Unknown member ${login} in ${key}`);
    tags.set(key, tag);
  }
  const slugs = new Set();
  for (const template of demo.templates) {
    if (slugs.has(template.slug)) throw new Error(`Duplicate template: ${template.slug}`);
    slugs.add(template.slug);
    const roles = template.draft.roles;
    for (const role of roles.filter(role => role.roleName !== 'beado')) {
      const binding = template.bindings[role.roleName];
      if (!binding || (binding.type === 'user' ? !logins.has(binding.ref) : !tags.has(`${binding.type}:${binding.ref}`))) {
        throw new Error(`Unknown default assignment: ${template.slug}.${role.roleName}`);
      }
    }
    for (const role of Object.keys(template.bindings)) {
      if (!roles.some(entry => entry.roleName === role)) throw new Error(`Unknown role binding: ${role}`);
    }
  }
}

export async function backendValidator() {
  const require = createRequire(resolve(projectRoot, 'backend/package.json'));
  const { tsImport } = await import(pathToFileURL(require.resolve('tsx/esm/api')).href);
  const { WorkflowInstanceService } = await tsImport(pathToFileURL(resolve(projectRoot, 'backend/src/modules/workflow/workflowInstanceService.ts')).href, import.meta.url);
  const { findWorkflowProblems } = await tsImport(pathToFileURL(resolve(projectRoot, 'backend/src/modules/workflow/workflowAccess.ts')).href, import.meta.url);
  const service = new WorkflowInstanceService({});
  // Reuse the exact checks of the gateway: publishing a version, then starting a case.
  return (draft, permissions) => {
    const normalized = service.validateTemplateDraftPayload(draft, permissions, { requireFieldRules: true });
    const problems = findWorkflowProblems({ ...normalized, field_rules: permissions.field_rules });
    if (problems.length > 0) throw new Error(`No case could be started: ${JSON.stringify(problems)}`);
    return normalized;
  };
}

export function compileTemplate(definition, assignments) {
  const templateId = stableId(`template:${definition.slug}`);
  const versionId = stableId(`version:${definition.slug}:1`);
  const draft = { ...structuredClone(definition.draft), defaultAssignments: assignments };
  // The application stores business states and generates the closed state at runtime.
  const terminalIndexes = new Set(draft.states.filter(state => state.isTerminal).map(state => state.index));
  draft.states = draft.states.filter(state => !state.isTerminal);
  draft.field_rules = draft.field_rules.filter(rule => !terminalIndexes.has(rule.stateIndex));
  return { templateId, versionId, draft, permissions: { template_id: templateId, field_rules: draft.field_rules, role_transition_settings: draft.role_transition_settings } };
}

export async function directusClient() {
  try { process.loadEnvFile(resolve(projectRoot, '.env')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const base = (process.env.DIRECTUS_DIRECT_URL ?? `http://localhost:${process.env.DIRECTUS_PORT ?? 8055}`).replace(/\/+$/, '');
  let token;
  async function request(path, { method = 'GET', body, query } = {}) {
    const url = new URL(`${base}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, String(value));
    const response = await fetch(url, { method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
    return response.status === 204 ? undefined : (await response.json()).data;
  }
  const login = await request('/auth/login', { method: 'POST', body: {
    email: process.env.DIRECTUS_ADMIN_EMAIL ?? process.env.ADMIN_EMAIL,
    password: process.env.DIRECTUS_ADMIN_PASSWORD ?? process.env.ADMIN_PASSWORD,
  } });
  token = login.access_token;
  return { request, base };
}

export async function first(client, path, filter) {
  return (await client.request(path, { query: { ...filter, limit: 1 } }))[0];
}

export async function seedDemo(client, demo = loadDemo()) {
  validateDemo(demo);
  const validate = await backendValidator();
  for (const definition of demo.templates) {
    const placeholders = Object.fromEntries(Object.entries(definition.bindings).map(([role, binding]) => [role, {
      type: binding.type, sourceId: stableId(binding.ref), sourceLabel: binding.ref,
      actorIds: [stableId('placeholder')], ...(binding.type === 'user' ? {} : { sourceKind: binding.type }),
    }]));
    const compiled = compileTemplate(definition, placeholders);
    validate(compiled.draft, compiled.permissions);
  }
  const users = new Map();
  for (const user of demo.users) {
    const existing = await first(client, '/users', { 'filter[email][_eq]': user.email });
    const payload = { email: user.email, first_name: user.first_name, last_name: user.last_name, title: user.title, department: user.department, status: 'active', external_identifier: user.email };
    const record = existing
      ? await client.request(`/users/${existing.id}`, { method: 'PATCH', body: payload })
      : await client.request('/users', { method: 'POST', body: { id: stableId(`user:${user.email}`), ...payload } });
    users.set(user.login, record);
  }
  const tags = new Map();
  for (const tag of demo.tags) {
    const type = tagTypes[tag.type];
    const path = `/items/${type.collection}`;
    const existing = await first(client, path, { 'filter[slug][_eq]': tag.slug });
    const payload = { name: tag.name, slug: tag.slug, description: `Egyetemi HR-demó: ${tag.name}`, is_active: true };
    const record = await client.request(existing ? `${path}/${existing.id}` : path, { method: existing ? 'PATCH' : 'POST', body: payload });
    for (const login of tag.members) {
      const userId = users.get(login)?.id;
      if (!userId) throw new Error(`Unknown member ${login} in ${tag.slug}`);
      const membershipPath = `/items/${type.members}`;
      const member = await first(client, membershipPath, { 'filter[directus_user_id][_eq]': userId, [`filter[${type.key}][_eq]`]: record.id });
      if (!member) await client.request(membershipPath, { method: 'POST', body: { directus_user_id: userId, [type.key]: record.id } });
    }
    const memberships = await client.request(`/items/${type.members}`, { query: {
      [`filter[${type.key}][_eq]`]: record.id, 'filter[directus_user_id][status][_eq]': 'active', fields: 'directus_user_id', limit: -1,
    } });
    tags.set(`${tag.type}:${tag.slug}`, { id: String(record.id), name: record.name, actorIds: [...new Set(memberships.map(row => row.directus_user_id))] });
  }
  const admin = await client.request('/users/me', { query: { fields: 'id' } });
  const templates = [];
  for (const definition of demo.templates) {
    const assignments = Object.fromEntries(Object.entries(definition.bindings).map(([role, binding]) => {
      if (binding.type === 'user') {
        const user = users.get(binding.ref);
        return [role, { type: 'user', sourceId: user.id, sourceLabel: `${user.last_name} ${user.first_name}`, actorIds: [user.id] }];
      }
      const tag = tags.get(`${binding.type}:${binding.ref}`);
      return [role, { type: binding.type, sourceKind: binding.type, sourceId: tag.id, sourceLabel: tag.name, actorIds: tag.actorIds }];
    }));
    const compiled = compileTemplate(definition, assignments);
    validate(compiled.draft, compiled.permissions);
    const version = await first(client, '/items/template_raw_schema_version', { 'filter[id][_eq]': compiled.versionId });
    const versionPayload = { template_raw_schema: compiled.draft, permission_schema: compiled.permissions, version_number: 1, template_version: compiled.templateId };
    await client.request(version ? `/items/template_raw_schema_version/${compiled.versionId}` : '/items/template_raw_schema_version', {
      method: version ? 'PATCH' : 'POST', body: version ? versionPayload : { id: compiled.versionId, user_created: admin.id, ...versionPayload },
    });
    const template = await first(client, '/items/template', { 'filter[id][_eq]': compiled.templateId });
    const payload = { title: definition.title, description: definition.description, raw_schema_version: compiled.versionId };
    await client.request(template ? `/items/template/${compiled.templateId}` : '/items/template', {
      method: template ? 'PATCH' : 'POST', body: template ? payload : { id: compiled.templateId, user_created: admin.id, ...payload },
    });
    templates.push({ id: compiled.templateId, title: definition.title, states: compiled.draft.states.length + 1 });
  }
  return { users: users.size, groups: demo.tags.filter(t => t.type === 'group').length, departments: demo.tags.filter(t => t.type === 'department').length, projects: demo.tags.filter(t => t.type === 'project').length, templates };
}
