const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Math.round(n).toLocaleString('en-US');
const short = n => n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'k' : money(n);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const P = { Lead: .1, Qualified: .25, Proposal: .5, Negotiation: .75, Won: 1, Lost: 0 };

let STAGES = [], deals = [], contacts = [], activity = [], users = [], me = null, editing = null;
const isAdmin = () => me?.role === 'admin';

async function api(path, opts = {}) {
  const res = await fetch('/api' + path, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body && JSON.stringify(opts.body) });
  if (res.status === 401) { location.href = '/login.html'; throw new Error('Please log in'); }
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || res.statusText); }
  return res.status === 204 ? null : res.json();
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 3000); }
async function load() {
  [deals, contacts, activity, users] = await Promise.all([api('/deals'), api('/contacts'), api('/activities'), api('/users')]);
  render();
  if (location.hash === '#analytics') renderAnalytics();
  if (location.hash === '#team') renderTeam();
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
          <div class="flex justify-between gap-2 text-xs text-slate-500"><span>${esc(d.contact?.company || 'No contact')}${isAdmin() && d.owner ? ' · ' + esc(d.owner.name.split(' ')[0]) : ''}</span><span class="font-semibold text-slate-900">${money(d.value)}</span></div>
          ${d.due && i < 4 ? `<div class="text-xs mt-1 ${late ? 'text-red-600' : 'text-slate-500'}">${late ? 'Overdue' : 'Due'} ${esc(d.due)}</div>` : ''}
          <div class="flex gap-1.5 mt-2">${i > 0 ? `<button data-mv="-1" aria-label="Move back" class="flex-1 h-8 rounded border border-slate-200 text-sm">←</button>` : ''}${i < 4 ? `<button data-mv="1" aria-label="Move forward" class="flex-1 h-8 rounded border border-slate-200 text-sm">→</button>` : ''}</div>
        </article>`; }).join('') || '<p class="text-sm text-slate-400 px-1 py-3">No deals</p>'}
    </div>`;
  }).join('');

  const cs = contacts.filter(c => !q || `${c.name} ${c.company} ${c.email}`.toLowerCase().includes(q));
  $('#contacts').innerHTML = cs.map(c => `<tr class="border-b border-slate-100">
    <td class="py-2 pr-2">${esc(c.name)}</td><td class="pr-2">${esc(c.company)}</td><td class="pr-2">${esc(c.email)}</td>
    <td class="text-right">${open.filter(d => d.contact?.id === c.id).length}</td>
    <td class="text-right">${isAdmin() ? `<button data-del-contact="${c.id}" class="text-slate-400 hover:text-red-600 px-2" aria-label="Delete contact">✕</button>` : ''}</td></tr>`).join('')
    || '<tr><td colspan="5" class="py-3 text-slate-400">No contacts match</td></tr>';
  $('#activity').innerHTML = activity.map(a => `<li class="py-2 text-sm"><time class="block text-xs text-slate-500">${esc(new Date(a.createdAt).toLocaleString())}${a.user ? ' · ' + esc(a.user.name) : ''}</time>${esc(a.text)}</li>`).join('')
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
  f.owner.innerHTML = users.filter(u => u.active).map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('');
  f.owner.value = d?.owner?.id || me.id;
  f.name.value = d?.name || ''; f.contact.value = d?.contact?.id || ''; f.value.value = d?.value ?? '';
  f.stage.value = d?.stage || 'Lead'; f.due.value = d?.due || ''; f.notes.value = d?.notes || '';
  $('#dealDlg').showModal();
}
$('#dealForm').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target, body = { name: f.name.value, contact: f.contact.value || null, value: +f.value.value, stage: f.stage.value, due: f.due.value, notes: f.notes.value };
  if (isAdmin()) body.owner = f.owner.value;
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

