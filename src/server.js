import 'dotenv/config';
import { connect, User } from './db.js';
import { seed } from './seed.js';
import { createApp } from './app.js';

const { inMemory } = await connect();
if (inMemory || (await User.estimatedDocumentCount()) === 0) await seed();
const port = process.env.PORT || 3000;
createApp().listen(port, () => console.log(`Pipeline CRM running at http://localhost:${port}`));
