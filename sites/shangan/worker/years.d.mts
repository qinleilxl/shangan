type Dated = { year: number }
export function byYear(papers: Dated[]): string[]
export function yearOptions(papers: Dated[]): string[]
export function toggleYear(value: string, option: string): string
export function yearMatcher(selected: string, latest: number): (year: number) => boolean
export function matchesYear(year: number, selected: string, latest: number): boolean