// ---- Analytics ----
let revChart;
async function renderAnalytics() {
  const a = await api('/analytics');
  $('#anTitle').textContent = isAdmin() ? 'Team analytics' : 'My analytics';
  const total = a.months.reduce((s, m) => s + m.revenue, 0);
  $('#anSub').textContent = `${short(total)} won in the last 12 months across ${a.months.reduce((s, m) => s + m.deals, 0)} deals.`;
  const labels = a.months.map(m => new Date(m.month + '-15').toLocaleDateString('en-US', { month: 'short', year: '2-digit' }));
  $('#revTable').innerHTML = a.months.map((m, i) => `<tr><td class="pr-6 py-0.5">${esc(labels[i])}</td><td class="text-right">${money(m.revenue)}</td><td class="pl-4 text-slate-500">${m.deals} deals</td></tr>`).join('');
  if (window.Chart) {
    revChart?.destroy();
    revChart = new Chart($('#revChart'), {
      type: 'bar',
      data: { labels, datasets: [{ label: 'Won revenue', data: a.months.map(m => m.revenue), backgroundColor: '#00a862', hoverBackgroundColor: '#008a50', borderRadius: { topLeft: 4, topRight: 4 }, borderSkipped: 'bottom', maxBarThickness: 36 }] },
      options: {
        maintainAspectRatio: false, animation: { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400 },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${money(c.parsed.y)} · ${a.months[c.dataIndex].deals} deals` } } },
        scales: { x: { grid: { display: false } }, y: { border: { display: false }, grid: { color: '#eef0f2' }, ticks: { callback: v => short(v) } } },
      },
    });
  }
  const maxV = Math.max(1, ...a.stages.map(s => s.value));
  $('#funnel').innerHTML = a.stages.map(s => `<div class="grid grid-cols-[110px_1fr_auto] items-center gap-3 text-sm" title="${s.count} deals">
    <span class="font-medium">${s.stage}</span>
    <span class="h-6 bg-slate-100 rounded"><span class="block h-full rounded ${s.stage === 'Lost' ? 'bg-slate-400' : 'bg-brand'}" style="width:${(100 * s.value / maxV).toFixed(1)}%"></span></span>
    <span class="text-right whitespace-nowrap tabular-nums">${short(s.value)} <span class="text-slate-500">· ${s.count}</span></span></div>`).join('');
  const maxW = Math.max(1, ...a.reps.map(r => r.won));
  $('#reps').innerHTML = a.reps.map(r => `<tr class="border-b border-slate-100"><td class="py-2 pr-3 whitespace-nowrap">${esc(r.name)}</td>
    <td class="pr-3 w-1/2"><div class="flex items-center gap-2"><span class="h-3 rounded bg-brand" style="width:${(100 * r.won / maxW).toFixed(1)}%"></span><span class="tabular-nums whitespace-nowrap">${short(r.won)}</span></div></td>
    <td class="text-right tabular-nums">${short(r.open)}</td><td class="text-right tabular-nums">${r.winRate == null ? '–' : r.winRate + '%'}</td></tr>`).join('') || '<tr><td class="py-2 text-slate-400" colspan="4">No deals yet</td></tr>';
}

// ---- Team (admin) ----
function renderTeam() {
  $('#users').innerHTML = users.map(u => `<tr class="border-b border-slate-100" data-user="${u.id}">
    <td class="py-2 pr-3">${esc(u.name)}${u.id === me.id ? ' <span class="text-slate-400">(you)</span>' : ''}</td><td class="pr-3">${esc(u.email)}</td>
    <td class="pr-3"><select data-role class="h-9 rounded border border-slate-200 px-2" ${u.id === me.id ? 'disabled' : ''}><option value="sales" ${u.role === 'sales' ? 'selected' : ''}>Sales</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option></select></td>
    <td class="pr-3">${u.active ? 'Active' : '<span class="text-slate-400">Deactivated</span>'}</td>
    <td class="text-right">${u.id === me.id ? '' : `<button data-toggle class="h-9 px-3 rounded border border-slate-200">${u.active ? 'Deactivate' : 'Reactivate'}</button>`}</td></tr>`).join('');
}
$('#users').onchange = e => { const id = e.target.closest('[data-user]')?.dataset.user; if (e.target.matches('[data-role]')) run(() => api('/users/' + id, { method: 'PUT', body: { role: e.target.value } }), 'Role updated'); };
$('#users').onclick = e => { if (!e.target.matches('[data-toggle]')) return; const id = e.target.closest('[data-user]').dataset.user, u = users.find(x => x.id === id); run(() => api('/users/' + id, { method: 'PUT', body: { active: !u.active } }), u.active ? 'User deactivated' : 'User reactivated'); };
$('#userForm').addEventListener('submit', e => { e.preventDefault(); const body = Object.fromEntries(new FormData(e.target)); run(async () => { await api('/users', { method: 'POST', body }); e.target.reset(); }, 'User added'); });

// ---- Tabs (hash routes) ----
function route() {
  let tab = (location.hash || '#pipeline').slice(1);
  if (!['pipeline', 'analytics', 'team'].includes(tab) || (tab === 'team' && !isAdmin())) tab = 'pipeline';
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('hidden', v.id !== 'view-' + tab));
  document.querySelectorAll('.tab').forEach(t => { const on = t.dataset.tab === tab; t.classList.toggle('bg-slate-100', on); t.setAttribute('aria-current', on ? 'page' : 'false'); });
  if (tab === 'analytics') renderAnalytics().catch(e => toast('Error: ' + e.message));
  if (tab === 'team') renderTeam();
}
addEventListener('hashchange', route);
$('#logout').onclick = async () => { await fetch('/api/auth/logout', { method: 'POST' }); location.href = '/login.html'; };

// ---- AI assistant (tool use with approval) ----
let convId = null, busy = false;
const SUGGEST = ['Which deals need attention this week?', 'Summarise my pipeline', 'Move the Clinic scheduling suite deal to Won', 'Draft a follow-up email for the POS integration deal'];
function bubble(role, text) {
  const el = document.createElement('div');
  el.className = role === 'user' ? 'ml-8 bg-brand text-white rounded-xl rounded-br-sm px-3 py-2 whitespace-pre-wrap' : 'mr-8 bg-slate-100 rounded-xl rounded-bl-sm px-3 py-2 whitespace-pre-wrap';
  el.textContent = text; $('#chatLog').append(el); $('#chatLog').scrollTop = 1e9; return el;
}
function showSuggest() {
  $('#chatSuggest').innerHTML = SUGGEST.map(s => `<button type="button" class="rounded-full border border-slate-200 px-3 py-1 hover:bg-slate-50">${esc(s)}</button>`).join('');
}
async function send(path, body, label) {
  if (busy) return; busy = true;
  const wait = bubble('assistant', label);
  try {
    const r = await api(path, { method: 'POST', body: { conversationId: convId, ...body } });
    convId = r.conversationId;
    wait.textContent = r.reply?.trim() || (r.pending ? 'I need your approval for this:' : 'Done.');
    if (r.pending) approval(r.pending);
    if (r.changed) load();
  } catch (e) { wait.textContent = e.message; }
  finally { busy = false; }
}
function approval(actions) {
  const card = document.createElement('div');
  card.className = 'mr-8 border-2 border-brand rounded-xl p-3 bg-white';
  card.innerHTML = `<p class="font-semibold mb-1">Approve ${actions.length > 1 ? 'these changes' : 'this change'}?</p><ul class="list-disc pl-5 mb-3">${actions.map(a => `<li>${esc(a)}</li>`).join('')}</ul>
    <div class="flex gap-2"><button data-ok class="h-10 px-4 rounded-lg bg-brand text-white font-semibold">Approve</button><button data-no class="h-10 px-4 rounded-lg border border-slate-200 font-semibold">Cancel</button></div>`;
  card.onclick = e => {
    const ok = e.target.matches('[data-ok]'); if (!ok && !e.target.matches('[data-no]')) return;
    card.querySelector('div').outerHTML = `<p class="text-sm ${ok ? 'text-brand-dark' : 'text-slate-500'}">${ok ? 'Approved' : 'Cancelled'}</p>`;
    send('/chat/decide', { approve: ok }, ok ? 'Applying…' : '…');
  };
  $('#chatLog').append(card); $('#chatLog').scrollTop = 1e9;
}
function ask(text) { $('#chatSuggest').innerHTML = ''; bubble('user', text); send('/chat', { message: text }, 'Thinking…'); }
showSuggest();
$('#chatSuggest').onclick = e => { if (e.target.tagName === 'BUTTON') ask(e.target.textContent); };
$('#chatForm').addEventListener('submit', e => { e.preventDefault(); const v = $('#chatInput').value.trim(); if (v && !busy) { $('#chatInput').value = ''; ask(v); } });
$('#chatReset').onclick = () => { convId = null; $('#chatLog').innerHTML = ''; showSuggest(); };
$('#chatOpen').onclick = () => { $('#chat').classList.replace('hidden', 'flex'); $('#chatOpen').classList.add('hidden'); $('#chatInput').focus(); };
$('#chatClose').onclick = () => { $('#chat').classList.replace('flex', 'hidden'); $('#chatOpen').classList.remove('hidden'); };

// ---- start ----
(async () => {
  try {
    me = await api('/me');
    $('#me').textContent = `${me.name} · ${me.role === 'admin' ? 'Admin' : 'Sales'}`;
    document.querySelectorAll('[data-admin]').forEach(el => el.classList.toggle('hidden', !isAdmin()));
    STAGES = (await api('/meta')).stages;
    await load();
    route();
  } catch (e) { toast('Error: ' + e.message); }
})();
