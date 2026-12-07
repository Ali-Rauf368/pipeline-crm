import 'dotenv/config';
import mongoose from 'mongoose';
import { connect, Contact, Deal, Activity } from './db.js';

export async function seed() {
  await Promise.all([Contact.deleteMany({}), Deal.deleteMany({}), Activity.deleteMany({})]);
  const [maya, daniel, priya, tomas, grace] = await Contact.insertMany([
    { name: 'Maya Ortiz', company: 'Northwind Logistics', email: 'maya@northwind.example' },
    { name: 'Daniel Kim', company: 'Brightleaf Foods', email: 'd.kim@brightleaf.example' },
    { name: 'Priya Nair', company: 'Halcyon Clinics', email: 'priya@halcyon.example' },
    { name: 'Tomás Weber', company: 'Kessel Engineering', email: 'tw@kessel.example' },
    { name: 'Grace Owusu', company: 'Lumen Retail', email: 'grace@lumen.example' },
  ]);
  await Deal.insertMany([
    { name: 'Fleet tracking rollout', contact: maya._id, value: 48000, stage: 'Proposal', due: '2026-12-10', notes: 'Waiting on procurement sign-off.' },
    { name: 'Warehouse pilot', contact: maya._id, value: 12000, stage: 'Won' },
    { name: 'POS integration', contact: grace._id, value: 22500, stage: 'Qualified', due: '2026-12-04', notes: 'Send technical overview.' },
    { name: 'Clinic scheduling suite', contact: priya._id, value: 36000, stage: 'Negotiation', due: '2026-12-12', notes: 'Asked for 3-year pricing.' },
    { name: 'Supplier portal', contact: daniel._id, value: 9500, stage: 'Lead', due: '2026-12-15' },
    { name: 'Plant maintenance app', contact: tomas._id, value: 27000, stage: 'Lead', notes: 'Inbound from webinar.' },
    { name: 'Loyalty programme', contact: grace._id, value: 15000, stage: 'Lost', notes: 'Went with incumbent.' },
    { name: 'Cold-chain sensors', contact: daniel._id, value: 31000, stage: 'Qualified', due: '2026-12-09' },
  ]);
  await Activity.insertMany([
    { text: 'Warehouse pilot won, $12,000' },
    { text: 'Moved Fleet tracking rollout to Proposal' },
    { text: 'Call with Priya Nair: wants 3-year pricing on scheduling suite' },
  ]);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await connect();
  await seed();
  console.log('Seeded sample data.');
  await mongoose.disconnect();
  process.exit(0);
}
