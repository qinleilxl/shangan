import assert from 'node:assert/strict'

export async function checkMethods(catalogue, start, update, resume, example) {
  const sources = new Map([['总表', [1, 150]], ['补充篇', [151, 168]], ['专项篇', [1, 170]]])
  const essentials = catalogue.filter(m => m.essential).sort((a, b) => a.essential.order - b.essential.order)
  assert.deepEqual(essentials.map(m => m.essential.order), Array.from({length:15}, (_, i) => i + 1))
  assert.equal(new Set(essentials.map(m => m.topic)).size, 5)
  assert(essentials.every(m => m.essential.tip && m.questions.length >= 2))
  assert.equal(catalogue.filter(m => m.chapter === '图形推理').length, 30)
  const references = catalogue.flatMap((m) => m.refs)
  for (const [series, [first, last]] of sources) {
    const actual = references.filter((r) => r.series === series)
    assert(actual.every((r) => r.name))
    assert.deepEqual(actual.map((r) => r.number).sort((a, b) => a - b),
      Array.from({ length: last - first + 1 }, (_, i) => first + i), series)
  }
  assert.equal(new Set(catalogue.map((m) => m.id)).size, catalogue.length)
  assert.equal(new Set(catalogue.map((m) => m.priority).filter(Boolean)).size, 30)
  assert(catalogue.some((m) => m.title === '考场速解决策树'))
  for (const lesson of catalogue) {
    assert(lesson.questions.length >= 2 && lesson.steps.length && lesson.cue, lesson.id)
    const worked = await example(lesson.id)
    if (lesson.chapter === '图形推理') {
      assert(lesson.questions.some(q => q.id === worked.question.id), lesson.id)
      assert.equal(worked.stages.length, 3)
      for (const { figure } of worked.stages) {
        assert(worked.question.stem.includes(figure.src), lesson.id)
        assert(figure.regions.length + figure.points.length + figure.lines.length > 0)
        const [x,y,w,h] = figure.crop
        assert(w > 0 && h > 0 && x >= 0 && y >= 0 && x+w <= figure.width+1 && y+h <= figure.height+1)
      }
    } else assert.equal(worked.question.id, lesson.questions[0].id)
    assert(worked.question.stem && worked.question.answer && (worked.evidence || worked.application), lesson.id)
    assert(worked.cue && worked.stages.length && worked.stages.every(stage => stage.title && stage.html && stage.focus.length), lesson.id)
    assert(worked.question.focus.analysis.length, lesson.id)
    for (const signal of worked.signals) {
      const source = signal.label === '题干' ? worked.question.stem : worked.question.material
      assert.equal(source.slice(...signal.range), signal.text)
    }
    const run = await start(lesson.id)
    assert.equal(run.method, lesson.id)
    assert.equal(run.minutes, 0)
    assert.deepEqual(run.ids, lesson.questions.map((q) => q.id))
    assert.equal(new Set(run.questions.map((q) => q.qid)).size, run.questions.length, lesson.id)
    for (const [pos, ref] of lesson.questions.entries()) {
      assert.deepEqual(Object.keys(ref).sort(), ['id', 'originalNum', 'title'])
      const q = run.questions[pos]
      assert(!/模拟|预测/.test(ref.title) && /试|选调|真题|行测/.test(ref.title), ref.title)
      assert.equal(ref.title, q.title)
      assert.equal(ref.originalNum, q.originalNum)
      assert(!q.guide && !q.analysis && !q.answer && !q.focus)
      const { question } = await update({ id: run.id, pos, choice: 'A', base: '', lock: true })
      assert(question.guide.steps[0].startsWith('本题用「' + lesson.title + '」'))
      assert(question.guide.evidence || question.guide.steps[0] !== '本题用「' + lesson.title + '」。' + lesson.steps[0], lesson.id + '/' + ref.id)
      assert(question.analysis && question.answer)
      assert(question.focus.analysis.length && question.guide.focus.steps.every(ranges => ranges.length), ref.id)
      if (pos === 0) {
        const restored = await resume(run.id)
        assert.deepEqual(restored.questions[pos].guide, question.guide)
        assert(!restored.questions[1].guide)
      }
    }
  }
  const lesson = catalogue.find(m => m.id === 'g20')
  const [first, second] = lesson.questions
  const open = question => start(lesson.id, { quick: true, question })
  const run = await open(second.id)
  assert.equal(run.pos, 1)
  await update({ id: run.id, pos: 1, choice: 'A', base: '', lock: true })
  const next = await open(first.id)
  assert.equal(next.id, run.id)
  assert.equal(next.pos, 0)
  assert.equal(next.ended, null)
  assert(next.questions[1].answer)
  await update({ id: run.id, pos: 0, choice: 'B', base: '', lock: true })
  const done = await resume(run.id)
  assert(done.ended && done.questions.every(q => q.answer))
}
