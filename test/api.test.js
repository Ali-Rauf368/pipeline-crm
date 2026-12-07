import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { setup, teardown } from './helpers.js';

let ctx;
before(async () => { ctx = await setup(); });
after(teardown);

test('rejects requests without a session', async () => {
  const res = await request(ctx.app).get('/api/deals');
  assert.equal(res.status, 401);
});

test('rejects a wrong password and never returns password hashes', async () => {
  const bad = await request(ctx.app).post('/api/auth/login').send({ email: 'sam@demo.test', password: 'nope' });
  assert.equal(bad.status, 401);
  const users = await ctx.admin.get('/api/users');
  assert.equal(users.status, 200);
  assert.ok(users.body.every(u => !('passwordHash' in u)));
});

test('sales reps only see their own deals; admins see all', async () => {
  const [all, sams] = await Promise.all([ctx.admin.get('/api/deals'), ctx.sam.get('/api/deals')]);
  assert.ok(sams.body.length > 0 && sams.body.length < all.body.length);
  assert.ok(sams.body.every(d => d.owner.name === 'Sam Rivera'));
});

test("a rep cannot read, change or delete another rep's deal", async () => {
  const rileysDeal = (await ctx.riley.get('/api/deals')).body[0];
  assert.equal((await ctx.sam.put(`/api/deals/${rileysDeal.id}`).send({ stage: 'Won' })).status, 404);
  assert.equal((await ctx.sam.delete(`/api/deals/${rileysDeal.id}`)).status, 404);
  const after = (await ctx.riley.get('/api/deals')).body.find(d => d.id === rileysDeal.id);
  assert.equal(after.stage, rileysDeal.stage);
});

test('a rep cannot assign a new deal to someone else', async () => {
  const riley = (await ctx.admin.get('/api/users')).body.find(u => u.email === 'riley@demo.test');
  const res = await ctx.sam.post('/api/deals').send({ name: 'Sneaky', value: 100, owner: riley.id });
  assert.equal(res.status, 201);
  assert.equal(res.body.owner.name, 'Sam Rivera');
});

test('moving a deal to Won sets closedAt and logs activity', async () => {
  const deal = (await ctx.sam.get('/api/deals')).body.find(d => d.stage === 'Proposal');
  const res = await ctx.sam.put(`/api/deals/${deal.id}`).send({ stage: 'Won' });
  assert.equal(res.status, 200);
  assert.ok(res.body.closedAt);
  const log = (await ctx.sam.get('/api/activities')).body;
  assert.match(log[0].text, new RegExp(`Moved ${deal.name} to Won`));
});

test('only admins manage users and delete contacts', async () => {
  assert.equal((await ctx.sam.post('/api/users').send({ name: 'X', email: 'x@demo.test', password: 'password1' })).status, 403);
  const contact = (await ctx.sam.get('/api/contacts')).body[0];
  assert.equal((await ctx.sam.delete(`/api/contacts/${contact.id}`)).status, 403);
  const created = await ctx.admin.post('/api/users').send({ name: 'New Rep', email: 'new@demo.test', password: 'password1', role: 'sales' });
  assert.equal(created.status, 201);
  assert.equal((await ctx.admin.post('/api/users').send({ name: 'Dup', email: 'new@demo.test', password: 'password1' })).status, 409);
});

test('a deactivated user is locked out', async () => {
  const riley = (await ctx.admin.get('/api/users')).body.find(u => u.email === 'riley@demo.test');
  await ctx.admin.put(`/api/users/${riley.id}`).send({ active: false });
  assert.equal((await ctx.riley.get('/api/deals')).status, 401);
  await ctx.admin.put(`/api/users/${riley.id}`).send({ active: true });
});

test('analytics returns 12 months and is scoped by role', async () => {
  const [a, s] = await Promise.all([ctx.admin.get('/api/analytics'), ctx.sam.get('/api/analytics')]);
  assert.equal(a.body.months.length, 12);
  assert.ok(a.body.reps.length > 1);
  assert.deepEqual(s.body.reps.map(r => r.name), ['Sam Rivera']);
});
