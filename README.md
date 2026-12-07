# Pipeline CRM

A small sales CRM: a drag-and-drop deal pipeline, contacts, an activity log, and an AI assistant (Claude) that answers questions about your pipeline.

**Stack:** HTML + vanilla JavaScript + Tailwind CSS (frontend) · Node.js + Express (API) · MongoDB via Mongoose (database) · Anthropic SDK (chatbot)

## Run it

```bash
npm install
cp .env.example .env        # set MONGODB_URI
ant auth login              # or set ANTHROPIC_API_KEY in .env
npm run dev                 # http://localhost:3000
```

- If the database is empty on startup, it is filled with sample data. Run `npm run seed` to reset it to the sample data.
- If `MONGODB_URI` is empty, a throwaway in-memory MongoDB is started (dev only; needs a CPU with AVX).
- Quick MongoDB: `docker run -d -p 27017:27017 mongo:7`, or a free MongoDB Atlas cluster.

## API

| Method | Path | |
|---|---|---|
| GET/POST | `/api/deals` | list / create |
| PUT/DELETE | `/api/deals/:id` | update (incl. stage moves) / delete |
| GET/POST | `/api/contacts` | list / create |
| PUT/DELETE | `/api/contacts/:id` | update / delete |
| GET/POST | `/api/activities` | recent activity / log one |
| POST | `/api/chat` | `{messages:[{role,content}]}` → streamed text reply |

## The assistant

`src/chat.js` sends a JSON snapshot of the CRM along with the conversation to `claude-opus-5-5` and streams the reply back. It can read your data but can't change it. Server-side refusal fallback is turned on (`fallbacks: "default"`).

Tailwind loads from its Play CDN for simplicity. For production, switch to the Tailwind CLI build.
