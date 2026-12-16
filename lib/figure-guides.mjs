import guides from './figure-guides.json' with { type: 'json' }

export function figureGuide(method) {
  return Object.hasOwn(guides, method) ? guides[method] : undefined
}

// Marks are stored as percentages of this exact archived image. Crop and overlay
// share its pixel coordinate system, even when the two readers lay out differently.
export function figureStages(guide) {
  const { src, width, height } = guide
  const px = percent => Math.round(width * percent / 100)
  const py = percent => Math.round(height * percent / 100)
  return guide.stages.map(({ title, text, regions = [], points = [], lines = [] }) => {
    const bounds = [...regions, ...lines, ...points.map(([x,y]) => [x,y,x,y])]
    const xs = bounds.flatMap(([a,,b]) => [a,b])
    const ys = bounds.flatMap(([,a,,b]) => [a,b])
    const left = Math.max(0, Math.min(...xs) - 5), right = Math.min(100, Math.max(...xs) + 5)
    const top = Math.max(0, Math.min(...ys) - 7), bottom = Math.min(100, Math.max(...ys) + 7)
    const cropW = Math.min(width, Math.max(px(right-left), width * 0.28))
    const cropH = Math.min(height, Math.max(py(bottom-top), cropW * 0.24, height * 0.25))
    const x = Math.max(0, Math.min(width-cropW, px((left+right)/2) - cropW/2))
    const y = Math.max(0, Math.min(height-cropH, py((top+bottom)/2) - cropH/2))
    const pen = Math.max(1.2, cropW / 145)
    const box = ([l,t,r,b]) => [px(l), py(t), px(r), py(b)]
    return { title, html: text, figure: { src, width, height, crop: [x,y,cropW,cropH].map(Math.round),
      pen, regions: regions.map(box), points: points.map(([a,b]) => [px(a), py(b)]), lines: lines.map(box) } }
  })
}
