import base from './bank-credits.json' with { type: 'json' }
import additional from './xingce-2027-credits.json' with { type: 'json' }
import essays from './shenlun-2027-credits.json' with { type: 'json' }

export function creditsFor(papers) {
  const sources = [...base.sources]
  if (papers.some((p) => p.id.startsWith('xc27-'))) sources.push(...additional)
  if (papers.some((p) => p.id.startsWith('sl27-'))) sources.push(...essays)
  return { ...base, sources }
}
