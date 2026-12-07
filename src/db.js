import mongoose from 'mongoose';

export const STAGES = ['Lead', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost'];
export const WIN_PROBABILITY = { Lead: 0.1, Qualified: 0.25, Proposal: 0.5, Negotiation: 0.75, Won: 1, Lost: 0 };

const opts = { timestamps: true, toJSON: { virtuals: true, versionKey: false } };

export const ROLES = ['admin', 'sales'];

export const User = mongoose.model('User', new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, trim: true, lowercase: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ROLES, default: 'sales' },
  active: { type: Boolean, default: true },
}, { ...opts, toJSON: { virtuals: true, versionKey: false, transform: (doc, ret) => { delete ret.passwordHash; return ret; } } }));

export const Contact = mongoose.model('Contact', new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  company: { type: String, required: true, trim: true },
  email: { type: String, trim: true, lowercase: true },
  phone: { type: String, trim: true },
}, opts));

export const Deal = mongoose.model('Deal', new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  contact: { type: mongoose.Schema.Types.ObjectId, ref: 'Contact' },
  value: { type: Number, required: true, min: 0 },
  stage: { type: String, enum: STAGES, default: 'Lead' },
  due: { type: String, default: '' }, // YYYY-MM-DD of next step
  notes: { type: String, default: '' },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  closedAt: { type: Date }, // set when the deal moves to Won or Lost
}, opts));

export const Activity = mongoose.model('Activity', new mongoose.Schema({
  text: { type: String, required: true, trim: true },
  deal: { type: mongoose.Schema.Types.ObjectId, ref: 'Deal' },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, opts));

let memServer;
export async function connect() {
  let uri = process.env.MONGODB_URI;
  if (!uri) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memServer = await MongoMemoryServer.create();
    uri = memServer.getUri();
    console.warn('MONGODB_URI not set: using an in-memory database. Data is lost on restart.');
  }
  await mongoose.connect(uri);
  return { inMemory: !!memServer };
}
