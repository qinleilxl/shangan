// Exercise browser gesture arbitration (including pointercancel) with real touch input.
export async function drag(page, target, dx, dy = 0, count = 1, beforeRelease) {
  await target.scrollIntoViewIfNeeded()
  const { x, y, width, height } = await target.boundingBox()
  const client = await page.context().newCDPSession(page)
  try {
    for (let i = 0; i <= 8; i++) {
      const touchPoints = Array.from({ length: count }, (_, id) => ({
        id,
        x: Math.round(x + width / 2 + dx * (i / 8 - 0.5) + id * 20),
        y: Math.round(y + Math.min(25, height / 2) + (dy * i) / 8 + id * 20),
      }))
      await client.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints })
    }
    if (beforeRelease) await beforeRelease()
  } finally {
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await client.detach()
  }
}
