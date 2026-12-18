// Both local and cloud modes use the same grading, timing and review operations.
export function studyAction(s, method, path, q, body) {
  switch (method + ' ' + path) {
    case 'GET /api/home':
      return s.home()
    case 'GET /api/session':
      return s.session(q.id)
    case 'GET /api/wrong-review':
      return s.inkHistory(q, true)
    case 'GET /api/ink-history':
      return s.inkHistory(q, false)
    case 'GET /api/search':
      return s.search(q)
    case 'GET /api/subsets':
      return s.subsets(q)
    case 'POST /api/clock':
      return s.clock(body)
    case 'POST /api/abandon':
      return s.abandon(body)
    case 'POST /api/start':
      return s.start(body)
    case 'POST /api/update':
      return s.update(body)
    case 'POST /api/finish':
      return s.finish(body.id)
    case 'POST /api/star':
      return s.star(body)
    case 'POST /api/prefs':
      return s.prefs(body)
    default:
      throw Object.assign(new Error('接口不存在'), { status: 404 })
  }
}
