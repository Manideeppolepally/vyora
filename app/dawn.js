// Run independently of sign-in, router updates and workout data loading.
(() => {
  const photo = new Image()
  photo.fetchPriority = "high"
  photo.src = "/photos/planner.webp"
  const ready = photo.decode ? photo.decode().catch(() => {}) : Promise.resolve()
  let hiddenSince, current, started = false

  function openDawn() {
    if (!document.body || document.hidden || current) return
    if (started && document.querySelector('.session, [role="dialog"], input:focus')) return
    started = true
    const panel = document.createElement("div")
    current = panel
    panel.id = "dawn-launch"
    panel.setAttribute("aria-hidden","true")
    panel.innerHTML = '<div class="dawn-photo"></div><div class="dawn-title">vyora</div><div class="dawn-caption">SHOW UP FOR YOU</div>'
    document.body.append(panel)
    function finish() {
      panel.remove()
      if (current === panel) current = null
    }
    panel.addEventListener("click",finish)
    setTimeout(finish,3200)
    Promise.race([ready,new Promise(resolve=>setTimeout(resolve,700))]).then(()=>{
      requestAnimationFrame(()=> {
        if (panel !== current) return
        panel.classList.add("ready")
        setTimeout(finish,matchMedia("(prefers-reduced-motion: reduce)").matches ? 1100 : 2050)
      })
    })
  }
  function resume() {
    if (document.hidden) return
    const away = hiddenSince == null ? 0 : Date.now()-hiddenSince
    hiddenSince = null
    if (!started || away >= 1000) openDawn()
  }
  function pause() {
    hiddenSince ??= Date.now()
    current?.remove()
    current = null
  }
  document.addEventListener("visibilitychange",()=>document.hidden ? pause() : resume())
  document.addEventListener("freeze", pause)
  document.addEventListener("resume", resume)
  window.addEventListener("pagehide",pause)
  window.addEventListener("pageshow",resume)
  document.addEventListener("DOMContentLoaded",resume,{once:true})
})()
