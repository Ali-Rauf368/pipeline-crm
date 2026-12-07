# Pipeline CRM

A sales CRM with a drag-and-drop deal pipeline, user accounts with roles, an analytics dashboard, and an AI assistant (Claude) that can look things up and make changes after you approve them.

**Stack:** HTML + vanilla JavaScript + Tailwind CSS · Node.js + Express · MongoDB (Mongoose) · Anthropic SDK · Chart.js

## Run it

```bash
npm install
cp .env.example .env        # set MONGODB_URI and JWT_SECRET
ant auth login              # or set ANTHROPIC_API_KEY in .env
npm run dev                 # http://localhost:3000
```

### With Docker (app + MongoDB)

```bash
echo "JWT_SECRET=$(openssl rand -hex 32)" >> .env
echo "ANTHROPIC_API_KEY=sk-ant-..." >> .env   # the container can't use your `ant` login
docker compose up --build                     # http://localhost:3000
```

Data is kept in the `mongo-data` volume. MongoDB 5+ needs a CPU with AVX; on older machines add `MONGO_IMAGE=mongo:4.4` to `.env`.

### Tests

```bash
npm test                                        # uses an in-memory MongoDB
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/crm-test npm test   # or a real one (database is wiped)
```

The tests cover login, role scoping (reps can't see or change other reps' deals, only admins manage users), analytics scoping, and the assistant's approval flow. They use a scripted fake Claude client, so they make no API calls and cost nothing.

On first start (no users in the database) demo data is loaded. `npm run seed` resets it.

| Demo login | Password | Role |
|---|---|---|
| admin@demo.test | admin1234 | Admin |
| sam@demo.test | sales1234 | Sales |
| riley@demo.test | sales1234 | Sales |

Change or deactivate these accounts on the Team page before real use.

## Features

- **Users and roles.** Login uses an httpOnly JWT cookie and bcrypt-hashed passwords, and login attempts are rate-limited. **Admins** see every deal, assign deal owners, delete contacts and manage users. **Sales reps** see and change only their own deals and the activity on them. The same rules apply to the AI assistant, because it calls the same service layer (`src/services.js`).
- **Pipeline.** A drag-and-drop board, deals and contacts, an activity log, and search.
- **Analytics.** Won revenue by month (last 12 months), pipeline value by stage, and a rep leaderboard with win rate. Admins see the team's figures; reps see their own.
- **AI assistant** (`src/agent.js`). Runs on `claude-opus-5-5` using tool use:
  - *Read tools* run straight away: `search_deals`, `pipeline_summary`, `list_contacts`, `recent_activity`.
  - *Write tools* pause and show an approval card in the chat: `create_deal`, `update_deal`, `create_contact`, `log_activity`. Nothing changes until the user clicks Approve. Cancelling tells the model the action was declined.
  - Conversations are stored in MongoDB (the `conversations` collection) and auto-deleted after a week idle. Each conversation belongs to one user.
  - Server-side refusal fallback is on (`fallbacks: "default"`).

## API

All routes except login need a session.

| Method | Path | Notes |
|---|---|---|
| POST | `/api/auth/login`, `/api/auth/logout` | |
| GET | `/api/me`, `/api/meta` | |
| GET/POST/PUT | `/api/users[/:id]` | create and update are admin only |
| GET/POST/DELETE | `/api/contacts[/:id]` | delete is admin only |
| GET/POST/PUT/DELETE | `/api/deals[/:id]` | limited to the rep's own deals |
| GET/POST | `/api/activities` | |
| GET | `/api/analytics` | |
| POST | `/api/chat` | `{conversationId?, message}` → `{conversationId, reply, pending?, changed}` |
| POST | `/api/chat/decide` | `{conversationId, approve}` |

Tailwind loads from its Play CDN for simplicity. For production, switch to the Tailwind CLI build and set `NODE_ENV=production` (this makes the login cookie `secure` and makes `JWT_SECRET` required).
