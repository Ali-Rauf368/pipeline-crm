import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User } from './db.js';

let SECRET = process.env.JWT_SECRET;
if (!SECRET) {
  if (process.env.NODE_ENV === 'production') throw new Error('JWT_SECRET must be set in production');
  SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('JWT_SECRET not set: using a random one. Everyone is logged out on restart.');
}
const COOKIE = 'crm_token';
const cookieOpts = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' && !process.env.COOKIE_INSECURE, maxAge: 7 * 864e5 };

export const hashPassword = pw => bcrypt.hash(pw, 11);

export function setSession(res, user) {
  res.cookie(COOKIE, jwt.sign({ sub: user.id, role: user.role }, SECRET, { expiresIn: '7d' }), cookieOpts);
}
export const clearSession = res => res.clearCookie(COOKIE, { ...cookieOpts, maxAge: undefined });

export async function login(email, password) {
  const user = await User.findOne({ email: String(email || '').toLowerCase(), active: true });
  // Compare even when the user is missing, so timing doesn't reveal which emails exist.
  const ok = await bcrypt.compare(String(password || ''), user?.passwordHash || '$2a$11$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
  return ok && user ? user : null;
}

export async function requireAuth(req, res, next) {
  try {
    const { sub } = jwt.verify(req.cookies?.[COOKIE] || '', SECRET);
    const user = await User.findById(sub);
    if (!user || !user.active) throw new Error('inactive');
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Please log in' });
  }
}

export const requireRole = role => (req, res, next) =>
  req.user?.role === role ? next() : res.status(403).json({ error: 'Not allowed' });

// Sales reps only see and change their own deals; admins see everything.
export const dealScope = user => (user.role === 'admin' ? {} : { owner: user._id });

// Tiny in-memory rate limiter (per IP + key). Fine for one server instance.
const hits = new Map();
export const rateLimit = (key, max, windowMs) => (req, res, next) => {
  const k = `${key}:${req.ip}`, now = Date.now();
  const h = (hits.get(k) || []).filter(t => now - t < windowMs);
  if (h.length >= max) return res.status(429).json({ error: 'Too many requests, slow down' });
  h.push(now); hits.set(k, h); next();
};
