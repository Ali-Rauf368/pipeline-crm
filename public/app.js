const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Math.round(n).toLocaleString('en-US');
const short = n => n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'k' : money(n);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const P = { Lead: .1, Qualified: .25, Proposal: .5, Negotiation: .75, Won: 1, Lost: 0 };

let STAGES = [], deals = [], contacts = [], activity = [], editing = null;

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body && JSON.stringify(opts.body) });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || res.statusText); }
  return res.status === 204 ? null : res.json();
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3000); }
async function load() {
  [deals, contacts, activity] = await Promise.all([api('/deals'), api('/contacts'), api('/activities')]);
  render();
}
async function run(fn, msg) { try { await fn(); await load(); if (msg) toast(msg); } catch (e) { toast('Error: ' + e.message); } }

function render() {
  const q = $('#q').value.trim().toLowerCase(), t = today();
  const sum = a => a.reduce((s, d) => s + d.value, 0);
  const open = deals.filter(d => !['Won', 'Lost'].includes(d.stage));
  const won = deals.filter(d => d.stage === 'Won'), lost = deals.filter(d => d.stage === 'Lost');
  const overdue = open.filter(d => d.due && d.due < t).length;
  const rate = won.length + lost.length ? Math.round(100 * won.length / (won.length + lost.length)) + '%' : '–';
  $('#figs').innerHTML = [
    [short(sum(open)), `Open pipeline, ${open.length} deals`],
    [short(open.reduce((s, d) => s + d.value * P[d.stage], 0)), 'Weighted forecast'],
    [short(sum(won)), 'Won to date'],
    [rate, 'Win rate' + (overdue ? `, ${overdue} overdue` : '')],
  ].map(([b, s]) => `<div><b class="block font-display text-3xl">${esc(b)}</b><span class="text-sm opacity-90">${esc(s)}</span></div>`).join('');

  const match = d => !q || `${d.name} ${d.contact?.name || ''} ${d.contact?.company || ''}`.toLowerCase().includes(q);
  $('#board').innerHTML = STAGES.map((st, i) => {
    const ds = deals.filter(d => d.stage === st && match(d));
    return `<div data-stage="${st}" class="stage rounded-xl p-2.5 min-h-[320px] border-2 border-transparent ${st === 'Won' ? 'bg-brand-mist' : 'bg-slate-50'}">
      <div class="flex justify-between items-baseline px-1 pb-2 font-semibold"><span>${st}</span><small class="text-slate-500 font-medium">${ds.length} · ${short(sum(ds))}</small></div>
      ${ds.map(d => { const late = d.due && d.due < t && i < 4; return `
        <article draggable="true" data-id="${d.id}" tabindex="0" class="deal bg-white border border-slate-200 rounded-lg p-3 mb-2 cursor-grab shadow-sm hover:-translate-y-0.5 transition">
          <h3 class="font-semibold text-[15px]">${esc(d.name)}</h3>
          <div class="flex justify-between gap-2 text-xs text-slate-500"><span>${esc(d.contact?.company || 'No contact')}</span><span class="font-semibold text-slate-900">${money(d.value)}</span></div>
          ${d.due && i < 4 ? `<div class="text-xs mt-1 ${late ? 'text-red-600' : 'text-slate-500'}">${late ? 'Overdue' : 'Due'} ${esc(d.due)}</div>` : ''}
          <div class="flex gap-1.5 mt-2">${i > 0 ? `<button data-mv="-1" aria-label="Move back" class="flex-1 h-8 rounded border border-slate-200 text-sm">←</button>` : ''}${i < 4 ? `<button data-mv="1" aria-label="Move forward" class="flex-1 h-8 rounded border border-slate-200 text-sm">→</button>` : ''}</div>
        </article>`; }).join('') || '<p class="text-sm text-slate-400 px-1 py-3">No deals</p>'}
    </div>`;
  }).join('');

  const cs = contacts.filter(c => !q || `${c.name} ${c.company} ${c.email}`.toLowerCase().includes(q));
  $('#contacts').innerHTML = cs.map(c => `<tr class="border-b border-slate-100">
    <td class="py-2 pr-2">${esc(c.name)}</td><td class="pr-2">${esc(c.company)}</td><td class="pr-2">${esc(c.email)}</td>
    <td class="text-right">${open.filter(d => d.contact?.id === c.id).length}</td>
    <td class="text-right"><button data-del-contact="${c.id}" class="text-slate-400 hover:text-red-600 px-2" aria-label="Delete contact">✕</button></td></tr>`).join('')
    || '<tr><td colspan="5" class="py-3 text-slate-400">No contacts match</td></tr>';
  $('#activity').innerHTML = activity.map(a => `<li class="py-2 text-sm"><time class="block text-xs text-slate-500">${esc(new Date(a.createdAt).toLocaleString())}</time>${esc(a.text)}</li>`).join('')
    || '<li class="py-2 text-slate-400">Nothing logged yet</li>';
}

