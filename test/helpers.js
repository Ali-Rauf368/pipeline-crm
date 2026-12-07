// Starts the app against a test database (TEST_MONGODB_URI, or an in-memory MongoDB)
// with the demo data loaded, and returns logged-in supertest agents.
import request from 'supertest';
import mongoose from 'mongoose';

process.env.JWT_SECRET ||= 'test-secret';
if (process.env.TEST_MONGODB_URI) process.env.MONGODB_URI = process.env.TEST_MONGODB_URI;
else delete process.env.MONGODB_URI;

const { connect, disconnect } = await import('../src/db.js');
const { seed } = await import('../src/seed.js');
const { createApp } = await import('../src/app.js');

export async function setup() {
  await connect();
  if (process.env.TEST_MONGODB_URI) await mongoose.connection.db.dropDatabase();
  await seed();
  const app = createApp();
  const as = async (email, password) => {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/login').send({ email, password });
    if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status}`);
    return agent;
  };
  return {
    app,
    admin: await as('admin@demo.test', 'admin1234'),
    sam: await as('sam@demo.test', 'sales1234'),
    riley: await as('riley@demo.test', 'sales1234'),
  };
}
export const teardown = () => disconnect();
