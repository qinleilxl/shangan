import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Modal } from '../../../sites/shangan/web/src/shared'
import { Undo2, Redo2, Trash2 } from '../../../sites/shangan/web/src/Icons'
import { Icon, setPaper, connected } from '../bridge'
import { AppearancePicker } from '../Appearance'
import { brush, paperColors, questionFormats, type Prefs, type Point, type Nib, type Rubber } from './model'
import type { Notebook } from './notebook'
import { Trace } from './Line'

const penColors = ['#215CE8', '#17253E', '#DC3C4A', '#169975', '#874FCC', '#F18339', '#000000', '#828891']
const markerColors = ['#FFD440', '#4FE871', '#F434CF', '#72C7FA', '#B59AF7', '#FF9956', '#19D2C3', '#F99AB7']
const names = {
  fountainPen: '钢笔',
  monoline: '圆珠笔',
  pencil: '铅笔',
  brush: '画笔',
  marker: '荧光笔',
  crayon: '蜡笔',
  precision: '精细橡皮擦',
  standard: '标准橡皮擦',
  stroke: '笔画橡皮擦',
}
const icons = {
  fountainPen: 'FountainPen',
  monoline: 'Ballpoint',
  pencil: 'Pencil',
  brush: 'Brush',
  marker: 'Highlighter',
  crayon: 'Crayon',
  precision: 'Eraser',
  standard: 'EraserFilled',
  stroke: 'StrokeEraser',
}
type Props = {
  book: Notebook
  p: Prefs
  update: (change: Partial<Prefs>) => void
  menu: string
  setMenu: (menu: string) => void
}
function swatchText(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
  return 0.3 * r + 0.59 * g + 0.11 * b > 0.58 * 255 ? 'black' : 'white'
}
function Switch({ label, value, on }: { label: string; value: boolean; on: (value: boolean) => void }) {
  return (
    <label className="toggle">
      {label}
      <input type="checkbox" role="switch" checked={value} onChange={(e) => on(e.target.checked)} />
    </label>
  )
}
function Slider({
  name,
  value,
  min = 0,
  max = 1,
  step = 0.01,
  label,
  on,
}: {
  name: string
  value: number
  min?: number
  max?: number
  step?: number
  label?: string
  on: (v: number) => void
}) {
  return (
    <label className="slider">
      <span>
        {name}
        <b>{label || Math.round(value * 100) + '%'}</b>
      </span>
      <input
        aria-label={name}
        type="range"
        style={{ '--progress': ((value - min) * 100) / (max - min) + '%' } as CSSProperties}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => on(+e.target.value)}
      />
    </label>
  )
}
function Segments({ children }: { children: ReactNode }) {
  return <div className="segments">{children}</div>
}

function Probe({ update }: Pick<Props, 'update'>) {
  const [seen, setSeen] = useState<string[]>([])
  useEffect(() => {
    const probe = document.querySelector<HTMLElement>('.probe')!
    const add = (actual: string) => setSeen((prev) => (prev.length === 2 ? [actual] : [...prev, actual]))
    const detect = (e: Event) => {
      const [type, value, x, y] = (e as CustomEvent<string>).detail.split(' ')
      if (type !== 'probe') return
      const hit = document.elementFromPoint(+x / devicePixelRatio, +y / devicePixelRatio)
      if (hit && probe.contains(hit))
        add(['未知触点', '手指', '手写笔', '鼠标', '笔尾橡皮'][+value] || '未知触点')
    }
    const down = (e: PointerEvent) => {
      if (!connected()) add(e.pointerType === 'pen' ? '手写笔' : e.pointerType === 'touch' ? '手指' : '鼠标')
    }
    setPaper('test')
    window.addEventListener('stylus', detect)
    probe.addEventListener('pointerdown', down)
    return () => {
      window.removeEventListener('stylus', detect)
      probe.removeEventListener('pointerdown', down)
      setPaper('off')
    }
  }, [])
  const passed = seen[0] === '手写笔' && seen[1] === '手指'
  return (
    <div>
      <div className="probe" role="group" aria-label="笔和手指识别检测">
        {seen.length === 0 ? '先用笔尖轻点这里' : seen.length === 1 ? '再用手指轻点这里' : '轻点重新检测'}
        <small>
          笔尖 → {seen[0] || '待检测'}　手指 → {seen[1] || '待检测'}
        </small>
      </div>
      {seen.length === 2 &&
        (passed ? (
          <p>已分别识别手写笔和手指。</p>
        ) : (
          <>
            <p>未识别出两个不同的触点。可开启兼容书写，用手掌按钮切换书写与点选。</p>
            <button className="outline" onClick={() => update({ finger: true, enabled: true })}>
              开启兼容书写
            </button>
          </>
        ))}
    </div>
  )
}

