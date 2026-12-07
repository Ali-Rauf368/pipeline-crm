import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { connect, Contact, User, STAGES, ROLES } from './db.js';
import { seed } from './seed.js';
import { requireAuth, requireRole, login, setSession, clearSession, hashPassword, rateLimit } from './auth.js';
import * as svc from './services.js';
import { analytics } from './analytics.js';
import * as agent from './agent.js';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '200kb' }));
app.use(cookieParser());
app.use(express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), '../public')));

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const api = express.Router();

// ---- auth ----
api.post('/auth/login', rateLimit('login', 10, 15 * 60e3), wrap(async (req, res) => {
  const user = await login(req.body?.email, req.body?.password);
  if (!user) return res.status(401).json({ error: 'Wrong email or password' });
  setSession(res, user);
  res.json(user);
}));
api.post('/auth/logout', (req, res) => { clearSession(res); res.sendStatus(204); });

api.use(requireAuth); // everything below needs a logged-in user
api.get('/me', (req, res) => res.json(req.user));
api.get('/meta', (req, res) => res.json({ stages: STAGES, roles: ROLES }));

// ---- users (admin) ----
api.get('/users', wrap(async (req, res) => res.json(await User.find(req.user.role === 'admin' ? {} : { active: true }, 'name email role active').sort({ name: 1 }))));
api.post('/users', requireRole('admin'), wrap(async (req, res) => {
  const { name, email, password, role } = req.body || {};
  if (!password || String(password).length < 8) throw new svc.HttpError(400, 'Password must be at least 8 characters');
  const u = await User.create({ name, email, role, passwordHash: await hashPassword(String(password)) });
  res.status(201).json(u);
}));
api.put('/users/:id', requireRole('admin'), wrap(async (req, res) => {
  const u = await User.findById(req.params.id);
  if (!u) return res.sendStatus(404);
  const { name, role, active, password } = req.body || {};
  if (u.id === req.user.id && (role === 'sales' || active === false)) throw new svc.HttpError(400, "You can't demote or deactivate yourself");
  if (name !== undefined) u.name = name;
  if (role !== undefined) u.role = role;
  if (active !== undefined) u.active = !!active;
  if (password) { if (String(password).length < 8) throw new svc.HttpError(400, 'Password must be at least 8 characters'); u.passwordHash = await hashPassword(String(password)); }
  await u.save();
  res.json(u);
}));

// ---- contacts ----
api.get('/contacts', wrap(async (req, res) => res.json(await Contact.find().sort({ name: 1 }))));
api.post('/contacts', wrap(async (req, res) => res.status(201).json(await svc.createContact(req.user, req.body))));
api.delete('/contacts/:id', requireRole('admin'), wrap(async (req, res) => {
  const c = await Contact.findByIdAndDelete(req.params.id);
  if (!c) return res.sendStatus(404);
  await mongoose.model('Deal').updateMany({ contact: c._id }, { $unset: { contact: 1 } });
  await svc.log(req.user, `Deleted contact ${c.name}`);
  res.sendStatus(204);
}));

// ---- deals ----
api.get('/deals', wrap(async (req, res) => res.json(await svc.listDeals(req.user))));
api.post('/deals', wrap(async (req, res) => res.status(201).json(await svc.createDeal(req.user, req.body))));
api.put('/deals/:id', wrap(async (req, res) => res.json(await svc.updateDeal(req.user, req.params.id, req.body))));
api.delete('/deals/:id', wrap(async (req, res) => { await svc.deleteDeal(req.user, req.params.id); res.sendStatus(204); }));

// ---- activity & analytics ----
api.get('/activities', wrap(async (req, res) => res.json(await svc.recentActivity(req.user))));
api.post('/activities', wrap(async (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) throw new svc.HttpError(400, 'Text is required');
  if (req.body.deal) await svc.findDeal(req.user, req.body.deal);
  res.status(201).json(await svc.log(req.user, text, req.body.deal));
}));
api.get('/analytics', wrap(async (req, res) => res.json(await analytics(req.user))));

// ---- AI agent ----
const chatLimit = rateLimit('chat', 30, 60e3);
api.post('/chat', chatLimit, wrap(async (req, res) => res.json(await agent.chat(req.user, req.body || {}))));
api.post('/chat/decide', chatLimit, wrap(async (req, res) => res.json(await agent.decide(req.user, req.body || {}))));

app.use('/api', api);
app.use((err, req, res, next) => {
  if (err instanceof svc.HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof mongoose.Error.ValidationError || err instanceof mongoose.Error.CastError) return res.status(400).json({ error: err.message });
  if (err?.code === 11000) return res.status(409).json({ error: 'That email is already in use' });
  const aiMsg = agent.chatErrorMessage(err);
  if (aiMsg) { console.error('agent error:', err.message); return res.status(502).json({ error: aiMsg }); }
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

const { inMemory } = await connect();
if (inMemory || (await User.estimatedDocumentCount()) === 0) await seed();
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Pipeline CRM running at http://localhost:${port}`));
