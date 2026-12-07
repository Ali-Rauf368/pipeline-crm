// AI assistant with tools. Read tools run straight away; tools that change data
// pause the loop until the user approves them in the UI.
import mongoose from 'mongoose';
import Anthropic from '@anthropic-ai/sdk';
import { Contact, Conversation, STAGES, WIN_PROBABILITY } from './db.js';
import * as svc from './services.js';

let client; // created on first use: ANTHROPIC_API_KEY or an `ant auth login` profile
const getClient = () => (client ??= new Anthropic());
export const setClient = c => { client = c; }; // for tests
const MODEL = 'claude-opus-5-5';
const MAX_STEPS = 10;

const tool = (name, description, properties, required = []) => ({
  name, description, strict: true,
  input_schema: { type: 'object', properties, required, additionalProperties: false },
});
const str = description => ({ type: 'string', description });
const stage = { type: 'string', enum: STAGES };

const TOOLS = [
  tool('search_deals', 'Find deals the user can see. Returns id, name, stage, value, due date, notes, contact and owner. Call with no arguments to list all.', { query: str('Text to match against deal, contact or company name'), stage }),
  tool('pipeline_summary', 'Totals per stage, weighted forecast, win rate and overdue deals.', {}),
  tool('list_contacts', 'List contacts, optionally filtered by name or company.', { query: str('Text to match') }),
  tool('recent_activity', 'The most recent activity log entries.', {}),
  tool('create_deal', 'Create a new deal. Needs user approval.', { name: str('Deal name'), value: { type: 'number', description: 'Value in USD' }, stage, contact_id: str('Contact id from list_contacts'), due: str('Next step due date, YYYY-MM-DD'), notes: str('Notes') }, ['name', 'value']),
  tool('update_deal', 'Change a deal: move its stage, change value, due date or notes. Needs user approval.', { deal_id: str('Deal id from search_deals'), stage, value: { type: 'number' }, due: str('YYYY-MM-DD, or empty to clear'), notes: str('Replaces the notes') }, ['deal_id']),
  tool('create_contact', 'Add a contact. Needs user approval.', { name: str('Full name'), company: str('Company'), email: str('Email') }, ['name', 'company']),
  tool('log_activity', 'Log a call, email or meeting in the activity log. Needs user approval.', { text: str('What happened'), deal_id: str('Related deal id, optional') }, ['text']),
];
const WRITE_TOOLS = new Set(['create_deal', 'update_deal', 'create_contact', 'log_activity']);

const system = user => `You are the assistant inside a sales CRM. You are talking to ${user.name} (${user.role === 'admin' ? 'an admin who can see every deal' : 'a sales rep who can only see their own deals'}). Today is ${new Date().toISOString().slice(0, 10)}.
Use the tools to look up data before answering; never guess figures. Amounts are US dollars. Keep answers short: a few sentences or a bullet list.
When the user asks you to change something, call the change tool directly; the app asks the user to approve it, so don't ask for confirmation in text first. Look up ids with search_deals or list_contacts first. You can also draft emails and suggest next steps.`;

// ---- tool implementations ----
const fmtDeal = d => ({ id: d.id, name: d.name, stage: d.stage, value: d.value, due: d.due || null, notes: d.notes || null, contact: d.contact ? `${d.contact.name} (${d.contact.company})` : null, owner: d.owner?.name });
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const run = {
  async search_deals(user, { query, stage }) {
    let deals = await svc.listDeals(user, stage ? { stage } : {});
    if (query) { const q = query.toLowerCase(); deals = deals.filter(d => `${d.name} ${d.contact?.name} ${d.contact?.company}`.toLowerCase().includes(q)); }
    return deals.slice(0, 50).map(fmtDeal);
  },
  async pipeline_summary(user) {
    const deals = await svc.listDeals(user), today = new Date().toISOString().slice(0, 10);
    const open = deals.filter(d => !['Won', 'Lost'].includes(d.stage));
    const won = deals.filter(d => d.stage === 'Won').length, lost = deals.filter(d => d.stage === 'Lost').length;
    return {
      byStage: STAGES.map(s => { const ds = deals.filter(d => d.stage === s); return { stage: s, count: ds.length, value: ds.reduce((a, d) => a + d.value, 0) }; }),
      openValue: open.reduce((a, d) => a + d.value, 0),
      weightedForecast: Math.round(open.reduce((a, d) => a + d.value * WIN_PROBABILITY[d.stage], 0)),
      winRate: won + lost ? `${Math.round(100 * won / (won + lost))}%` : null,
      overdue: open.filter(d => d.due && d.due < today).map(fmtDeal),
    };
  },
  async list_contacts(user, { query }) {
    const q = query ? { $or: [{ name: new RegExp(esc(query), 'i') }, { company: new RegExp(esc(query), 'i') }] } : {};
    return (await Contact.find(q).limit(50)).map(c => ({ id: c.id, name: c.name, company: c.company, email: c.email }));
  },
  async recent_activity(user) {
    return (await svc.recentActivity(user, 20)).map(a => ({ at: a.createdAt, by: a.user?.name, text: a.text }));
  },
  async create_deal(user, i) { return fmtDeal(await svc.createDeal(user, { name: i.name, value: i.value, stage: i.stage, contact: i.contact_id, due: i.due, notes: i.notes })); },
  async update_deal(user, i) { const { deal_id, ...rest } = i; return fmtDeal(await svc.updateDeal(user, deal_id, rest)); },
  async create_contact(user, i) { const c = await svc.createContact(user, i); return { id: c.id, name: c.name, company: c.company }; },
  async log_activity(user, i) { if (i.deal_id) await svc.findDeal(user, i.deal_id); await svc.log(user, i.text, i.deal_id); return { ok: true }; },
};