// Deal dialog
function openDeal(d) {
  editing = d || null;
  const f = $('#dealForm');
  $('#dealTitle').textContent = d ? 'Edit deal' : 'New deal';
  $('#dealDelete').classList.toggle('hidden', !d);
  f.contact.innerHTML = '<option value="">No contact</option>' + contacts.map(c => `<option value="${c.id}">${esc(c.name)} · ${esc(c.company)}</option>`).join('');
  f.stage.innerHTML = STAGES.map(s => `<option>${s}</option>`).join('');
  f.name.value = d?.name || ''; f.contact.value = d?.contact?.id || ''; f.value.value = d?.value ?? '';
  f.stage.value = d?.stage || 'Lead'; f.due.value = d?.due || ''; f.notes.value = d?.notes || '';
  $('#dealDlg').showModal();
}
$('#dealForm').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target, body = { name: f.name.value, contact: f.contact.value || null, value: +f.value.value, stage: f.stage.value, due: f.due.value, notes: f.notes.value };
  $('#dealDlg').close();
  run(() => editing ? api('/deals/' + editing.id, { method: 'PUT', body }) : api('/deals', { method: 'POST', body }), editing ? 'Deal updated' : 'Deal added');
});
$('#dealDelete').onclick = () => { const id = editing.id; $('#dealDlg').close(); run(() => api('/deals/' + id, { method: 'DELETE' }), 'Deal deleted'); };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('#addDeal').onclick = () => openDeal();
$('#addContact').onclick = () => { $('#contactForm').reset(); $('#contactDlg').showModal(); };
$('#contactForm').addEventListener('submit', e => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target));
  $('#contactDlg').close();
  run(() => api('/contacts', { method: 'POST', body }), 'Contact added');
});
$('#contacts').onclick = e => { const id = e.target.closest('[data-del-contact]')?.dataset.delContact; if (id) run(() => api('/contacts/' + id, { method: 'DELETE' }), 'Contact deleted'); };
$('#logForm').addEventListener('submit', e => {
  e.preventDefault(); const text = $('#logText').value.trim(); if (!text) return;
  $('#logText').value = ''; run(() => api('/activities', { method: 'POST', body: { text } }), 'Activity logged');
});
$('#q').oninput = render;

// Board: click, keyboard, drag and drop
const moveDeal = (d, stage) => d && stage && d.stage !== stage && run(() => api('/deals/' + d.id, { method: 'PUT', body: { stage } }), `Moved to ${stage}`);
const board = $('#board'), byId = id => deals.find(d => d.id === id);
board.onclick = e => {
  const card = e.target.closest('.deal'); if (!card) return;
  const d = byId(card.dataset.id), mv = e.target.closest('[data-mv]');
  mv ? moveDeal(d, STAGES[STAGES.indexOf(d.stage) + +mv.dataset.mv]) : openDeal(d);
};
board.onkeydown = e => { const c = e.target.closest('.deal'); if (c && e.key === 'Enter') openDeal(byId(c.dataset.id)); };
board.ondragstart = e => { const c = e.target.closest('.deal'); if (c) { e.dataTransfer.setData('text/plain', c.dataset.id); c.classList.add('opacity-40'); } };
board.ondragend = e => e.target.closest?.('.deal')?.classList.remove('opacity-40');
board.ondragover = e => { const s = e.target.closest('.stage'); if (s) { e.preventDefault(); s.classList.add('!border-brand'); } };
board.ondragleave = e => { const s = e.target.closest('.stage'); if (s && !s.contains(e.relatedTarget)) s.classList.remove('!border-brand'); };
board.ondrop = e => { const s = e.target.closest('.stage'); if (!s) return; e.preventDefault(); s.classList.remove('!border-brand'); moveDeal(byId(e.dataTransfer.getData('text/plain')), s.dataset.stage); };

// AI assistant chat (streams plain text from /api/chat)
const chat = [];
const SUGGEST = ['Which deals need attention this week?', 'Summarise the pipeline', 'Draft a follow-up email for the Clinic scheduling suite deal'];
function bubble(role, text) {
  const el = document.createElement('div');
  el.className = role === 'user' ? 'ml-8 bg-brand text-white rounded-xl rounded-br-sm px-3 py-2 whitespace-pre-wrap' : 'mr-8 bg-slate-100 rounded-xl rounded-bl-sm px-3 py-2 whitespace-pre-wrap';
  el.textContent = text; $('#chatLog').append(el); $('#chatLog').scrollTop = 1e9; return el;
}
async function ask(text) {
  chat.push({ role: 'user', content: text }); bubble('user', text);
  $('#chatSuggest').innerHTML = '';
  const out = bubble('assistant', '…'); let reply = '';
  try {
    const res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: chat }) });
    const reader = res.body.getReader(), dec = new TextDecoder();
    for (;;) { const { done, value } = await reader.read(); if (done) break; reply += dec.decode(value, { stream: true }); out.textContent = reply; $('#chatLog').scrollTop = 1e9; }
  } catch { reply = reply || 'Could not reach the assistant.'; out.textContent = reply; }
  chat.push({ role: 'assistant', content: reply.trim() || '(no answer)' });
}
$('#chatSuggest').innerHTML = SUGGEST.map(s => `<button type="button" class="rounded-full border border-slate-200 px-3 py-1 hover:bg-slate-50">${esc(s)}</button>`).join('');
$('#chatSuggest').onclick = e => { if (e.target.tagName === 'BUTTON') ask(e.target.textContent); };
$('#chatForm').addEventListener('submit', e => { e.preventDefault(); const v = $('#chatInput').value.trim(); if (v) { $('#chatInput').value = ''; ask(v); } });
$('#chatOpen').onclick = () => { $('#chat').classList.replace('hidden', 'flex'); $('#chatOpen').classList.add('hidden'); $('#chatInput').focus(); };
$('#chatClose').onclick = () => { $('#chat').classList.replace('flex', 'hidden'); $('#chatOpen').classList.remove('hidden'); };

api('/meta').then(m => { STAGES = m.stages; return load(); }).catch(e => toast('Error: ' + e.message));
