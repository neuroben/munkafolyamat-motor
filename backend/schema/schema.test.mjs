import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasDeletions } from './migrate.mjs';

const schema = JSON.parse(readFileSync(new URL('./schema.json', import.meta.url)));
const fields = new Map(schema.fields.map(field => [`${field.collection}.${field.field}`, field]));
const collections = new Set(schema.collections.map(collection => collection.collection));
const modules = fileURLToPath(new URL('../src/modules/', import.meta.url));
function sources(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? sources(resolve(directory, entry.name)) :
      entry.name.endsWith('.ts') ? [resolve(directory, entry.name)] : []);
}

test('every collection requested by a backend service exists in the schema', () => {
  for (const path of sources(modules).filter(path => !path.endsWith('routePolicy.ts'))) {
    const source = readFileSync(path, 'utf8');
    for (const match of source.matchAll(/['"`]\/items\/([a-z_]+)/g)) {
      assert.ok(collections.has(match[1]), `${path}: ${match[1]} is missing`);
    }
    for (const match of source.matchAll(/const (?:COLLECTION|SETTINGS_COLLECTION) = '([a-z_]+)'/g)) {
      assert.ok(collections.has(match[1]), `${path}: ${match[1]} is missing`);
    }
  }
});

test('gateway data contracts and custom user fields exist', () => {
  const contracts = {
    instance: 'id,template_id,template_raw_schema_version_id,current_step_index,actors,participant_refs,state_history,created_by,is_closed,closed_at,date_created,date_updated,user_created,user_updated',
    template: 'id,title,description,raw_schema_version,user_created,date_created',
    template_raw_schema_version: 'id,template_raw_schema,permission_schema,version_number,template_version,user_created,date_created',
    instance_view: 'id,instance_id,user_id,last_seen_at',
    instance_comment: 'id,instance_id,author_user_id,body,date_created',
    user_profile_setting: 'id,user_id,theme_name,theme_mode,locale,date_created,date_updated',
    assignment_preset: 'id,owner_user_id,template_id,name,is_public,assignments,date_created,date_updated',
    app_setting: 'id,key,value',
    saml_login_audit: 'id,occurred_at,outcome,resolution,eppn,email,display_name,department,user_id,idp_entity_id,error_code,error_detail,remember,ip_address,user_agent',
    directus_users: 'app_role,department,workflow_groups,workflow_departments,workflow_projects',
  };
  for (const [collection, names] of Object.entries(contracts)) {
    for (const field of names.split(',')) assert.ok(fields.has(`${collection}.${field}`), `${collection}.${field}`);
  }
  assert.equal(fields.get('instance.is_closed').type, 'boolean');
  assert.equal(fields.get('instance.is_closed').schema.default_value, false);
  assert.equal(fields.get('instance.id').type, 'string');
  assert.equal(fields.get('instance.id').schema.max_length, 64);
  assert.equal(fields.get('user_profile_setting.user_id').schema.is_unique, true);
  assert.equal(fields.get('directus_users.app_role').schema.default_value, 'user');
  assert.equal(fields.get('directus_users.app_role').schema.is_nullable, false);
});

test('relations reference real fields and matching database types', () => {
  assert.equal(fields.size, schema.fields.length, 'duplicate fields');
  assert.equal(collections.size, schema.collections.length, 'duplicate collections');
  for (const relation of schema.relations) {
    const field = fields.get(`${relation.collection}.${relation.field}`);
    assert.ok(field, `missing relation field ${relation.collection}.${relation.field}`);
    if (relation.related_collection.startsWith('directus_')) continue;
    const target = fields.get(`${relation.related_collection}.id`);
    assert.ok(target, `missing target ${relation.related_collection}`);
    assert.equal(field.type, target.type);
    assert.equal(field.schema.max_length, target.schema.max_length);
  }
});

test('column/table deletion is blocked, metadata property removal is allowed', () => {
  assert.equal(hasDeletions({ fields: [{ diff: [{ kind: 'D', lhs: {} }] }] }), true);
  assert.equal(hasDeletions({ collections: [{ diff: [{ kind: 'D', path: [], lhs: {} }] }] }), true);
  assert.equal(hasDeletions({ fields: [{ diff: [{ kind: 'D', path: ['meta', 'note'] }] }] }), false);
  assert.equal(hasDeletions({ fields: [{ diff: [{ kind: 'N', rhs: {} }] }] }), false);
});
