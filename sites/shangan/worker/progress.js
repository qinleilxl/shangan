// File snapshots, protected by the Sites identity boundary and R2 atomic preconditions.
// Retrying a logical operation against the newest snapshot merges edits from different devices.
const empty = () => ({ version: 1, sessions: {}, grades: [], stars: [], prefs: {} })
const text = new TextEncoder()
const pathFor = (key) => 'private/users/' + key + '.json.gz'
export async function userPath(id) {
  if (!id) throw Object.assign(new Error('请登录后访问'), { status: 401 })
  const hash = await crypto.subtle.digest('SHA-256', text.encode('study-v1/' + id))
  const key = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
  return pathFor(key)
}
export async function isOwner(bucket, path) {
  // The private deployment pinned this key. Public visitors must never claim it.
  const owner = await bucket.get('private/owner')
  return !!owner && path === pathFor(await owner.text())
}
export async function transact(bucket, path, operation) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const object = await bucket.get(path)
    const initial = !object && (await isOwner(bucket, path)) ? await bucket.get('initial/progress.json') : null
    const state = object
      ? await new Response(object.body.pipeThrough(new DecompressionStream('gzip'))).json()
      : initial
        ? await initial.json()
        : empty()
    if (state.version !== 1 || !state.sessions || !Array.isArray(state.grades))
      throw new Error('学习记录格式有误')
    let changed = !!initial
    const result = await operation(state, () => {
      changed = true
    })
    if (!changed) return result
    const compressed = await new Response(
      new Response(JSON.stringify(state)).body.pipeThrough(new CompressionStream('gzip')),
    ).arrayBuffer()
    const onlyIf = object ? { etagMatches: object.etag } : { etagDoesNotMatch: '*' }
    const stored = await bucket.put(path, compressed, {
      onlyIf,
      httpMetadata: { contentType: 'application/gzip', cacheControl: 'private, no-store' },
    })
    if (stored) return result
  }
  throw Object.assign(new Error('其他设备正在更新记录，请稍后重试。'), { status: 409 })
}
