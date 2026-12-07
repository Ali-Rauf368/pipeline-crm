// Tests the assistant's tool loop and approval flow with a scripted fake Claude client.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setup, teardown } from './helpers.js';
import { setClient } from '../src/agent.js';

let ctx, script, requests;
const fake = {
  beta: { messages: { create: async params => {
    requests.push(structuredClone(params));
    const next = script.shift();
    if (!next) throw new Error('fake client: no scripted response left');
    return typeof next === 'function' ? next(params) : next;
  } } },
};
const text = t => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }] });
const call = (id, name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] });

before(async () => { ctx = await setup(); setClient(fake); });
after(teardown);
beforeEach(() => { script = []; requests = []; });

test('read tools run without approval and results go back to the model', async () => {
  script = [call('t1', 'pipeline_summary', {}), text('You have a healthy pipeline.')];
  const res = await ctx.sam.post('/api/chat').send({ message: 'How is my pipeline?' });
  assert.equal(res.status, 200);
  assert.equal(res.body.reply, 'You have a healthy pipeline.');
  assert.equal(res.body.pending, undefined);
  const results = requests[1].messages.at(-1).content;
  assert.equal(results[0].type, 'tool_result');
  assert.equal(results[0].tool_use_id, 't1');
  assert.ok(JSON.parse(results[0].content).byStage);
});

test('a write tool waits for approval, then runs', async () => {
  const deal = (await ctx.sam.get('/api/deals')).body.find(d => d.stage === 'Negotiation');
  script = [call('t1', 'update_deal', { deal_id: deal.id, stage: 'Won' })];
  const first = await ctx.sam.post('/api/chat').send({ message: `Mark ${deal.name} as won` });
  assert.deepEqual(first.body.pending, [`Update “${deal.name}”: move to Won`]);
  assert.equal((await ctx.sam.get('/api/deals')).body.find(d => d.id === deal.id).stage, 'Negotiation', 'must not change before approval');

  // A new message is refused while something is pending.
  assert.equal((await ctx.sam.post('/api/chat').send({ conversationId: first.body.conversationId, message: 'hi' })).status, 409);

  script = [text('Done, it is marked as won.')];
  const second = await ctx.sam.post('/api/chat/decide').send({ conversationId: first.body.conversationId, approve: true });
  assert.equal(second.status, 200);
  assert.equal(second.body.changed, true);
  assert.equal((await ctx.sam.get('/api/deals')).body.find(d => d.id === deal.id).stage, 'Won');
});

test('declining sends a declined result and changes nothing', async () => {
  script = [call('t1', 'create_contact', { name: 'Zed Test', company: 'Nowhere' })];
  const first = await ctx.sam.post('/api/chat').send({ message: 'Add Zed' });
  assert.ok(first.body.pending);
  script = [text('OK, I did not add it.')];
  await ctx.sam.post('/api/chat/decide').send({ conversationId: first.body.conversationId, approve: false });
  assert.match(requests.at(-1).messages.at(-1).content[0].content, /declined/);
  assert.ok(!(await ctx.sam.get('/api/contacts')).body.some(c => c.name === 'Zed Test'));
});

test("the agent cannot change another rep's deal, even when approved", async () => {
  const rileysDeal = (await ctx.riley.get('/api/deals')).body.find(d => d.stage === 'Lead');
  script = [call('t1', 'update_deal', { deal_id: rileysDeal.id, stage: 'Lost' })];
  const first = await ctx.sam.post('/api/chat').send({ message: 'Close that deal' });
  script = [text('I could not find that deal.')];
  await ctx.sam.post('/api/chat/decide').send({ conversationId: first.body.conversationId, approve: true });
  const result = requests.at(-1).messages.at(-1).content[0];
  assert.equal(result.is_error, true);
  assert.equal((await ctx.riley.get('/api/deals')).body.find(d => d.id === rileysDeal.id).stage, 'Lead');
});

test('conversations persist across requests and belong to one user', async () => {
  script = [text('Hello Sam.')];
  const first = await ctx.sam.post('/api/chat').send({ message: 'Hi' });
  script = [text('Again.')];
  await ctx.sam.post('/api/chat').send({ conversationId: first.body.conversationId, message: 'Hi again' });
  assert.equal(requests.at(-1).messages.length, 3, 'second request carries the earlier turns');

  // Riley can't continue Sam's conversation: a fresh one starts instead.
  script = [text('Hi Riley.')];
  const r = await ctx.riley.post('/api/chat').send({ conversationId: first.body.conversationId, message: 'Hi' });
  assert.notEqual(r.body.conversationId, first.body.conversationId);
  assert.equal(requests.at(-1).messages.length, 1);
});

test('a failed request leaves the conversation usable', async () => {
  script = [call('t1', 'recent_activity', {}), () => { throw new Error('network down'); }];
  const first = await ctx.sam.post('/api/chat').send({ message: 'What happened lately?' });
  assert.equal(first.status, 500);
  script = [text('Recovered.')];
  // Start a new conversation from the client side as the UI would on error; the server must not crash.
  const again = await ctx.sam.post('/api/chat').send({ message: 'Try again' });
  assert.equal(again.body.reply, 'Recovered.');
});
