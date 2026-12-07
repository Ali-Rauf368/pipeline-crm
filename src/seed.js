import 'dotenv/config';
import mongoose from 'mongoose';
import { connect, Contact, Deal, Activity, User } from './db.js';
import { hashPassword } from './auth.js';

// Demo accounts. Change these passwords (Team page) before real use.
export const DEMO_USERS = [
  { name: 'Ava Admin', email: 'admin@demo.test', password: 'admin1234', role: 'admin' },
  { name: 'Sam Rivera', email: 'sam@demo.test', password: 'sales1234', role: 'sales' },
  { name: 'Riley Chen', email: 'riley@demo.test', password: 'sales1234', role: 'sales' },
];

const monthsAgo = (m, day = 12) => { const d = new Date(); d.setMonth(d.getMonth() - m, day); return d; };
const inDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export async function seed() {
  await Promise.all([User, Contact, Deal, Activity].map(M => M.deleteMany({})));
  const [ava, sam, riley] = await User.insertMany(await Promise.all(DEMO_USERS.map(async ({ password, ...u }) => ({ ...u, passwordHash: await hashPassword(password) }))));
  const [maya, daniel, priya, tomas, grace, li] = await Contact.insertMany([
    { name: 'Maya Ortiz', company: 'Northwind Logistics', email: 'maya@northwind.example' },
    { name: 'Daniel Kim', company: 'Brightleaf Foods', email: 'd.kim@brightleaf.example' },
    { name: 'Priya Nair', company: 'Halcyon Clinics', email: 'priya@halcyon.example' },
    { name: 'Tomás Weber', company: 'Kessel Engineering', email: 'tw@kessel.example' },
    { name: 'Grace Owusu', company: 'Lumen Retail', email: 'grace@lumen.example' },
    { name: 'Li Wei', company: 'Orchid Hotels', email: 'li.wei@orchid.example' },
  ]);
  const deals = await Deal.insertMany([
    { name: 'Fleet tracking rollout', contact: maya._id, owner: sam._id, value: 48000, stage: 'Proposal', due: inDays(3), notes: 'Waiting on procurement sign-off.' },
    { name: 'POS integration', contact: grace._id, owner: riley._id, value: 22500, stage: 'Qualified', due: inDays(-3), notes: 'Send technical overview.' },
    { name: 'Clinic scheduling suite', contact: priya._id, owner: sam._id, value: 36000, stage: 'Negotiation', due: inDays(5), notes: 'Asked for 3-year pricing.' },
    { name: 'Supplier portal', contact: daniel._id, owner: riley._id, value: 9500, stage: 'Lead', due: inDays(8) },
    { name: 'Plant maintenance app', contact: tomas._id, owner: sam._id, value: 27000, stage: 'Lead', notes: 'Inbound from webinar.' },
    { name: 'Cold-chain sensors', contact: daniel._id, owner: riley._id, value: 31000, stage: 'Qualified', due: inDays(2) },
    { name: 'Guest Wi-Fi upgrade', contact: li._id, owner: ava._id, value: 18000, stage: 'Proposal', due: inDays(10) },
    // Closed deals spread over the past year, for the analytics charts
    { name: 'Warehouse pilot', contact: maya._id, owner: sam._id, value: 12000, stage: 'Won', closedAt: monthsAgo(0, 2) },
    { name: 'Route optimiser', contact: maya._id, owner: sam._id, value: 26000, stage: 'Won', closedAt: monthsAgo(2) },
    { name: 'Patient portal', contact: priya._id, owner: riley._id, value: 41000, stage: 'Won', closedAt: monthsAgo(3) },
    { name: 'Store analytics', contact: grace._id, owner: riley._id, value: 19500, stage: 'Won', closedAt: monthsAgo(5) },
    { name: 'Safety audits app', contact: tomas._id, owner: sam._id, value: 33000, stage: 'Won', closedAt: monthsAgo(6) },
    { name: 'Booking engine', contact: li._id, owner: ava._id, value: 52000, stage: 'Won', closedAt: monthsAgo(8) },
    { name: 'Inventory scanners', contact: daniel._id, owner: riley._id, value: 14000, stage: 'Won', closedAt: monthsAgo(9) },
    { name: 'Loyalty programme', contact: grace._id, owner: riley._id, value: 15000, stage: 'Lost', closedAt: monthsAgo(1), notes: 'Went with incumbent.' },
    { name: 'Telehealth add-on', contact: priya._id, owner: sam._id, value: 22000, stage: 'Lost', closedAt: monthsAgo(4) },
  ]);
  const byName = n => deals.find(d => d.name === n)._id;
  await Activity.insertMany([
    { text: 'Warehouse pilot won, $12,000', user: sam._id, deal: byName('Warehouse pilot') },
    { text: 'Moved Fleet tracking rollout to Proposal', user: sam._id, deal: byName('Fleet tracking rollout') },
    { text: 'Call with Priya Nair: wants 3-year pricing on scheduling suite', user: sam._id, deal: byName('Clinic scheduling suite') },
    { text: 'Demo booked with Grace Owusu for POS integration', user: riley._id, deal: byName('POS integration') },
  ]);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await connect();
  await seed();
  console.log('Seeded demo data. Logins:', DEMO_USERS.map(u => `${u.email} / ${u.password}`).join(', '));
  await mongoose.disconnect();
  process.exit(0);
}
