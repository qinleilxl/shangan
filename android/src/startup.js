// Keep this independent of pad.js and parseable even when the main script is not.
;(function () {
  var root = document.getElementById('root')
  var warning = document.getElementById('startup-error')
  var engine = navigator.userAgent.match(/Chrome\/([\d.]+)/)
  // Keep focus (including showModal's automatic focus) without showing a touch ring.
  var html = document.documentElement
  // Pick a first paint before the deferred app bundle and native port load.
  try {
    var mode = localStorage.getItem('pad-appearance')
    if (mode !== 'light' && mode !== 'dark') mode = 'system'
    html.dataset.appearance = mode
    html.dataset.theme =
      mode === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : mode
  } catch (_) {}
  document.addEventListener(
    'pointerdown',
    function () {
      html.setAttribute('data-pointer-input', '')
    },
    true,
  )
  document.addEventListener(
    'keydown',
    function (event) {
      if (!event.isComposing && event.key !== 'Unidentified') html.removeAttribute('data-pointer-input')
    },
    true,
  )
  var timer = setTimeout(function () {
    fail('启动超时')
  }, 15000)
  function fail(reason) {
    clearTimeout(timer)
    window.removeEventListener('error', onError, true)
    document.getElementById('startup-detail').textContent =
      reason + ' · WebView ' + (engine ? engine[1] : '版本未知')
    root.hidden = true
    warning.hidden = false
  }
  function onError(event) {
    if (event.target === window) fail('页面初始化失败')
    else if (event.target && event.target.tagName === 'SCRIPT') fail('启动脚本加载失败')
  }
  window.addEventListener('error', onError, true)
  window.addEventListener('shangan-ready', function ready() {
    clearTimeout(timer)
    window.removeEventListener('error', onError, true)
    window.removeEventListener('shangan-ready', ready)
    warning.hidden = true
    root.hidden = false
  })
})()
