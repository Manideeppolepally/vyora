;(() => {
  const image = new Image()
  image.src = '/photos/planner.webp'
  const decoded = image.decode?.().catch(() => {}) ?? Promise.resolve()
  let away,
    seen = false,
    panel
  function close() {
    panel?.remove()
    panel = null
  }
  function hide() {
    away ??= Date.now()
    close()
  }
  function show() {
    if (document.hidden || !document.body) return
    const gap = away ? Date.now() - away : 0
    away = null
    if (panel || (seen && gap < 1000)) return
    seen = true
    if (
      document.querySelector(
        '[data-live],dialog[open],input:focus,textarea:focus,select:focus,[contenteditable]:focus',
      ) ||
      location.hash === '#train'
    )
      return
    const el = (panel = document.createElement('div'))
    el.id = 'dawn'
    el.setAttribute('aria-hidden', 'true')
    el.innerHTML =
      '<div></div><strong><img src="/logo.svg" alt="">vyora</strong><small>SHOW UP FOR YOU</small>'
    document.body.append(el)
    const done = () => {
      if (el === panel) close()
    }
    el.onclick = done
    setTimeout(done, 3000)
    Promise.race([decoded, new Promise((r) => setTimeout(r, 700))]).then(() =>
      requestAnimationFrame(() => {
        el.classList.add('ready')
        setTimeout(
          done,
          matchMedia('(prefers-reduced-motion: reduce)').matches ? 1050 : 2050,
        )
      }),
    )
  }
  document.addEventListener('visibilitychange', () =>
    document.hidden ? hide() : show(),
  )
  document.addEventListener('focusin', close)
  window.addEventListener('training', close)
  document.addEventListener('freeze', hide)
  document.addEventListener('resume', show)
  window.addEventListener('pageshow', show)
  window.addEventListener('pagehide', hide)
  show()
})()
