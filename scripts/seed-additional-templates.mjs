import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { additionalTemplates } from './university-demo/additional-templates.mjs';
import { backendValidator, compileTemplate, directusClient, first, loadDemo, projectRoot, stableId, tagTypes, validateDemo } from './university-demo/lib.mjs';

export async function validateAdditionalTemplates() {
  assert.equal(new Set(additionalTemplates.map(t => t.title)).size, additionalTemplates.length);
  // Unique slugs, and default assignees that exist among the demo users and groups.
  validateDemo({ ...loadDemo(), templates: additionalTemplates });
  const validate = await backendValidator();
  const require = createRequire(resolve(projectRoot, 'frontend/package.json'));
  const Ajv = require('ajv');
  const addFormats = require('ajv-formats');
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);
  for (const definition of additionalTemplates) {
    const assignments = Object.fromEntries(Object.entries(definition.bindings).map(([role, binding]) => {
      const kind = binding.type === 'user' ? {} : { sourceKind: binding.type };
      return [role, { type: binding.type, ...kind, sourceId: stableId(binding.ref), sourceLabel: binding.ref, actorIds: [stableId(binding.ref)] }];
    }));
    const compiled = compileTemplate(definition, assignments);
    validate(compiled.draft, compiled.permissions);
    const check = ajv.compile(compiled.draft.schema_json);
    const sample = { ...definition.sampleFormData, ...definition.sampleDecisionData };
    assert.ok(check(sample), `${definition.title}: ${ajv.errorsText(check.errors)}`);
  }
  return validate;
}

export async function seedAdditionalTemplates(client) {
  const validate = await validateAdditionalTemplates();
  const query = { fields: 'id,title,description,raw_schema_version', limit: -1 };
  const before = await client.request('/items/template', { query });
  const users = await client.request('/users', { query: { fields: 'id,email,first_name,last_name,status', limit: -1 } });
  const sourceUsers = new Map(loadDemo().users.map(user => [user.login, user]));
  const admin = await client.request('/users/me', { query: { fields: 'id' } });
  const resolveTag = async ({ type, ref }) => {
    const { collection, members, key } = tagTypes[type];
    const tag = await first(client, `/items/${collection}`, { 'filter[slug][_eq]': ref });
    assert.ok(tag, `Missing demo ${type}: ${ref}`);
    const rows = await client.request(`/items/${members}`, { query: {
      [`filter[${key}][_eq]`]: tag.id, 'filter[directus_user_id][status][_eq]': 'active', fields: 'directus_user_id', limit: -1,
    } });
    assert.ok(rows.length > 0, `No active member in ${type}: ${ref}`);
    return { type, sourceKind: type, sourceId: String(tag.id), sourceLabel: tag.name, actorIds: [...new Set(rows.map(row => row.directus_user_id))] };
  };
  // Resolve and validate every definition before the first write.
  const plans = [];
  for (const definition of additionalTemplates) {
    const assignments = Object.fromEntries(await Promise.all(Object.entries(definition.bindings).map(async ([role, binding]) => {
      if (binding.type !== 'user') return [role, await resolveTag(binding)];
      const source = sourceUsers.get(binding.ref);
      const user = users.find(item => item.email === source.email && item.status === 'active');
      assert.ok(user, `Missing active demo user: ${source.email}`);
      return [role, { type: 'user', sourceId: user.id, sourceLabel: `${user.last_name} ${user.first_name}`, actorIds: [user.id] }];
    })));
    const compiled = compileTemplate(definition, assignments);
    validate(compiled.draft, compiled.permissions);
    const existing = before.find(item => item.id === compiled.templateId);
    assert.ok(existing || !before.some(item => item.title === definition.title), `A different template already uses this title: ${definition.title}`);
    plans.push({ definition, compiled, existing });
  }
  const result = [];
  for (const { definition, compiled, existing } of plans) {
    if (!existing) {
      const versions = await client.request('/items/template_raw_schema_version', { query: { 'filter[id][_eq]': compiled.versionId, fields: 'id', limit: 1 } });
      if (!versions.length) await client.request('/items/template_raw_schema_version', { method: 'POST', body: {
        id: compiled.versionId, user_created: admin.id, version_number: 1, template_version: compiled.templateId,
        template_raw_schema: compiled.draft, permission_schema: compiled.permissions,
      } });
      await client.request('/items/template', { method: 'POST', body: {
        id: compiled.templateId, user_created: admin.id, title: definition.title, description: definition.description,
        raw_schema_version: compiled.versionId,
      } });
    }
    const saved = await client.request(`/items/template/${compiled.templateId}`, { query: { fields: 'id,title,raw_schema_version.template_raw_schema,raw_schema_version.permission_schema' } });
    validate(saved.raw_schema_version.template_raw_schema, saved.raw_schema_version.permission_schema);
    result.push({ id: saved.id, title: saved.title, created: !existing });
  }
  const after = await client.request('/items/template', { query });
  for (const original of before) assert.deepEqual(after.find(item => item.id === original.id), original, `Existing template was changed: ${original.title}`);
  assert.equal(after.length, before.length + result.filter(item => item.created).length);
  return { before: before.length, after: after.length, created: result.filter(item => item.created).length, templates: result };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.includes('--check')) {
      await validateAdditionalTemplates();
      console.log(`Validated ${additionalTemplates.length} templates and their sample form data. No database writes.`);
    } else {
      console.log(JSON.stringify(await seedAdditionalTemplates(await directusClient()), null, 2));
    }
  } catch (error) {
    console.error(`[additional-templates] ${error.message}`);
    process.exitCode = 1;
  }
}
