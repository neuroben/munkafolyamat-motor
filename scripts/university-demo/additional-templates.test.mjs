import test from 'node:test';
import assert from 'node:assert/strict';
import { additionalTemplates } from './additional-templates.mjs';
import { validateAdditionalTemplates } from '../seed-additional-templates.mjs';

const businessStates = draft => draft.states.filter(state => !state.isTerminal);

test('every template and its sample values pass production schema validation', async () => {
  await validateAdditionalTemplates();
});

test('every responsible role can fill in something in its own step, and nobody else can', () => {
  for (const { draft, title } of additionalTemplates) {
    for (const state of businessStates(draft)) {
      const writable = draft.field_rules.filter(rule => rule.stateIndex === state.index && rule.permission === 'write');
      for (const owner of state.ownerRoleNames) {
        assert.ok(writable.some(rule => rule.roleName === owner), `${title}: ${owner} has nothing to fill in at ${state.name}`);
      }
      assert.ok(writable.every(rule => state.ownerRoleNames.includes(rule.roleName)), title);
    }
  }
});

test('a parallel step never waits for a field that only one of its roles can fill in', () => {
  for (const { draft, title } of additionalTemplates) {
    for (const state of businessStates(draft).filter(item => item.ownerRoleNames.length > 1)) {
      const keys = draft.field_rules.filter(rule => rule.stateIndex === state.index && rule.permission === 'write').map(rule => rule.fieldKey);
      assert.ok(keys.every(key => !draft.schema_json.required.includes(key)), title);
    }
  }
});

test('together they cover the field types, policies and assignment types', () => {
  const seen = new Set();
  const visit = (schema, ui = {}) => {
    seen.add([schema.type, schema.format, ui['ui:widget'], ui['ui:field'], schema.enum && 'enum'].filter(Boolean).join(':'));
    for (const [key, child] of Object.entries(schema.properties ?? {})) if (ui['ui:field'] === undefined) visit(child, ui[key]);
    if (schema.items && !ui['ui:field']) visit(schema.items, ui.items);
    for (const branch of schema.dependencies?.enabled?.oneOf ?? []) {
      seen.add('conditional');
      for (const [key, child] of Object.entries(branch.properties)) if (child.type) visit(child, ui[key]);
    }
  };
  for (const { draft, bindings } of additionalTemplates) {
    visit(draft.schema_json, draft.ui_schema_json);
    for (const state of draft.states) seen.add(state.completionPolicy?.mode);
    for (const binding of Object.values(bindings)) seen.add(binding.type);
    if (draft.field_rules.some(rule => rule.permission === 'hidden')) seen.add('hidden');
    if (draft.role_transition_settings.some(setting => setting.allowStatusJump)) seen.add('jump');
  }
  for (const expected of [
    'string', 'string:textarea', 'integer', 'number', 'boolean', 'string:enum', 'string:radio:enum', 'array:checkboxes', 'array',
    'array:workflow-files', 'string:date', 'string:date-time', 'string:time', 'string:email', 'string:uri', 'conditional',
    'all-of', 'any-of', 'at-least', 'user', 'group', 'department', 'hidden', 'jump',
  ]) assert.ok(seen.has(expected), `not covered: ${expected}`);
});
