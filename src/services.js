// Business rules shared by the REST API and the AI agent, so both behave the same.
import mongoose from 'mongoose';
import { Contact, Deal, Activity, User, STAGES } from './db.js';
import { dealScope } from './auth.js';

export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o?.[k] !== undefined).map(k => [k, o[k]]));
const money = n => '$' + Math.round(n).toLocaleString('en-US');
const POP = [{ path: 'contact', select: 'name company' }, { path: 'owner', select: 'name' }];

export const log = (user, text, deal) => Activity.create({ text, deal, user: user._id });

export function listDeals(user, filter = {}) {
  return Deal.find({ ...dealScope(user), ...filter }).populate(POP).sort({ updatedAt: -1 });
}

export async function findDeal(user, id) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, 'Deal not found');
  const d = await Deal.findOne({ _id: id, ...dealScope(user) });
  if (!d) throw new HttpError(404, 'Deal not found');
  return d;
}

function applyStage(deal, stage) {
  if (stage && !STAGES.includes(stage)) throw new HttpError(400, 'Unknown stage');
  if (stage && stage !== deal.stage) deal.closedAt = ['Won', 'Lost'].includes(stage) ? new Date() : undefined;
}

export async function createDeal(user, body) {
  const data = pick(body, ['name', 'contact', 'value', 'stage', 'due', 'notes']);
  // Only admins may assign a deal to someone else.
  if (user.role === 'admin' && body.owner) await assertOwner(body.owner);
  data.owner = user.role === 'admin' && body.owner ? body.owner : user._id;
  const d = new Deal(data);
  if (['Won', 'Lost'].includes(d.stage)) d.closedAt = new Date();
  await d.save();
  await log(user, `New deal ${d.name}, ${money(d.value)}`, d._id);
  return d.populate(POP);
}

export async function updateDeal(user, id, body) {
  const d = await findDeal(user, id);
  const before = d.stage;
  const data = pick(body, ['name', 'contact', 'value', 'stage', 'due', 'notes']);
  if (user.role === 'admin' && body.owner) { await assertOwner(body.owner); data.owner = body.owner; }
  applyStage(d, data.stage);
  d.set(data);
  await d.save();
  await log(user, before !== d.stage ? `Moved ${d.name} to ${d.stage}${d.stage === 'Won' ? ', ' + money(d.value) : ''}` : `Updated ${d.name}`, d._id);
  return d.populate(POP);
}

export async function deleteDeal(user, id) {
  const d = await findDeal(user, id);
  await d.deleteOne();
  await log(user, `Deleted deal ${d.name}`);
}

export async function createContact(user, body) {
  const c = await Contact.create(pick(body, ['name', 'company', 'email', 'phone']));
  await log(user, `Added contact ${c.name}`);
  return c;
}

export async function recentActivity(user, limit = 50) {
  // Reps see activity on their own deals plus what they logged themselves.
  let q = {};
  if (user.role !== 'admin') {
    const mine = await Deal.find({ owner: user._id }, '_id');
    q = { $or: [{ user: user._id }, { deal: { $in: mine.map(d => d._id) } }] };
  }
  return Activity.find(q).populate('user', 'name').sort({ createdAt: -1 }).limit(limit);
}

export async function assertOwner(id) {
  if (!mongoose.isValidObjectId(id) || !(await User.exists({ _id: id, active: true }))) throw new HttpError(400, 'Unknown owner');
}
