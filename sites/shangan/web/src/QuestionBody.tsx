import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { useReading } from './useReading'
import './questionBody.css'

export function QuestionBody({
  reading,
  passage,
  children,
}: {
  reading: ReturnType<typeof useReading>
  passage: ReactNode
  children: ReactNode
}) {
  const { split, material, id, key, scroll, current, total } = reading
  const pane = useRef<HTMLDivElement>(null)
  function restore() {
    if (pane.current && scroll.current.key === key) {
      pane.current.scrollTop = scroll.current.top
      pane.current.scrollLeft = scroll.current.left
    }
  }
  useLayoutEffect(() => {
    if (scroll.current.key !== key) scroll.current = { key, top: 0, left: 0 }
    restore()
  }, [key, id])

  if (!split)
    return (
      <>
        {material && (
          <details className="material" open key={id}>
            <summary>阅读材料</summary>
            {passage}
          </details>
        )}
        {children}
      </>
    )
  return (
    <div className="reading-split">
      <section className="material" key={key} aria-label="阅读材料">
        <div className="between">
          <strong>阅读材料</strong>
          <small>
            本篇第 {current} / {total} 题
          </small>
        </div>
        <div
          className="reading-scroll"
          tabIndex={0}
          ref={pane}
          onLoadCapture={restore}
          onScroll={({ currentTarget: el }) => {
            scroll.current = { key, top: el.scrollTop, left: el.scrollLeft }
          }}
        >
          {passage}
        </div>
      </section>
      <section className="question-scroll" key={id} aria-label="题目与作答" tabIndex={0}>
        {children}
      </section>
    </div>
  )
}
