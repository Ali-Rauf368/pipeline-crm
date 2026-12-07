import Anthropic from '@anthropic-ai/sdk';
import { Contact, Deal, Activity, WIN_PROBABILITY } from './db.js';

const client = new Anthropic(); // ANTHROPIC_API_KEY or an `ant auth login` profile

const SYSTEM = `You are the assistant inside a small sales CRM. Answer questions about the user's pipeline, deals, contacts and recent activity using only the CRM snapshot provided in the conversation. Give figures in US dollars. Be concise: short paragraphs or bullet lists. If the data doesn't contain the answer, say so. You can also draft follow-up emails or suggest next steps for a deal when asked. You cannot change CRM data; tell the user to use the board for that.`;

async function snapshot() {
  const [contacts, deals, activity] = await Promise.all([
    Contact.find().lean(),
    Deal.find().populate('contact', 'name company').lean(),
    Activity.find().sort({ createdAt: -1 }).limit(30).lean(),
  ]);
  return JSON.stringify({
    today: new Date().toISOString().slice(0, 10),
    winProbabilityByStage: WIN_PROBABILITY,
    deals: deals.map(d => ({ name: d.name, stage: d.stage, value: d.value, due: d.due, notes: d.notes, contact: d.contact?.name, company: d.contact?.company })),
    contacts: contacts.map(c => ({ name: c.name, company: c.company, email: c.email })),
    recentActivity: activity.map(a => ({ at: a.createdAt, text: a.text })),
  });
}

// POST /api/chat  body: { messages: [{role:'user'|'assistant', content:string}] }
// Streams plain text back to the browser.
export async function chatHandler(req, res) {
  const history = (req.body?.messages || [])
    .filter(m => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-20);
  if (!history.length || history[0].role !== 'user') return res.status(400).json({ error: 'messages must start with a user message' });

  const data = await snapshot();
  const messages = [
    { role: 'user', content: `CRM snapshot (JSON):\n${data}` },
    { role: 'assistant', content: 'Got it, I have the current CRM data.' },
    ...history,
  ];

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  try {
    const stream = client.beta.messages.stream({
      model: 'claude-opus-5-5',
      max_tokens: 64000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      system: SYSTEM,
      messages,
    });
    req.on('close', () => stream.abort());
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') res.write(event.delta.text);
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal') res.write('\n\n(The assistant declined to answer that.)');
    res.end();
  } catch (err) {
    console.error('chat error:', err);
    let msg = 'The assistant is unavailable right now.';
    if (err instanceof Anthropic.AuthenticationError) msg = 'Claude credentials are missing or invalid. Run `ant auth login` or set ANTHROPIC_API_KEY.';
    else if (err instanceof Anthropic.RateLimitError) msg = 'Rate limited, try again in a moment.';
    if (!res.headersSent) res.status(502);
    res.end(`\n\n${msg}`);
  }
}
