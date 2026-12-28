import test from 'node:test';
import assert from 'node:assert/strict';
import { backendValidator, compileTemplate, loadDemo, stableId, validateDemo } from './lib.mjs';

test('shared identities preserve the original six SSO accounts and have valid references', () => {
  const demo = loadDemo();
  validateDemo(demo);
  assert.equal(demo.users.length, 18);
  assert.equal(demo.tags.filter(tag => tag.type === 'group').length, 9);
  assert.equal(demo.tags.filter(tag => tag.type === 'department').length, 6);
  assert.equal(demo.tags.filter(tag => tag.type === 'project').length, 2);
  const original = { anna:'kovacs.anna@demo.hu', bela:'nagy.bela@demo.hu', csilla:'szabo.csilla@demo.hu', daniel:'kiss.daniel@demo.hu', eszter:'toth.eszter@demo.hu', ferenc:'nagy.ferenc@demo.hu' };
  for (const [login, email] of Object.entries(original)) {
    const user = demo.users.find(user => user.login === login);
    assert.equal(user.email, email);
    assert.equal(user.password, `${login}1234`);
  }
});

test('invalid demo references fail before writes', () => {
  const duplicate = loadDemo(); duplicate.users.push(duplicate.users[0]);
  assert.throws(() => validateDemo(duplicate), /Duplicate demo identity/);
  const invalid = loadDemo(); invalid.templates[0].bindings.hr.ref = 'missing-user';
  assert.throws(() => validateDemo(invalid), /Unknown default assignment/);
});

test('all three templates pass the gateway publisher validator and keep closed state implicit', async () => {
  const validate = await backendValidator();
  const sizes = [];
  for (const definition of loadDemo().templates) {
    const assignments = Object.fromEntries(Object.entries(definition.bindings).map(([role, binding]) => [role, {
      type: binding.type, sourceId: stableId(binding.ref), sourceLabel: binding.ref, actorIds: [stableId('test-actor')],
      ...(binding.type === 'user' ? {} : { sourceKind: binding.type }),
    }]));
    const compiled = compileTemplate(definition, assignments);
    const normalized = validate(compiled.draft, compiled.permissions);
    assert.equal(normalized.states.length, compiled.draft.states.length);
    assert.ok(!compiled.draft.states.some(state => state.isTerminal));
    assert.ok(compiled.draft.role_transition_settings.every(setting => !setting.allowStatusJump));
    sizes.push(compiled.draft.states.length + 1);
  }
  assert.deepEqual(sizes.sort((a,b) => a-b), [3,5,6]);
});

test('parallel approval requires both roles and each can only edit its own fields', () => {
  const draft = loadDemo().templates.find(template => template.slug === 'konferencia-tovabbkepzes').draft;
  const state = draft.states.find(state => state.ownerRoleNames.length > 1);
  assert.deepEqual(state.ownerRoleNames, ['szakmai','penzugy']);
  assert.equal(state.completionPolicy.mode, 'all-of');
  const permission = (roleName, fieldKey) => draft.field_rules.find(rule => rule.stateIndex === state.index && rule.roleName === roleName && rule.fieldKey === fieldKey).permission;
  assert.equal(permission('szakmai','szakmai_velemeny'), 'write');
  assert.equal(permission('penzugy','szakmai_velemeny'), 'read');
  assert.equal(permission('penzugy','penzugyi_keret'), 'write');
  assert.equal(permission('szakmai','penzugyi_keret'), 'read');
  assert.equal(permission('beado','rendezveny'), 'read');
});
