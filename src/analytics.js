import { Deal, User, STAGES } from './db.js';
import { dealScope } from './auth.js';

export async function analytics(user) {
  const scope = dealScope(user);
  const since = new Date(); since.setMonth(since.getMonth() - 11, 1); since.setHours(0, 0, 0, 0);

  const [byMonth, byStage, byRep] = await Promise.all([
    Deal.aggregate([
      { $match: { ...scope, stage: 'Won', closedAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$closedAt' } }, revenue: { $sum: '$value' }, deals: { $sum: 1 } } },
    ]),
    Deal.aggregate([{ $match: scope }, { $group: { _id: '$stage', count: { $sum: 1 }, value: { $sum: '$value' } } }]),
    Deal.aggregate([
      { $match: scope },
      { $group: {
        _id: '$owner',
        won: { $sum: { $cond: [{ $eq: ['$stage', 'Won'] }, '$value', 0] } },
        wonCount: { $sum: { $cond: [{ $eq: ['$stage', 'Won'] }, 1, 0] } },
        lostCount: { $sum: { $cond: [{ $eq: ['$stage', 'Lost'] }, 1, 0] } },
        open: { $sum: { $cond: [{ $in: ['$stage', ['Won', 'Lost']] }, 0, '$value'] } },
      } },
      { $sort: { won: -1 } },
    ]),
  ]);

  // Fill all 12 months so the chart has no gaps.
  const months = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(since); d.setMonth(since.getMonth() + i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const m = byMonth.find(x => x._id === key);
    months.push({ month: key, revenue: m?.revenue || 0, deals: m?.deals || 0 });
  }
  const stages = STAGES.map(s => { const x = byStage.find(y => y._id === s); return { stage: s, count: x?.count || 0, value: x?.value || 0 }; });
  const users = await User.find({ _id: { $in: byRep.map(r => r._id) } }, 'name');
  const reps = byRep.map(r => ({
    name: users.find(u => u._id.equals(r._id))?.name || 'Unknown',
    won: r.won, open: r.open,
    winRate: r.wonCount + r.lostCount ? Math.round(100 * r.wonCount / (r.wonCount + r.lostCount)) : null,
  }));
  return { months, stages, reps };
}
