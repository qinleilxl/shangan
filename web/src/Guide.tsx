import { ChevronDown, Lightbulb } from './Icons'
import { Rich, MarkedText, type FocusRanges } from './shared'
import './guide.css'

export type GuideData = {
  focus?: { steps: FocusRanges[]; evidence: FocusRanges; mistake: FocusRanges }
  conditional: boolean
  steps?: string[]
  evidence?: string
  mistake?: string
  terms: [string, string][]
}

function SimpleLogic() {
  return (
    <section className="logic-basics" aria-label="条件推理举例">
      <h4>“肯后”“否前”是什么意思？</h4>
      <p>
        用一句话来试试。“如果是猫，那么一定是动物”，可以写成 <b>猫 → 动物</b>。
      </p>
      <p>箭头左边的“是猫”叫前件，右边的“是动物”叫后件。“肯”就是肯定这句话，“否”就是否定这句话。</p>
      <dl className="logic-cases">
        <div>
          <dt>肯前</dt>
          <dd>
            知道它是猫，<b>就能确定</b>它是动物。这叫“肯前必肯后”。
          </dd>
        </div>
        <div>
          <dt>否后</dt>
          <dd>
            知道它不是动物，<b>就能确定</b>它不是猫。这叫“否后必否前”。
          </dd>
        </div>
        <div>
          <dt>肯后</dt>
          <dd>
            肯定后件。知道它是动物，<b>不能确定</b>它是猫。它也可能是狗。
          </dd>
        </div>
        <div>
          <dt>否前</dt>
          <dd>
            否定前件。知道它不是猫，<b>不能确定</b>它是不是动物。它可能是狗，也可能是石头。
          </dd>
        </div>
      </dl>
      <p className="logic-recap">看到“无法推出”，可以读成“光凭这条线索还不能确定”。结论仍有可能是真的。</p>
    </section>
  )
}

export function Guide({ guide, choice }: { guide: GuideData; choice: string }) {
  const { steps, mistake, conditional, terms } = guide
  const limit = conditional ? 0 : 2
  function definitions(items: GuideData['terms']) {
    return (
      <dl className="plain-terms">
        {items.map(([name, tip]) => (
          <div key={name}>
            <dt><mark>{name}</mark></dt>
            <dd>{tip}</dd>
          </div>
        ))}
      </dl>
    )
  }
  return (
    <>
      <details className="plain-guide" open>
        <summary>
          <Lightbulb size={18} aria-hidden="true" />
          {steps ? '白话解析' : conditional ? '先看懂推理口诀' : '用白话看术语'}
          <ChevronDown size={17} aria-hidden="true" />
        </summary>
        <div className="plain-body">
          {steps && (
            <ol>
              {steps.map((step, i) => (
                <li key={step}><MarkedText text={step} focus={guide.focus?.steps[i]} /></li>
              ))}
            </ol>
          )}
          {guide.evidence && <Rich text={guide.evidence} focus={guide.focus?.evidence} />}
          {mistake && (
            <p className="choice-hint">
              <b>你选的 {choice} 项</b>
              <MarkedText text={mistake} focus={guide.focus?.mistake} />
            </p>
          )}
          {conditional && <SimpleLogic />}
          {limit > 0 && terms.length > 0 && definitions(terms.slice(0, limit))}
          {terms.length > limit && (
            <details className="more-terms">
              <summary>
                再看
                {terms
                  .slice(limit)
                  .map(([name]) => '“' + name + '”')
                  .slice(0, 2)
                  .join('、')}
                {terms.length - limit > 2 ? '等术语' : ''}
              </summary>
              {definitions(terms.slice(limit))}
            </details>
          )}
        </div>
      </details>
      <h4 className="original-label">原题解析</h4>
    </>
  )
}
