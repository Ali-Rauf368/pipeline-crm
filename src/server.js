import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { connect, Contact, Deal, Activity, STAGES } from './db.js';
import { seed } from './seed.js';
import { chatHandler } from './chat.js';

const app = express();
app.use(express.json({ limit: '200kb' }));
app.use(express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), '../public')));

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const log = (text, deal) => Activity.create({ text, deal });
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
const DEAL_FIELDS = ['name', 'contact', 'value', 'stage', 'due', 'notes'];
const CONTACT_FIELDS = ['name', 'company', 'email', 'phone'];

app.get('/api/meta', (req, res) => res.json({ stages: STAGES }));

// Contacts
app.get('/api/contacts', wrap(async (req, res) => res.json(await Contact.find().sort({ name: 1 }))));
app.post('/api/contacts', wrap(async (req, res) => {
  const c = await Contact.create(pick(req.body, CONTACT_FIELDS));
  await log(`Added contact ${c.name}`);
  res.status(201).json(c);
}));
app.put('/api/contacts/:id', wrap(async (req, res) => {
  const c = await Contact.findByIdAndUpdate(req.params.id, pick(req.body, CONTACT_FIELDS), { new: true, runValidators: true });
  c ? res.json(c) : res.sendStatus(404);
}));
app.delete('/api/contacts/:id', wrap(async (req, res) => {
  const c = await Contact.findByIdAndDelete(req.params.id);
  if (!c) return res.sendStatus(404);
  await Deal.updateMany({ contact: c._id }, { $unset: { contact: 1 } });
  await log(`Deleted contact ${c.name}`);
  res.sendStatus(204);
}));

// Deals
app.get('/api/deals', wrap(async (req, res) => res.json(await Deal.find().populate('contact', 'name company').sort({ updatedAt: -1 }))));
app.post('/api/deals', wrap(async (req, res) => {
  const d = await Deal.create(pick(req.body, DEAL_FIELDS));
  await log(`New deal ${d.name}, $${d.value.toLocaleString('en-US')}`, d._id);
  res.status(201).json(await d.populate('contact', 'name company'));
}));
app.put('/api/deals/:id', wrap(async (req, res) => {
  const before = await Deal.findById(req.params.id);
  if (!before) return res.sendStatus(404);
  const d = await Deal.findByIdAndUpdate(req.params.id, pick(req.body, DEAL_FIELDS), { new: true, runValidators: true }).populate('contact', 'name company');
  await log(before.stage !== d.stage ? `Moved ${d.name} to ${d.stage}` : `Updated ${d.name}`, d._id);
  res.json(d);
}));
app.delete('/api/deals/:id', wrap(async (req, res) => {
  const d = await Deal.findByIdAndDelete(req.params.id);
  if (!d) return res.sendStatus(404);
  await log(`Deleted deal ${d.name}`);
  res.sendStatus(204);
}));

// Activity
app.get('/api/activities', wrap(async (req, res) => res.json(await Activity.find().sort({ createdAt: -1 }).limit(50))));
app.post('/api/activities', wrap(async (req, res) => res.status(201).json(await Activity.create(pick(req.body, ['text', 'deal'])))));

// AI assistant
app.post('/api/chat', wrap(chatHandler));

app.use((err, req, res, next) => {
  if (err instanceof mongoose.Error.ValidationError || err instanceof mongoose.Error.CastError) return res.status(400).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

const { inMemory } = await connect();
if (inMemory || (await Contact.estimatedDocumentCount()) === 0) await seed();
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Pipeline CRM running at http://localhost:${port}`));