async function describe(user, name, i) {
  const dealName = async id => { try { return (await svc.findDeal(user, id)).name; } catch { return 'unknown deal'; } };
  const money = n => '$' + Number(n).toLocaleString('en-US');
  switch (name) {
    case 'create_deal': return `Create deal “${i.name}” worth ${money(i.value)}${i.stage ? ` in ${i.stage}` : ''}`;
    case 'update_deal': {
      const parts = [i.stage && `move to ${i.stage}`, i.value != null && `set value to ${money(i.value)}`, i.due != null && `set due date to ${i.due || 'none'}`, i.notes != null && `replace notes`].filter(Boolean);
      return `Update “${await dealName(i.deal_id)}”: ${parts.join(', ') || 'no changes'}`;
    }
    case 'create_contact': return `Add contact ${i.name} (${i.company})`;
    case 'log_activity': return `Log activity: “${i.text}”`;
  }
}

async function exec(user, block) {
  try {
    const out = await run[block.name](user, block.input || {});
    return { type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(out) };
  } catch (err) {
    return { type: 'tool_result', tool_use_id: block.id, content: err.message || 'Tool failed', is_error: true };
  }
}

// ---- conversations (stored in MongoDB) ----
async function getConvo(user, id) {
  if (id && mongoose.isValidObjectId(id)) {
    const c = await Conversation.findOne({ _id: id, user: user._id });
    if (c) return c;
  }
  return new Conversation({ user: user._id });
}
async function save(convo) {
  // If a request failed mid-loop, the history can end with tool calls that never got
  // results; the API would reject every later request, so drop that dangling turn.
  const last = convo.messages.at(-1);
  if (!convo.pending && last?.role === 'assistant' && Array.isArray(last.content) && last.content.some(b => b.type === 'tool_use')) convo.messages.pop();
  convo.markModified('messages'); convo.markModified('pending'); await convo.save(); }

async function loop(user, convo) {
  let reply = '', changed = false;
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await getClient().beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      system: system(user),
      tools: TOOLS,
      messages: convo.messages,
    });
    convo.messages.push({ role: 'assistant', content: res.content }); // keep every block, thinking included
    reply += res.content.filter(b => b.type === 'text').map(b => b.text).join('');

    if (res.stop_reason === 'refusal') return { reply: reply + '\n\n(The assistant declined to answer that.)', changed };
    if (res.stop_reason === 'max_tokens') return { reply: reply + '\n\n(The answer was cut off.)', changed };
    if (res.stop_reason !== 'tool_use') return { reply, changed };

    const uses = res.content.filter(b => b.type === 'tool_use');
    const writes = uses.filter(b => WRITE_TOOLS.has(b.name));
    if (writes.length) {
      // Run the reads now; hold everything until the user decides on the writes.
      const readResults = await Promise.all(uses.filter(b => !WRITE_TOOLS.has(b.name)).map(b => exec(user, b)));
      const actions = await Promise.all(writes.map(b => describe(user, b.name, b.input || {})));
      convo.pending = { uses, readResults, actions };
      return { reply, changed, pending: actions };
    }
    convo.messages.push({ role: 'user', content: await Promise.all(uses.map(b => exec(user, b))) });
  }
  return { reply: reply + '\n\n(Stopped after too many steps.)', changed };
}

export async function chat(user, { conversationId, message }) {
  const convo = await getConvo(user, conversationId);
  if (convo.pending) throw new svc.HttpError(409, 'Approve or cancel the pending action first');
  const text = String(message || '').trim().slice(0, 4000);
  if (!text) throw new svc.HttpError(400, 'Empty message');
  convo.messages.push({ role: 'user', content: text });
  try { return { conversationId: convo.id, ...(await loop(user, convo)) }; }
  finally { await save(convo); }
}

export async function decide(user, { conversationId, approve }) {
  const convo = await getConvo(user, conversationId);
  if (convo.isNew || !convo.pending) throw new svc.HttpError(409, 'Nothing is waiting for approval');
  const { uses, readResults } = convo.pending;
  convo.pending = null;
  const results = [];
  for (const b of uses) { // keep the model's order; one user message with every result
    if (!WRITE_TOOLS.has(b.name)) results.push(readResults.find(r => r.tool_use_id === b.id));
    else if (approve) results.push(await exec(user, b));
    else results.push({ type: 'tool_result', tool_use_id: b.id, content: 'The user declined this action. Do not retry it unless they ask again.' });
  }
  convo.messages.push({ role: 'user', content: results });
  try {
    const out = await loop(user, convo);
    return { conversationId: convo.id, ...out, changed: approve || out.changed };
  } finally { await save(convo); }
}

export function chatErrorMessage(err) {
  if (err instanceof Anthropic.AuthenticationError) return 'Claude credentials are missing or invalid. Run `ant auth login` or set ANTHROPIC_API_KEY.';
  if (err instanceof Anthropic.RateLimitError) return 'The assistant is rate limited, try again in a moment.';
  if (err instanceof Anthropic.APIError) return `The assistant is unavailable (${err.status}).`;
  return null;
}