export function Toolbar({ book, p, update, menu, setMenu }: Props) {
  const [space, setSpace] = useState(window.innerWidth)
  useEffect(() => {
    const measure = () => setSpace(window.innerWidth)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  const b = brush(p),
    nib = p[p.previous],
    s = p.style[nib],
    mark = p.previous === 'marker',
    erase = p.enabled && p.tool === 'eraser'
  const size = p.diameters[p.diameterSlot]
  const colors = mark ? markerColors : penColors
  const visible = colors.slice(0, Math.max(1, Math.floor((space - (p.finger ? 568 : 524)) / 44)))
  if (!visible.includes(b.color)) visible[visible.length - 1] = b.color
  const patch = (part: Partial<typeof s>) => update({ style: { ...p.style, [nib]: { ...s, ...part } } })
  const choose = (tool: Prefs['tool']) => {
    if (p.enabled && p.tool === tool) setMenu('settings')
    else update({ enabled: true, tool, ...(tool !== 'eraser' && { previous: tool }) })
  }
  const color = (c: string) =>
    update({ enabled: true, tool: p.previous, [mark ? 'highlight' : 'ink']: c.toUpperCase() })
  const palette = (values: string[], bar = false) => (
    <div className="swatches">
      {values.map((c) => (
        <button
          key={c}
          aria-label={'颜色 ' + c}
          aria-pressed={b.color === c}
          onClick={() => (bar && c === b.color ? setMenu('color') : color(c))}
        >
          <span style={{ background: c, color: swatchText(c) }}>
            {c === b.color && <Icon name="ChevronDown" size={9} />}
          </span>
        </button>
      ))}
    </div>
  )
  const wave: Point[] = Array.from({ length: 100 }, (_, i) => [
    22 + 2.5 * i,
    40 + (mark && p.straight ? 0 : 21 * Math.sin((i * Math.PI) / 50)),
    0.08 + 0.9 * Math.sin((i * Math.PI) / 100),
  ])
  const widthSlider = (
    <Slider
      name={erase ? '橡皮擦直径' : '粗细'}
      min={erase ? 2 : mark ? 4 : 1}
      max={erase ? 96 : mark ? 32 : 9}
      step={erase ? 1 : 0.1}
      label={(erase ? size : b.width).toFixed(1) + ' pt'}
      value={erase ? size : b.width}
      on={(v) =>
        erase
          ? update({ diameters: p.diameters.map((w, i) => (i === p.diameterSlot ? v : w)) })
          : patch({ widths: s.widths.map((w, i) => (i === s.slot ? v : w)) })
      }
    />
  )
  const settings = menu === 'settings'
  const tabs: (Nib | Rubber)[] = erase
    ? ['precision', 'standard', 'stroke']
    : mark
      ? ['marker', 'crayon']
      : ['fountainPen', 'monoline', 'pencil', 'brush']
  return (
    <>
      <div
        className="penbar"
        role="toolbar"
        aria-label="手写工具"
        style={{ '--active-ink': erase ? 'var(--blue)' : b.color } as CSSProperties}
      >
        {p.finger && (
          <button
            aria-label="浏览与点选"
            aria-pressed={!p.enabled}
            onClick={() => update({ enabled: !p.enabled })}
          >
            <Icon name="Hand" />
          </button>
        )}
        {(['pen', 'eraser', 'marker'] as const).map((t, i) => (
          <button
            key={t}
            aria-label={['书写笔', '橡皮擦', '荧光笔'][i]}
            aria-pressed={p.enabled && p.tool === t}
            onClick={() => choose(t)}
          >
            <Icon name={['Ballpoint', erase ? 'EraserFilled' : 'Eraser', 'Highlighter'][i]} />
          </button>
        ))}
        <i />
        {(erase ? p.diameters : s.widths).map((w, i) => {
          const active = i === (erase ? p.diameterSlot : s.slot)
          return (
            <button
              key={i}
              aria-label={(erase ? '橡皮擦直径 ' : '笔宽 ') + w}
              className="width-button"
              aria-pressed={active}
              onClick={() => {
                if (active) setMenu('width')
                else if (erase) update({ diameterSlot: i })
                else {
                  update({ enabled: true, tool: p.previous, style: { ...p.style, [nib]: { ...s, slot: i } } })
                }
              }}
            >
              {erase ? (
                <span className="rubber" style={{ width: Math.min(34, w), height: Math.min(34, w) }} />
              ) : (
                <span style={{ height: Math.max(1, w), width: mark ? w : 21 }} />
              )}
            </button>
          )
        })}
        {!erase ? (
          <>
            <i />
            {palette(visible, true)}
          </>
        ) : (
          p.onlyMarker && <small>仅荧光笔</small>
        )}
        <span className="grow" />
        <i />
        <button
          aria-label="撤销"
          disabled={!book.undoStack.length || !!book.conflict}
          onClick={() => book.undo()}
        >
          <Undo2 size={21} />
        </button>
        <button
          aria-label="重做"
          disabled={!book.redoStack.length || !!book.conflict}
          onClick={() => book.redo()}
        >
          <Redo2 size={21} />
        </button>
        <button
          aria-label="清空本题笔迹"
          title="清空本题笔迹，可撤销"
          disabled={!book.ready || !book.strokes.length || !!book.conflict}
          onClick={() => book.change([])}
        >
          <Trash2 size={20} />
        </button>
        <button aria-label="纸张与手势" onClick={() => setMenu('paper')}>
          <Icon name="NotebookPen" />
        </button>
      </div>
      {menu === 'paper' && (
        <Modal title="纸张与手势" cls="pen-menu paper-menu" close={() => setMenu('')}>
          <AppearancePicker />
          <div className="paper-setting">
            题目排版
            <Segments>
              {questionFormats.map((questionFormat) => (
                <button
                  key={questionFormat}
                  aria-pressed={p.questionFormat === questionFormat}
                  onClick={() => update({ questionFormat })}
                >
                  {questionFormat}
                </button>
              ))}
            </Segments>
          </div>
          <p>切换排版会重新换行。查看旧笔迹时可选「原版」。</p>
          <div className="paper-setting">
            纸张纹理
            <Segments>
              {['空白', '点阵', '横线', '方格'].map((paper) => (
                <button key={paper} aria-pressed={p.paper === paper} onClick={() => update({ paper })}>
                  {paper}
                </button>
              ))}
            </Segments>
          </div>
          <div>纸张颜色</div>
          <div className="paper-tones" role="group" aria-label="纸张颜色">
            {(Object.keys(paperColors) as Prefs['paperColor'][]).map((paperColor) => (
              <button
                key={paperColor}
                aria-pressed={p.paperColor === paperColor}
                onClick={() => update({ paperColor })}
              >
                <span style={{ background: paperColors[paperColor] }}>
                  {p.paperColor === paperColor && <Icon name="Check" size={20} />}
                </span>
                {paperColor}
              </button>
            ))}
          </div>
          <div className="toggle">
            双指双击<small>撤销笔迹</small>
          </div>
          <div className="toggle">
            三指双击<small>重做笔迹</small>
          </div>
          <p>
            三指手势被系统占用时，可用双指同时按住纸面 0.6
            秒后松开，或点工具栏的重做按钮。垃圾桶可清空本题笔迹，点撤销可恢复。
          </p>
          <Switch label="按住笔侧键擦除" value={p.sideButton} on={(sideButton) => update({ sideButton })} />
          <Switch label="允许手指书写" value={p.finger} on={(finger) => update({ finger, enabled: true })} />
          <p>
            {p.finger
              ? '轻点手掌切换到浏览，即可点选、滚动和左右滑动切题。再点一次恢复书写。'
              : '用笔批注，单指左滑下一题，右滑上一题。若笔被识别为手指，请开启兼容书写。'}
          </p>
          <p>看到提示后继续滑动即可切题，提前松手可取消。</p>
          <h3>笔和手指识别检测</h3>
          <Probe update={update} />
        </Modal>
      )}
      {['settings', 'color', 'width'].includes(menu) && (
        <Modal
          cls={'pen-menu ' + (settings ? 'brush-menu' : menu + '-menu')}
          title={
            settings
              ? names[erase ? p.rubber : nib]
              : menu === 'color'
                ? '颜色'
                : erase
                  ? '橡皮擦直径'
                  : '粗细'
          }
          close={() => setMenu('')}
        >
          {settings && (
            <>
              <svg viewBox="0 0 300 80" className="pen-preview" aria-hidden="true">
                {erase ? (
                  <>
                    <path
                      d="M105 68L135 7L165 68M118 42H152"
                      fill="none"
                      stroke="#20334f"
                      strokeWidth="5"
                      strokeLinecap="round"
                    />
                    <path d="M135 7L152 42" stroke="#dc3c4a" strokeWidth="5" />
                    <circle cx="149" cy="30" r={size / 2} fill="#72849a33" stroke="#8798ad" />
                  </>
                ) : (
                  <Trace points={wave} brush={{ ...b, width: mark ? b.width : 3 + 1.6 * b.width }} />
                )}
              </svg>
              <h3>{erase ? '橡皮擦样式' : '笔样式'}</h3>
              <div className="nibs">
                {tabs.map((t) => (
                  <button
                    key={t}
                    aria-pressed={t === (erase ? p.rubber : nib)}
                    onClick={() => update(erase ? { rubber: t as Rubber } : { [p.previous]: t })}
                  >
                    <Icon name={icons[t]} size={25} />
                    {names[t]}
                  </button>
                ))}
              </div>
              {erase ? (
                <p>
                  {
                    {
                      precision: '仅擦掉圆圈扫过的部分。',
                      standard: '沿碰到的线擦掉一段，保留两端的笔形。',
                      stroke: '擦除碰到的整笔。',
                    }[p.rubber]
                  }
                </p>
              ) : (
                !mark && (
                  <>
                    <Slider name="笔尖" value={s.tip} on={(tip) => patch({ tip })} />
                    <Slider
                      name="压力灵敏度"
                      value={s.sensitivity}
                      on={(sensitivity) => patch({ sensitivity })}
                    />
                  </>
                )
              )}
            </>
          )}
          {menu !== 'color' && widthSlider}
          {settings &&
            (erase ? (
              <>
                <Switch
                  label="仅擦除荧光笔痕迹"
                  value={p.onlyMarker}
                  on={(onlyMarker) => update({ onlyMarker })}
                />
                <button
                  className="clear-page"
                  disabled={!book.strokes.length}
                  onClick={() => setMenu('clear')}
                >
                  清除页面
                </button>
                <Switch
                  label="自动取消选择"
                  value={p.autoReturn}
                  on={(autoReturn) => update({ autoReturn })}
                />
                <p>擦完抬笔后，自动切回刚才使用的笔。</p>
              </>
            ) : (
              <>
                <Segments>
                  {([undefined, 'dashed', 'dotted'] as const).map((pattern, i) => (
                    <button key={i} aria-pressed={pattern === b.pattern} onClick={() => patch({ pattern })}>
                      {['实线', '虚线', '点线'][i]}
                    </button>
                  ))}
                </Segments>
                <details>
                  <summary>绘制并对齐</summary>
                  {mark && (
                    <Switch label="始终画直线" value={p.straight} on={(straight) => update({ straight })} />
                  )}
                  <Switch label="停笔规整线条和图形" value={p.snap} on={(snap) => update({ snap })} />
                  <Slider
                    name="停顿时间"
                    min={0.25}
                    max={0.9}
                    step={0.05}
                    value={p.delay}
                    label={p.delay.toFixed(2) + ' 秒'}
                    on={(delay) => update({ delay })}
                  />
                </details>
              </>
            ))}
          {(menu === 'color' || (settings && !erase)) && (
            <details open={menu === 'color'}>
              <summary>
                颜色
                <span className="pen-color" style={{ background: b.color }} />
              </summary>
              {palette(colors)}
              <label className="toggle">
                自选颜色
                <input type="color" value={b.color} onChange={(e) => color(e.target.value)} />
              </label>
            </details>
          )}
          {settings && (
            <button
              className="pause"
              onClick={() => {
                update({ enabled: false })
                setMenu('')
              }}
            >
              <Icon name="Hand" />
              暂停手写，切到浏览
            </button>
          )}
        </Modal>
      )}
      {menu === 'clear' && (
        <Modal title="清除本题全部笔迹？" close={() => setMenu('')}>
          <div className="buttons">
            <button className="outline" onClick={() => setMenu('')}>
              取消
            </button>
            <button
              className="primary"
              onClick={() => {
                book.change([])
                setMenu('')
              }}
            >
              清除页面
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
