import { useRef } from 'react'

type Item = { id: string; title: string; material: string; materialId?: string; topic: string }

// The reading position lives above the per-question ink document. Don't count
// unrelated appearances of this material elsewhere on the answer sheet.
export function useReading(questions: Item[], pos: number) {
  const { material, materialId, title, id } = questions[pos]
  const scroll = useRef({ key: '', top: 0, left: 0 })
  const same = (q: Item) =>
    q.title === title && (materialId && q.materialId ? q.materialId === materialId : q.material === material)
  let start = pos,
    end = pos
  if (material) {
    while (start > 0 && same(questions[start - 1])) start--
    while (end + 1 < questions.length && same(questions[end + 1])) end++
  }
  const split = !!material && questions.slice(start, end + 1).some((q) => q.topic === '资料分析')
  return {
    split,
    id,
    material,
    scroll,
    key: questions[start].id,
    current: pos - start + 1,
    total: end - start + 1,
  }
}
