// Live acceptance checks. Only instances created by this run are deleted.
import assert from 'node:assert/strict';
import { directusClient, first, loadDemo, seedDemo, stableId, tagTypes } from './lib.mjs';

const demo = loadDemo();
const client = await directusClient();
const appBase = (process.env.DEMO_APP_URL ?? 'http://localhost:8088').replace(/\/+$/, '');
const sessions = new Map();
const createdInstances = [];
const decode = value => value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#(?:039|39);/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

async function api(login, path, body) {
  const response = await fetch(`${appBase}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Cookie: sessions.get(login), 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(`${login}: ${path}: ${response.status} ${JSON.stringify(payload)}`);
  return payload;
}

async function sso(user) {
  const cookies = new Map();
  let url = `${appBase}/api/auth/saml/login`;
  let options = {};
  for (let step = 0; step < 20; step++) {
    const response = await fetch(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(30_000),
      headers: { ...options.headers, Cookie: [...cookies].map(([key,value]) => `${key}=${value}`).join('; ') } });
    for (const cookie of response.headers.getSetCookie()) {
      const [key, ...value] = cookie.split(';')[0].split('='); cookies.set(key, value.join('='));
    }
    const location = response.headers.get('location');
    if (location) {
      if (location.includes('error=')) throw new Error(`SSO ${user.login}: ${location}`);
      if (new URL(url).pathname === '/api/auth/saml/acs') {
        const header = [...cookies].map(([key,value]) => `${key}=${value}`).join('; ');
        sessions.set(user.login, header);
        const me = await api(user.login, '/api/auth/me');
        const record = await first(client, '/users', { 'filter[email][_eq]': user.email });
        assert.ok(JSON.stringify(me).includes(record.id), `${user.login}: wrong authenticated identity`);
        return;
      }
      url = new URL(location, url).href; options = {}; continue;
    }
    assert.equal(response.status, 200, `SSO ${user.login}`);
    const html = await response.text();
    const form = html.match(/<form\b[^>]*action=["']([^"']*)["'][^>]*>([\s\S]*?)<\/form>/i);
    assert.ok(form, `SSO ${user.login}: no login/response form`);
    const data = new URLSearchParams();
    for (const input of form[2].matchAll(/<input\b[^>]*>/gi)) {
      const name = input[0].match(/\bname=["']([^"']*)["']/i)?.[1];
      const value = input[0].match(/\bvalue=["']([^"']*)["']/i)?.[1] ?? '';
      if (name) data.set(name, decode(value));
    }
    if (!data.has('SAMLResponse')) { data.set('username', user.login); data.set('password', user.password); }
    url = new URL(decode(form[1]) || url, url).href;
    options = { method: 'POST', body: data, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } };
  }
  throw new Error(`SSO ${user.login}: redirect loop`);
}

async function counts() {
  const paths = ['/users', ...['user_group','department','project','user_group_member','department_member','project_member','template','template_raw_schema_version'].map(c => `/items/${c}`)];
  return Object.fromEntries(await Promise.all(paths.map(async path => [path, (await client.request(path, { query: { fields: 'id', limit: -1 } })).length])));
}

try {
  const before = await counts();
  const adminBefore = await client.request('/users/me');
  await seedDemo(client, demo);
  assert.deepEqual(await counts(), before, 'second seed created duplicate records');
  const adminAfter = await client.request('/users/me');
  for (const key of ['id','email','role','status','first_name','last_name']) assert.deepEqual(adminAfter[key], adminBefore[key]);
  console.log('PASS: repeat seed preserves counts and admin account.');

  for (const tag of demo.tags) {
    const type = tagTypes[tag.type];
    const record = await first(client, `/items/${type.collection}`, { 'filter[slug][_eq]': tag.slug });
    assert.ok(record?.is_active, tag.slug);
    const members = await client.request(`/items/${type.members}`, { query: { [`filter[${type.key}][_eq]`]: record.id, fields: 'directus_user_id.email', limit: -1 } });
    const emails = new Set(members.map(row => row.directus_user_id.email));
    for (const login of tag.members) assert.ok(emails.has(demo.users.find(user => user.login === login).email));
  }
  console.log('PASS: 9 groups, 6 departments, 2 projects and their memberships.');
  for (const user of demo.users) { await sso(user); console.log(`PASS: SSO ${user.login}`); }

  for (const definition of demo.templates) {
    const templateId = stableId(`template:${definition.slug}`);
    const version = await client.request(`/items/template_raw_schema_version/${stableId(`version:${definition.slug}:1`)}`);
    const draft = version.template_raw_schema;
    assert.equal(draft.states.length + 1, definition.draft.states.length);
    for (const [role, binding] of Object.entries(definition.bindings)) {
      assert.equal(draft.defaultAssignments[role].type, binding.type);
      if (binding.type !== 'user') assert.ok(draft.defaultAssignments[role].actorIds.length > 1, `${role}: group/department should resolve multiple people`);
    }
    for (const submitter of ['ferenc','orsolya']) {
      const created = await api(submitter, '/api/workflow-instances', { template_id: templateId, assignments: draft.defaultAssignments });
      const id = created.data.id;
      createdInstances.push(id);
      const state = () => client.request(`/items/instance/${encodeURIComponent(id)}`);
      const transition = (login, action, formData, roleName) => api(login, `/api/workflow-instances/${encodeURIComponent(id)}/transitions/${action}`, { formData, ...(roleName ? { roleName } : {}) });
      const sample = structuredClone(definition.sampleFormData);
      if (sample.igenylo_neve) sample.igenylo_neve = submitter === 'ferenc' ? 'Nagy Ferenc' : 'Németh Orsolya';
      await transition(submitter, 'start', sample);
      assert.equal((await state()).current_step_index, 1);
      for (const slot of draft.states.slice(1)) {
        for (const [index, role] of slot.ownerRoleNames.entries()) {
          const actorId = draft.defaultAssignments[role].actorIds[0];
          const actor = await client.request(`/users/${actorId}`, { query: { fields: 'email' } });
          const login = demo.users.find(user => user.email === actor.email).login;
          const patch = {};
          for (const rule of draft.field_rules.filter(rule => rule.roleName === role && rule.stateIndex === slot.index && rule.permission === 'write')) {
            const field = draft.schema_json.properties[rule.fieldKey];
            patch[rule.fieldKey] = field.type === 'boolean' ? true : field.type === 'number' ? 55000 : 'Demó ellenőrzés rendben.';
          }
          if (role === 'penzugy' && slot.ownerRoleNames.length > 1) {
            const denied = await fetch(`${appBase}/api/workflow-instances/${encodeURIComponent(id)}/transitions/approve`, {
              method: 'POST', headers: { Cookie: sessions.get(login), 'Content-Type': 'application/json' },
              body: JSON.stringify({ roleName: role, formData: { szakmai_velemeny: 'Nem engedélyezett módosítás' } }),
            });
            assert.equal(denied.status, 403, 'financial role must not write the professional opinion');
          }
          const last = slot.index === draft.states.length - 1;
          await transition(login, last ? 'close-approve' : 'approve', patch, role);
          const current = await state();
          if (index < slot.ownerRoleNames.length - 1) {
            assert.equal(current.current_step_index, slot.index, 'parallel state moved after only one role approved');
            assert.equal(current.is_closed, false);
            console.log(`PASS: ${submitter}: parallel state waits after professional approval.`);
          } else {
            assert.equal(current.current_step_index, slot.index + 1);
            assert.equal(current.is_closed, last);
          }
        }
      }
      assert.equal((await state()).is_closed, true);
      console.log(`PASS: ${submitter}: ${definition.title}, ${draft.states.length + 1} states, closed.`);
    }
  }
} finally {
  const cleanupErrors = [];
  for (const id of createdInstances) {
    try { await client.request(`/items/instance/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
    catch (error) { cleanupErrors.push(error); }
  }
  for (const cookie of sessions.values()) {
    try { await fetch(`${appBase}/api/auth/session`, { method: 'DELETE', headers: { Cookie: cookie }, signal: AbortSignal.timeout(10_000) }); }
    catch (error) { cleanupErrors.push(error); }
  }
  console.log(`Cleanup: ${createdInstances.length} test instances; ${sessions.size} test sessions.`);
  if (cleanupErrors.length) throw new AggregateError(cleanupErrors, 'Demo verification cleanup failed');
}
