const spans = new Map([
  ['近三年', 3],
  ['近五年', 5],
])

export const byYear = (papers) => [...new Set(papers.map((p) => p.year))].sort((a, b) => b - a).map(String)

export const yearOptions = (papers) => [...spans.keys(), ...byYear(papers)]

// A preset or a comma-separated list travels unchanged in both the query
// string and the start request. Keep the same cache key for any click order.
export function toggleYear(value, option) {
  if (!option || spans.has(option)) return option
  const years = new Set(!value || spans.has(value) ? [] : value.split(','))
  if (!years.delete(option)) years.add(option)
  return [...years].sort((a, b) => Number(b) - Number(a)).join(',')
}

// Use consecutive calendar years even when the collection has gaps.
export function yearMatcher(selected, latest) {
  if (!selected) return () => true
  const span = spans.get(selected)
  if (span) return year => year <= latest && year > latest - span
  const years = new Set(String(selected).split(',').map(Number))
  return year => years.has(year)
}

export function matchesYear(year, selected, latest) {
  return yearMatcher(selected, latest)(year)
}
