// UTF-16 source offsets keep formulas, original punctuation and the bank's HTML intact.
export function focusRanges(source, answer = '', limit = 3) {
  if (!source) return []
  const candidates = []
  const images = []
  let paragraph = 0
  for (const token of source.matchAll(/<[^>]*>|[^<]+|</g)) {
    const value = token[0]
    if (value.startsWith('<')) {
      if (/^<(?:p|br|li|tr)\b/i.test(value)) paragraph++
      if (/^<img\b/i.test(value)) images.push([token.index, token.index + value.length])
      continue
    }
    for (const sentence of value.matchAll(/[^。！？；\n]+[。！？；]?/g)) {
      const line = sentence[0].trim()
      if (!line || /^(?:&nbsp;|[\s。、，：；·])+$/.test(line)) continue
      const index = token.index + sentence.index + sentence[0].indexOf(line)
      const pieces = line.length > 90 ? [...line.matchAll(/[^，,]+[，,]?/g)] : [{0:line,index:0}]
      for (const item of pieces) {
        const text = item[0]
        if (!text.trim()) continue
        let score = 0
        if (/因此|所以|可知|说明|得到|意味着|则有|可得|才能|只有|关键|表明/.test(text)) score += 4
        if (/\d.*[×÷≈＝=％%]|逆否|矛盾|必要条件|转折|主体|总量|增速|基期|对策|措施|机制|完善|建立/.test(text)) score += 3
        if (/^(?:[一二三四五六七八九十]+[、是.]|[（(][一二三四五六七八九十\d]+[）)]|[1-9][、.．])/.test(text)) score += 4
        if (answer && /^[A-H]+$/.test(answer) && [...answer].some(letter => text.includes(letter + '项'))) score += 2
        if (/^(?:故|所以|因此)?(?:本题)?(?:正确答案|答案)[为是选]?\s*[A-H]+[项。.]?$/.test(text)) score -= 10
        if (/非官方|仅供参考|来源[：:]|网友回忆|第一步[：:]分析题干/.test(text) || text.length < 7) score -= 5
        if (/(?:排除|不选)[。；]?$/.test(text)) score--
        if (text.length > 110) score -= 3
        candidates.push({at:index + item.index, end:index + item.index + text.length, score, paragraph})
      }
    }
  }
  candidates.sort((a,b) => b.score - a.score || a.at - b.at)
  const selected = []
  const seen = new Set()
  const count = Math.min(limit, Math.max(1, Math.ceil(candidates.length / 4)))
  for (const c of candidates) {
    if (seen.has(c.paragraph)) continue
    selected.push(c); seen.add(c.paragraph)
    if (selected.length === count) break
  }
  for (const c of candidates) {
    if (selected.length >= count) break
    if (!selected.includes(c)) selected.push(c)
  }
  if (!selected.length) return images.slice(0, 1)
  const ranges = selected.map(c => [c.at, c.end])
  // A formula immediately following a marked clause belongs to that same calculation.
  for (const image of images) {
    if (ranges.some(([a,b]) => b === image[0] || a === image[1])) ranges.push(image)
  }
  return ranges.sort((a,b) => a[0] - b[0])
}

export function questionFocus(q) {
  return {
    analysis: focusRanges(q.analysis, q.answer),
    reference: q.kind === 'essay' ? focusRanges(q.answer, '', 5) : [],
  }
}
