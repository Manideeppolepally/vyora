// A single gym per deployment. Verified Google users can request membership. Only the owner can grant access.
const cookieName = "__Host-vyora"
const ttl = 30 * 86400
const encode = (text) => new TextEncoder().encode(text)
const hex = (bytes) => Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("")
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)))
const sha = async (text) => hex(await crypto.subtle.digest("SHA-256", encode(text)))
function equal(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== 64 || b.length !== 64) return false
  let diff = 0
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
async function derive(password, salt) {
  // Workers limits each PBKDF2 call to 100,000 iterations. Chain six full rounds.
  let key = encode(password)
  for (let round = 0; round < 6; round++) {
    const input = await crypto.subtle.importKey("raw", key, "PBKDF2", false, ["deriveBits"])
    key = await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", iterations: 100000, salt: encode(salt + "." + round) },
      input,
      256,
    )
  }
  return hex(key)
}
function reply(data, status = 200, cookie) {
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  }
  if (cookie !== undefined)
    headers["Set-Cookie"] =
      cookieName +
      "=" +
      cookie +
      "; Path=/; Max-Age=" +
      (cookie ? ttl : 0) +
      "; HttpOnly; Secure; SameSite=Lax"
  return Response.json(data, { status, headers })
}
const fail = (msg, status = 400) => reply({ error: msg }, status)
const denied = () => fail("Your session has ended. Please log in again.", 401)
const invalid = () => fail("Couldn’t log in. Check your credentials or contact your gym owner.", 403)
const clean = (x) => (typeof x === "string" ? x.trim() : "")
function validPassword(p) {
  return typeof p === "string" && p.length <= 128 && p.trim().length >= 10
}
function validPhoto(value) {
  if (value === "") return true
  if (
    typeof value !== "string" ||
    value.length > 180000 ||
    !/^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(value)
  )
    return false
  try {
    const bytes = atob(value.slice(23))
    if (!bytes.startsWith("\xff\xd8\xff") || !bytes.endsWith("\xff\xd9")) return false
    const word = (i) => bytes.charCodeAt(i) * 256 + bytes.charCodeAt(i + 1)
    for (let i = 2; i < bytes.length - 10;) {
      if (bytes.charCodeAt(i) !== 255) return false
      const kind = bytes.charCodeAt(i + 1),
        length = word(i + 2)
      if (length < 2 || i + length + 2 > bytes.length) return false
      if (kind === 192 || kind === 194) return word(i + 5) === 320 && word(i + 7) === 320
      i += 2 + length
    }
  } catch {}
  return false
}
async function payload(request) {
  if (!request.body) return {}
  const reader = request.body.getReader(),
    decoder = new TextDecoder()
  let string = "",
    size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if ((size += value.byteLength) > 192000) {
      await reader.cancel()
      throw Error()
    }
    string += decoder.decode(value, { stream: true })
  }
  const data = JSON.parse(string + decoder.decode())
  if (!data || Array.isArray(data) || typeof data !== "object") throw Error()
  return data
}
function identity(m) {
  return { ...(m.google ? {google:true} : {}), id: m.id, username: m.username, role: m.role, name: m.name, photo: m.photo, vault: m.vault }
}
async function handle(request, env, action) {
  const h = request.headers
  if (
    request.method !== "POST" ||
    h.get("X-Vyora-Client") !== "1" ||
    !/^application\/json\b/i.test(h.get("Content-Type") || "")
  )
    return fail("Unsupported request.", 405)
  // This API never enables cross-origin browser requests. Capacitor uses native HTTP.
  if (h.get("Sec-Fetch-Site") === "cross-site" && !h.get("X-Vyora-Native"))
    return fail("Invalid origin.", 403)
  const db = env.DB,
    now = Math.floor(Date.now() / 1000)
  const query = (sql, ...args) => db.prepare(sql).bind(...args)
  let data
  try {
    data = await payload(request)
  } catch {
    return fail("Check your inputs or choose a smaller picture.")
  }
  const mobile = h.get("X-Vyora-Native") === "1"
  const token = mobile
    ? h.get("X-Vyora-Session")
    : (h.get("Cookie") || "").match(/(?:^|;\s*)__Host-vyora=([0-9a-f]{64})(?:;|$)/)?.[1]
  const digest = token && /^[0-9a-f]{64}$/.test(token) ? await sha(token) : ""
  const username = clean(data.username).toLowerCase()
  const password = data.password
  async function throttle(subject, n) {
    const result = await query(
      "INSERT INTO login_limits(subject,attempts,until_time) VALUES (?,1,?) ON CONFLICT(subject) DO UPDATE SET attempts=CASE WHEN until_time<=? THEN 1 ELSE attempts+1 END,until_time=CASE WHEN until_time<=? THEN excluded.until_time ELSE until_time END RETURNING attempts",
      await sha(subject),
      now + 600,
      now,
      now,
    ).first()
    return result.attempts > n
  }
  async function login(m) {
    const key = random()
    const results = await db.batch([
      query("DELETE FROM sessions WHERE expires_at<=? OR digest=?", now, digest),
      query(
        "DELETE FROM login_limits WHERE subject=? OR until_time<=?",
        await sha("name:" + m.username),
        now,
      ),
      query(
        "INSERT INTO sessions(digest,member_id,expires_at) SELECT ?,id,? FROM members WHERE id=? AND enabled=1 AND password_hash=?",
        await sha(key),
        now + ttl,
        m.id,
        m.password_hash,
      ),
    ])
    if (!results[2].meta.changes) return invalid()
    return reply({ user: identity(m), ...(mobile ? { token: key } : {}) }, 200, mobile ? undefined : key)
  }
  const loginAttempt = action === "login",
    setup = action === "activate"
  if (loginAttempt || setup || action === "create") {
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username))
      return fail("Use 3–32 letters, numbers, dots, hyphens or underscores. Start with a letter or number.")
    if (!validPassword(password))
      return loginAttempt ? invalid() : fail("Choose a password of 10–128 characters.")
  }
  if (loginAttempt || setup) {
    const ip = h.get("CF-Connecting-IP")
    if ((ip && (await throttle("address:" + ip, 90))) || (await throttle("name:" + username, 10)))
      return fail("Too many attempts. Please try again in 10 minutes.", 429)
  }
  if (loginAttempt) {
    const m = await query("SELECT * FROM members WHERE username=? AND NOT EXISTS(SELECT 1 FROM gym_google g WHERE g.member_id=members.id)", username).first()
    const hash = await derive(password, m?.salt || "0".repeat(64))
    if (!equal(hash, m?.password_hash) || !m?.enabled) return invalid()
    return login(m)
  }
  if(["googleStart","googleFinish","googleCode"].includes(action))return googleEntry({action,env,data,mobile,request,query,now,login,throttle})
  if(action==="membershipStatus"&&!mobile){
    if(!digest)return reply({stage:"idle"})
    const proof=await sha("wait:"+token)
    const record=await query(
      "SELECT g.status,g.member_id FROM gym_google_challenges c JOIN gym_google g ON c.kind='wait:'||g.request_id WHERE c.digest=? AND c.expires_at>?",
      proof,now).first()
    if(!record)return reply({stage:"idle"})
    if(record.status==="pending")return reply({stage:"pending"})
    if(record.status==="denied")return reply({stage:"denied"})
    if(record.status!=="approved"||!record.member_id)return denied()
    const member=await query("SELECT m.* FROM members m JOIN gym_google g ON g.member_id=m.id WHERE m.id=? AND m.enabled=1 AND m.role='member' AND g.status='approved'",record.member_id).first()
    if(!member)return reply({stage:"paused"})
    const claimed=await query("DELETE FROM gym_google_challenges WHERE digest=? AND expires_at>? RETURNING kind",proof,now).first()
    if(!claimed)return reply({stage:"idle"})
    return login({...member,google:true})
  }
  if (action === "logout") {
    if(digest)await query("DELETE FROM gym_google_challenges WHERE digest=?",await sha("wait:"+token)).run()
    if (digest) await query("DELETE FROM sessions WHERE digest=?", digest).run()
    return reply({ ok: true }, 200, mobile ? undefined : "")
  }
  const m =
    !setup && digest
      ? await query(
          "SELECT m.*,EXISTS(SELECT 1 FROM gym_google g WHERE g.member_id=m.id) AS google FROM members m JOIN sessions s ON m.id=s.member_id WHERE s.digest=? AND s.expires_at>? AND m.enabled=1",
          digest,
          now,
        ).first()
      : null
  if (action === "session") return reply({ user: m ? identity(m) : null })
  if (!setup && (!m || data.account !== m.id)) return denied()
  if (action === "check") return reply({ ok: true })
  if(["joinRequests","reviewRequest","requestInbox","ownerAlerts"].includes(action))return reviewMembership({action,env,data,m,query,now})
  if (action === "profile") {
    const name = clean(data.name)
    if (name.length > 35 || /[\x00-\x1f]/.test(name))
      return fail("Choose a display name up to 35 characters.")
    if (!validPhoto(data.photo)) return fail("Please choose another photo.")
    await query("UPDATE members SET name=?,photo=? WHERE id=?", name, data.photo, m.id).run()
    return reply({ name, photo: data.photo })
  }
  if (action === "password") {
    if (m.google) return fail("Manage your password through Google.")
    if (!validPassword(password)) return fail("Choose a password of 10–128 characters.")
    if (await throttle("password:" + m.id, 8)) return fail("Too many attempts. Try again in 10 minutes.", 429)
    if (!validPassword(data.current) || !equal(await derive(data.current, m.salt), m.password_hash))
      return fail("Current password is incorrect.")
    const salt = random(),
      hash = await derive(password, salt)
    const res = await db.batch([
      query(
        "UPDATE members SET password_hash=?,salt=? WHERE id=? AND password_hash=?",
        hash,
        salt,
        m.id,
        m.password_hash,
      ),
      query("DELETE FROM sessions WHERE member_id=? AND digest<>?", m.id, digest),
    ])
    return res[0].meta.changes ? reply({ ok: true }) : denied()
  }
  if (setup) {
    if (!equal(await sha(clean(data.code)), env.VYORA_SETUP_DIGEST))
      return fail("This owner link is invalid.", 403)
  } else if (m.role !== "owner") return fail("Only the gym owner can manage members.", 403)
  if (setup || action === "create") {
    const id = crypto.randomUUID(),
      salt = random(),
      hash = await derive(password, salt)
    const row = await query(
      "INSERT OR IGNORE INTO members(id,username,role,salt,password_hash,vault,created_at) VALUES (?,?,?,?,?,?,?) RETURNING *",
      id,
      username,
      setup ? "owner" : "member",
      salt,
      hash,
      random(),
      now,
    ).first()
    if (!row)
      return fail(
        setup ? "Owner setup is complete. Log in with your existing credentials." : "That username is taken.",
        409,
      )
    return setup ? login(row) : reply({ ok: true }, 201)
  }
  if (action === "members") {
    const rows = await db
      .prepare("SELECT m.id,m.username,CASE WHEN g.email IS NULL THEN m.name ELSE g.email END AS name,m.enabled,g.subject IS NOT NULL AS google FROM members m LEFT JOIN gym_google g ON g.member_id=m.id WHERE m.role='member' ORDER BY m.username")
      .all()
    return reply({ members: rows.results.map(({google,...rest})=>google?{...rest,google:true}:rest) })
  }
  if (action === "reset" || action === "access") {
    const id = clean(data.id)
    if (!id || id === m.id) return fail("Select a member.")
    let stmt
    if (action === "reset") {
      if(await query("SELECT subject FROM gym_google WHERE member_id=?",id).first())return fail("This member signs in through Google. They can recover access through Google.")

      if (!validPassword(password)) return fail("Choose a password of 10–128 characters.")
      const salt = random()
      stmt = query(
        "UPDATE members SET password_hash=?,salt=? WHERE id=? AND role='member'",
        await derive(password, salt),
        salt,
        id,
      )
    } else {
      if (typeof data.enabled !== "boolean") return fail("Select an access setting.")
      stmt = query("UPDATE members SET enabled=? WHERE id=? AND role='member'", Number(data.enabled), id)
    }
    const target = await query("SELECT username FROM members WHERE id=? AND role='member'", id).first()
    if (!target) return fail("Member not found.", 404)
    const res = await db.batch([
      stmt,
      query("DELETE FROM sessions WHERE member_id=?", id),
      query("DELETE FROM gym_google_challenges WHERE member_id=?",id),
      query(
        "DELETE FROM login_limits WHERE subject=? OR subject=?",
        await sha("name:" + target.username),
        await sha("password:" + id),
      ),
    ])
    return res[0].meta.changes ? reply({ ok: true }) : fail("Member not found.", 404)
  }
  return fail("Unknown operation.", 404)
}
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path.startsWith("/api/gym/")) {
      try {
        // Optional initial deployment configuration. No request fields, session
        // or client-specified recipient participate in this operation.
        if (env.VYORA_INITIAL_RESEND) await initializeOwnerSender(env)
        return await handle(request, env, path.slice(9))
      } catch (error) {
        console.error("Gym request failed", error?.name)
        return fail("Account service unavailable. Please try again.", 503)
      }
    }
    if (path === "/" || path === "/gym-owner") {
      return new Response("<!DOCTYPE html><html lang=\"en\"><head><meta name=\"robots\" content=\"noindex,nofollow,noarchive\"/><meta charSet=\"utf-8\"/><meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\"/><link rel=\"preload\" as=\"image\" href=\"/logo.svg\"/><link rel=\"stylesheet\" href=\"/_next/static/css/5a12d0521ddb2c64.css\" data-precedence=\"next\"/><link rel=\"preload\" as=\"script\" fetchPriority=\"low\" href=\"/_next/static/chunks/webpack-9365ecb682c3d685.js\"/><script src=\"/_next/static/chunks/4bd1b696-6349a3b4e982dbbd.js\" async=\"\"></script><script src=\"/_next/static/chunks/794-fde2c342ff748259.js\" async=\"\"></script><script src=\"/_next/static/chunks/main-app-cc402a6764fd5a65.js\" async=\"\"></script><script src=\"/_next/static/chunks/716-805f005a205c0002.js\" async=\"\"></script><script src=\"/_next/static/chunks/app/page-658e566f02e258e5.js\" async=\"\"></script><meta name=\"theme-color\" content=\"#0b0b0e\"/><title>vyora • Workout planner</title><meta name=\"description\" content=\"Plan your week, log each set and follow your progress.\"/><link rel=\"manifest\" href=\"/manifest.webmanifest\"/><link rel=\"icon\" href=\"/logo.svg\"/><link rel=\"apple-touch-icon\" href=\"/icon-192.png\"/><script src=\"/_next/static/chunks/polyfills-42372ed130431b0a.js\" noModule=\"\"></script><style id=\"vyora-dawn\">#dawn-launch {\n  position:fixed; inset:0; z-index:2147483647;\n  background:#090705; overflow:hidden; isolation:isolate;\n  color:white; touch-action:manipulation;\n}\n#dawn-launch .dawn-photo {\n  position:absolute; inset:0;\n  background:linear-gradient(#13100655,transparent 30%,#100c0788 52%,#090705 91%),\n    radial-gradient(ellipse at top left,#ffbd7966,transparent 65%),\n    url(/photos/planner.webp) center/cover no-repeat;\n  filter:saturate(.58) sepia(.15);\n}\n#dawn-launch .dawn-title, #dawn-launch .dawn-caption {\n  position:absolute; left:max(9vw,env(safe-area-inset-left));\n}\n#dawn-launch .dawn-title {\n  top:69%; font:850 min(13vw,6.3vh)/1 \"Manrope Variable\",sans-serif;\n  letter-spacing:-.06em; padding-left:1.24em;\n  background:url(/logo.svg) left center/1em no-repeat;\n}\n#dawn-launch .dawn-caption {\n  top:78%; font:600 min(2.7vw,1.31vh) Arial,sans-serif;\n  letter-spacing:.34em; padding-bottom:1.4em;\n  background:linear-gradient(#f4fa48,#f4fa48) left bottom/4.44em 1px no-repeat;\n}\n@media (prefers-reduced-motion:no-preference) {\n  #dawn-launch:not(.ready) > div {opacity:0}\n  #dawn-launch.ready {animation:dawn-out .34s 1.65s both}\n  #dawn-launch.ready .dawn-photo {animation:dawn-scene 2s both}\n  #dawn-launch.ready .dawn-title {animation:dawn-word .63s .15s both}\n  #dawn-launch.ready .dawn-caption {animation:dawn-tag .52s .46s both}\n  @keyframes dawn-scene {from {opacity:0;transform:scale(1.09)} 44% {opacity:1} to {transform:scale(1)}}\n  @keyframes dawn-word {from {opacity:0;transform:translateX(-12%)}}\n  @keyframes dawn-tag {from {opacity:0;transform:translateY(30%);background-size:0 1px}}\n  @keyframes dawn-out {to {opacity:0;visibility:hidden}}\n}\n</style><script>// Run independently of sign-in, router updates and workout data loading.\n(() => {\n  const photo = new Image()\n  photo.fetchPriority = \"high\"\n  photo.src = \"/photos/planner.webp\"\n  const ready = photo.decode ? photo.decode().catch(() => {}) : Promise.resolve()\n  let hiddenSince, current, started = false\n\n  function openDawn() {\n    if (!document.body || document.hidden || current) return\n    if (started && document.querySelector('.session, [role=\"dialog\"], input:focus')) return\n    started = true\n    const panel = document.createElement(\"div\")\n    current = panel\n    panel.id = \"dawn-launch\"\n    panel.setAttribute(\"aria-hidden\",\"true\")\n    panel.innerHTML = '<div class=\"dawn-photo\"></div><div class=\"dawn-title\">vyora</div><div class=\"dawn-caption\">SHOW UP FOR YOU</div>'\n    document.body.append(panel)\n    function finish() {\n      panel.remove()\n      if (current === panel) current = null\n    }\n    panel.addEventListener(\"click\",finish)\n    setTimeout(finish,3200)\n    Promise.race([ready,new Promise(resolve=>setTimeout(resolve,700))]).then(()=>{\n      requestAnimationFrame(()=> {\n        if (panel !== current) return\n        panel.classList.add(\"ready\")\n        setTimeout(finish,matchMedia(\"(prefers-reduced-motion: reduce)\").matches ? 1100 : 2050)\n      })\n    })\n  }\n  function resume() {\n    if (document.hidden) return\n    const away = hiddenSince == null ? 0 : Date.now()-hiddenSince\n    hiddenSince = null\n    if (!started || away >= 1000) openDawn()\n  }\n  function pause() {\n    hiddenSince ??= Date.now()\n    current?.remove()\n    current = null\n  }\n  document.addEventListener(\"visibilitychange\",()=>document.hidden ? pause() : resume())\n  document.addEventListener(\"freeze\", pause)\n  document.addEventListener(\"resume\", resume)\n  window.addEventListener(\"pagehide\",pause)\n  window.addEventListener(\"pageshow\",resume)\n  document.addEventListener(\"DOMContentLoaded\",resume,{once:true})\n})()\n</script></head><body><div hidden=\"\"><!--$--><!--/$--></div><div class=\"loading\"><img src=\"/logo.svg\" alt=\"vyora\"/></div><!--$--><!--/$--><script src=\"/_next/static/chunks/webpack-9365ecb682c3d685.js\" id=\"_R_\" async=\"\"></script><script>(self.__next_f=self.__next_f||[]).push([0])</script><script>self.__next_f.push([1,\"1:\\\"$Sreact.fragment\\\"\\n2:I[57121,[],\\\"\\\"]\\n3:I[74581,[],\\\"\\\"]\\n5:I[61304,[],\\\"ClientPageRoot\\\"]\\n6:\\\"static/chunks/716-805f005a205c0002.js\\\"\\n7:\\\"static/chunks/app/page-658e566f02e258e5.js\\\"\\n8:I[24160,[\\\"716\\\",\\\"$6\\\",\\\"974\\\",\\\"$7\\\"],\\\"default\\\"]\\nb:I[90484,[],\\\"OutletBoundary\\\"]\\nc:\\\"$Sreact.suspense\\\"\\ne:\\\"ViewportBoundary\\\"\\nf:I[90484,[],\\\"$e\\\"]\\n11:\\\"MetadataBoundary\\\"\\n12:I[90484,[],\\\"$11\\\"]\\n14:I[27123,[],\\\"default\\\",1]\\n:HL[\\\"/_next/static/css/5a12d0521ddb2c64.css\\\",\\\"style\\\"]\\n4:[[\\\"children\\\",{\\\"s\\\":\\\"__PAGE__\\\",\\\"h\\\":512,\\\"d\\\":{\\\"r\\\":[\\\"$\\\",\\\"$1\\\",\\\"c\\\",{\\\"children\\\":[[\\\"$\\\",\\\"$L5\\\",null,{\\\"Component\\\":\\\"$8\\\",\\\"serverProvidedParams\\\":{\\\"searchParams\\\":{},\\\"params\\\":{},\\\"promises\\\":[\\\"$@9\\\",\\\"$@a\\\"]}}],null,[\\\"$\\\",\\\"$Lb\\\",null,{\\\"children\\\":[\\\"$\\\",\\\"$c\\\",null,{\\\"name\\\":\\\"Next.MetadataOutlet\\\",\\\"children\\\":\\\"$@d\\\"}]}]]}],\\\"p\\\":false,\\\"v\\\":null}}]]\\n\"])</script><script>self.__next_f.push([1,\"0:{\\\"P\\\":null,\\\"c\\\":[\\\"\\\",\\\"\\\"],\\\"q\\\":\\\"\\\",\\\"i\\\":false,\\\"t\\\":{\\\"t\\\":{\\\"s\\\":\\\"\\\",\\\"h\\\":528,\\\"d\\\":{\\\"r\\\":[\\\"$\\\",\\\"$1\\\",\\\"c\\\",{\\\"children\\\":[[[\\\"$\\\",\\\"link\\\",\\\"0\\\",{\\\"rel\\\":\\\"stylesheet\\\",\\\"href\\\":\\\"/_next/static/css/5a12d0521ddb2c64.css\\\",\\\"precedence\\\":\\\"next\\\",\\\"crossOrigin\\\":\\\"$undefined\\\",\\\"nonce\\\":\\\"$undefined\\\"}]],[\\\"$\\\",\\\"html\\\",null,{\\\"lang\\\":\\\"en\\\",\\\"children\\\":[\\\"$\\\",\\\"body\\\",null,{\\\"children\\\":[\\\"$\\\",\\\"$L2\\\",null,{\\\"parallelRouterKey\\\":\\\"children\\\",\\\"error\\\":\\\"$undefined\\\",\\\"errorStyles\\\":\\\"$undefined\\\",\\\"errorScripts\\\":\\\"$undefined\\\",\\\"template\\\":[\\\"$\\\",\\\"$L3\\\",null,{}],\\\"templateStyles\\\":\\\"$undefined\\\",\\\"templateScripts\\\":\\\"$undefined\\\",\\\"notFound\\\":[[[\\\"$\\\",\\\"title\\\",null,{\\\"children\\\":\\\"404: This page could not be found.\\\"}],[\\\"$\\\",\\\"div\\\",null,{\\\"style\\\":{\\\"fontFamily\\\":\\\"system-ui,\\\\\\\"Segoe UI\\\\\\\",Roboto,Helvetica,Arial,sans-serif,\\\\\\\"Apple Color Emoji\\\\\\\",\\\\\\\"Segoe UI Emoji\\\\\\\"\\\",\\\"height\\\":\\\"100vh\\\",\\\"textAlign\\\":\\\"center\\\",\\\"display\\\":\\\"flex\\\",\\\"flexDirection\\\":\\\"column\\\",\\\"alignItems\\\":\\\"center\\\",\\\"justifyContent\\\":\\\"center\\\"},\\\"children\\\":[\\\"$\\\",\\\"div\\\",null,{\\\"children\\\":[[\\\"$\\\",\\\"style\\\",null,{\\\"dangerouslySetInnerHTML\\\":{\\\"__html\\\":\\\"body{color:#000;background:#fff;margin:0}.next-error-h1{border-right:1px solid rgba(0,0,0,.3)}@media (prefers-color-scheme:dark){body{color:#fff;background:#000}.next-error-h1{border-right:1px solid rgba(255,255,255,.3)}}\\\"}}],[\\\"$\\\",\\\"h1\\\",null,{\\\"className\\\":\\\"next-error-h1\\\",\\\"style\\\":{\\\"display\\\":\\\"inline-block\\\",\\\"margin\\\":\\\"0 20px 0 0\\\",\\\"padding\\\":\\\"0 23px 0 0\\\",\\\"fontSize\\\":24,\\\"fontWeight\\\":500,\\\"verticalAlign\\\":\\\"top\\\",\\\"lineHeight\\\":\\\"49px\\\"},\\\"children\\\":404}],[\\\"$\\\",\\\"div\\\",null,{\\\"style\\\":{\\\"display\\\":\\\"inline-block\\\"},\\\"children\\\":[\\\"$\\\",\\\"h2\\\",null,{\\\"style\\\":{\\\"fontSize\\\":14,\\\"fontWeight\\\":400,\\\"lineHeight\\\":\\\"49px\\\",\\\"margin\\\":0},\\\"children\\\":\\\"This page could not be found.\\\"}]}]]}]}]],[]],\\\"forbidden\\\":\\\"$undefined\\\",\\\"unauthorized\\\":\\\"$undefined\\\"}]}]}]]}],\\\"p\\\":false,\\\"v\\\":null},\\\"c\\\":\\\"$Q4\\\"},\\\"h\\\":{\\\"r\\\":[\\\"$\\\",\\\"$1\\\",\\\"h\\\",{\\\"children\\\":[null,[\\\"$\\\",\\\"$Lf\\\",null,{\\\"children\\\":\\\"$L10\\\"}],[\\\"$\\\",\\\"$L12\\\",null,{\\\"children\\\":[[\\\"$\\\",\\\"div\\\",null,{\\\"hidden\\\":true,\\\"children\\\":[\\\"$\\\",\\\"$c\\\",null,{\\\"name\\\":\\\"Next.Metadata\\\",\\\"children\\\":\\\"$L13\\\"}]}],null]}],null]}],\\\"p\\\":false,\\\"v\\\":null}},\\\"m\\\":\\\"$undefined\\\",\\\"G\\\":[\\\"$14\\\",[]],\\\"S\\\":true,\\\"r\\\":\\\"$undefined\\\",\\\"s\\\":\\\"$undefined\\\",\\\"a\\\":\\\"$undefined\\\",\\\"p\\\":\\\"$undefined\\\",\\\"d\\\":\\\"$undefined\\\",\\\"b\\\":\\\"sgP2QJHmsOxBV5P1dqMCO\\\"}\\n\"])</script><script>self.__next_f.push([1,\"9:{}\\na:\\\"$4:0:1:d:r:props:children:0:props:serverProvidedParams:params\\\"\\n\"])</script><script>self.__next_f.push([1,\"10:[[\\\"$\\\",\\\"meta\\\",\\\"0\\\",{\\\"charSet\\\":\\\"utf-8\\\"}],[\\\"$\\\",\\\"meta\\\",\\\"1\\\",{\\\"name\\\":\\\"viewport\\\",\\\"content\\\":\\\"width=device-width, initial-scale=1, viewport-fit=cover\\\"}],[\\\"$\\\",\\\"meta\\\",\\\"2\\\",{\\\"name\\\":\\\"theme-color\\\",\\\"content\\\":\\\"#0b0b0e\\\"}]]\\n\"])</script><script>self.__next_f.push([1,\"15:I[86869,[],\\\"IconMark\\\"]\\nd:null\\n13:[[\\\"$\\\",\\\"title\\\",\\\"0\\\",{\\\"children\\\":\\\"vyora • Workout planner\\\"}],[\\\"$\\\",\\\"meta\\\",\\\"1\\\",{\\\"name\\\":\\\"description\\\",\\\"content\\\":\\\"Plan your week, log each set and follow your progress.\\\"}],[\\\"$\\\",\\\"link\\\",\\\"2\\\",{\\\"rel\\\":\\\"manifest\\\",\\\"href\\\":\\\"/manifest.webmanifest\\\",\\\"crossOrigin\\\":\\\"$undefined\\\"}],[\\\"$\\\",\\\"link\\\",\\\"3\\\",{\\\"rel\\\":\\\"icon\\\",\\\"href\\\":\\\"/logo.svg\\\"}],[\\\"$\\\",\\\"link\\\",\\\"4\\\",{\\\"rel\\\":\\\"apple-touch-icon\\\",\\\"href\\\":\\\"/icon-192.png\\\"}],[\\\"$\\\",\\\"$L15\\\",\\\"5\\\",{}]]\\n\"])</script></body></html>", {headers: {"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-cache","Referrer-Policy":"strict-origin-when-cross-origin","Cross-Origin-Opener-Policy":"same-origin-allow-popups","X-Robots-Tag":"noindex, nofollow"}})
    }
    if (env.ASSETS) {
      if (path === "/gym-owner") return env.ASSETS.fetch(new URL("/", request.url).href)
      return env.ASSETS.fetch(request)
    }
    return new Response("Not found", { status: 404 })
  },
}

// Verify Google credentials against Google's public keys only. Never log tokens,
// decoded claims, email addresses, or request payloads.
const googleKeyURL="https://www.googleapis.com/oauth2/v3/certs"
let googleKeyCache=null
class GoogleVerificationError extends Error {
  constructor(code,unavailable=false){super(code);this.unavailable=unavailable}
}
function verificationFailure(err){
  const known=err instanceof GoogleVerificationError
  const code=known?err.message:"verifier_runtime"
  const unavailable=!known||err.unavailable
  // Only constant, developer-defined codes may reach the log.
  if(unavailable) console.error("Vyora Google verification",code)
  else console.warn("Vyora Google verification",code)
  if(unavailable)return fail("Vyora can’t reach Google’s verification service right now. Please retry in a moment.",503)
  if(code==="time"||code==="nonce")return fail("This sign-in has expired. Tap Retry Google to start again.",403)
  if(code==="email")return fail("Choose a Google account with a verified email address.",403)
  if(code==="audience")return fail("This sign-in belongs to a different app. Reopen Vyora and try again.",403)
  return fail("Vyora couldn’t confirm your Google sign-in. Tap Retry Google to start again.",403)
}
function googleBytes(value){
  if(!/^[a-z0-9_-]+$/i.test(value))throw new GoogleVerificationError("encoding")
  const b=value.replace(/-/g,"+").replace(/_/g,"/")
  try{return Uint8Array.from(atob(b+"=".repeat((4-b.length%4)%4)),x=>x.charCodeAt(0))}
  catch{throw new GoogleVerificationError("encoding")}
}
function decodeGooglePart(value){
  try{
    const obj=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(googleBytes(value)))
    if(obj&&typeof obj==="object"&&!Array.isArray(obj))return obj
  }catch{}
  throw new GoogleVerificationError("format")
}
function googleKeyRequest(signal){
  // Older Workers deployments reject redirect="error" in the constructor.
  // Manual mode also forbids following redirects, and only a direct 200 is accepted.
  try{return new Request(googleKeyURL,{redirect:"error",signal})}
  catch{
    console.info("Vyora Google keys: using manual redirect rejection")
    return new Request(googleKeyURL,{redirect:"manual",signal})
  }
}
async function googleKeys(now,kid){
  const cached=googleKeyCache
  if(cached&&now<cached.until&&(!kid||cached.keys.has(kid)||now<cached.refreshAfter))return cached.keys
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),6500)
  let phase="key_request"
  try{
    const request=googleKeyRequest(controller.signal)
    phase="key_fetch"
    const res=await fetch(request)
    if(res.status!==200||res.redirected)throw new GoogleVerificationError("key_http_"+res.status,true)
    phase="key_response"
    const jwks=await res.json()
    if(!Array.isArray(jwks.keys)||jwks.keys.length>32)throw new GoogleVerificationError(phase,true)
    phase="key_import"
    const keys=new Map()
    for(const k of jwks.keys){
      if(k?.kty!=="RSA"||k.alg!=="RS256"||k.use!=="sig"||!k.kid||typeof k.kid!=="string")continue
      const key=await crypto.subtle.importKey("jwk",{kty:"RSA",e:k.e,n:k.n,alg:"RS256",ext:true},
        {name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"])
      if(key.algorithm.modulusLength>=2048)keys.set(k.kid,key)
    }
    if(!keys.size)throw new GoogleVerificationError("key_set_empty",true)
    const ttl=Number((res.headers.get("cache-control")||"").match(/max-age=(\d+)/i)?.[1]||300)
    const age=Number(res.headers.get("age"))||0
    googleKeyCache={keys,until:now+Math.max(0,Math.min(900,ttl-age)),refreshAfter:now+30}
    return keys
  }catch(e){
    if(e instanceof GoogleVerificationError)throw e
    throw new GoogleVerificationError(controller.signal.aborted?"key_timeout":phase,true)
  }finally{clearTimeout(timer)}
}
async function verifyGoogle(token,clientId,now){
  if(typeof token!=="string"||token.length>8192)throw new GoogleVerificationError("format")
  const fields=token.split(".")
  if(fields.length!==3)throw new GoogleVerificationError("format")
  const header=decodeGooglePart(fields[0])
  if(header.alg!=="RS256"||typeof header.kid!=="string"||!header.kid||header.kid.length>160)throw new GoogleVerificationError("algorithm")
  const key=(await googleKeys(now,header.kid)).get(header.kid)
  if(!key)throw new GoogleVerificationError("unknown_key")
  const signature=googleBytes(fields[2])
  if(signature.length!==key.algorithm.modulusLength/8||
    !await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,signature,encode(fields[0]+"."+fields[1])))
    throw new GoogleVerificationError("signature")
  const p=decodeGooglePart(fields[1])
  if(!["https://accounts.google.com","accounts.google.com"].includes(p.iss))throw new GoogleVerificationError("issuer")
  if(p.aud!==clientId||(p.azp!==undefined&&p.azp!==clientId))throw new GoogleVerificationError("audience")
  if(!Number.isInteger(p.iat)||!Number.isInteger(p.exp)||p.exp<=now||p.iat>now+90||p.iat<now-720||p.exp<=p.iat)
    throw new GoogleVerificationError("time")
  if(typeof p.sub!=="string"||!/^[\x21-\x7e]{1,255}$/.test(p.sub))throw new GoogleVerificationError("subject")
  if(p.email_verified!==true||typeof p.email!=="string"||p.email.length>254||!/^[^@\s<>]+@[^@\s<>]+$/.test(p.email))
    throw new GoogleVerificationError("email")
  if(typeof p.nonce!=="string"||!/^[a-f0-9]{64}$/.test(p.nonce))throw new GoogleVerificationError("nonce")
  return {sub:p.sub,email:p.email,nonce:p.nonce}
}
// Delivery is opt-in. No provider receives a Google subject, applicant address,
// membership identifier, account token, or decision URL.
const alertPermission="formsubmit-owner-alerts-v1"
function hasResend(env){
  return !!(env.RESEND_API_KEY&&env.VYORA_MAIL_FROM&&env.VYORA_OWNER_EMAIL&&env.VYORA_PUBLIC_URL)
}
function mailConfigured(env){
  return hasResend(env)||!!(env.VYORA_PUBLIC_URL&&env.verified&&env.alerts?.consented)
}
function mailContent(env,kind){
  const base=new URL(env.VYORA_PUBLIC_URL)
  if(base.protocol!=="https:"&&!["localhost","127.0.0.1"].includes(base.hostname))throw Error("Bad site address")
  const origin=base.origin+"/"
  const link=new URL("/?review=members#settings",base).href
  const [subject,body]=kind==="setup"?
    ["Vyora email alerts setup","You requested email alerts for membership requests. No membership has been approved."]:
    kind==="test"?
    ["Vyora email alerts test","This test confirms that Vyora can reach your gym owner inbox. No membership request was created."]:
    ["New Vyora membership request","A new member requested access to your gym. Sign in as the gym owner to review the request and choose Approve or Reject."]
  return {origin,link,subject,body}
}
const sendPermission="resend-owner-alerts-v1"
const mailResults={
  accepted:"The mail service accepted the message. Check your inbox to confirm delivery.",
  timeout:"The mail service timed out. Delivery is unconfirmed. Try again later or connect another sender.",
  confirm:"FormSubmit needs confirmation. Open the activation email and choose Activate Form.",
  unavailable:"The mail service couldn’t be reached. Try again later or choose another sender.",
  account:"Use a sending key from a Resend account registered with your gym owner email.",
  credentials:"Resend rejected the sending key. Check that it is active and has sending permission.",
  limited:"The mail service has reached its sending limit. Please wait before retrying.",
  failed:"The provider did not confirm this message. Check the sender or retry later.",
  storage:"The saved sending key could not be opened. Reconnect your sender."
}
function mailState(result){
  return result==="accepted"?"on":result==="confirm"?"confirm":result==="off"?"off":"failed"
}
function secretReady(env){return /^[0-9a-f]{64}$/.test(env.VYORA_MAIL_ENCRYPTION_KEY||"")}
async function secretKey(env){
  if(!secretReady(env))throw Error("Mail encryption unavailable")
  return crypto.subtle.importKey("raw",Uint8Array.from(env.VYORA_MAIL_ENCRYPTION_KEY.match(/../g),x=>parseInt(x,16)),"AES-GCM",false,["encrypt","decrypt"])
}
function mailCipher(inbox,iv){
  return {name:"AES-GCM",iv,additionalData:encode("vyora/resend/v1/"+inbox.ownerId+"/"+inbox.addressHash)}
}
async function sealSender(env,inbox,key){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const encrypted=await crypto.subtle.encrypt(mailCipher(inbox,iv),await secretKey(env),encode(key))
  return btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted)))
}
async function openSender(env,inbox){
  const bytes=Uint8Array.from(atob(inbox.alerts.resend_cipher),x=>x.charCodeAt(0))
  const clear=await crypto.subtle.decrypt(mailCipher(inbox,bytes.slice(0,12)),await secretKey(env),bytes.slice(12))
  return new TextDecoder().decode(clear)
}
// Import only a previously tested sender from a short-lived deployment secret.
// An existing preference, including an explicit disconnect, always wins.
async function initializeOwnerSender(env){
  try{
    if(!secretReady(env)||!env.VYORA_PUBLIC_URL||env.RESEND_API_KEY)return
    const {ownerId,email,key,acceptedAt}=JSON.parse(env.VYORA_INITIAL_RESEND)
    const now=Math.floor(Date.now()/1000)
    if(!Number.isSafeInteger(acceptedAt)||acceptedAt>now+60||now-acceptedAt>3600)return
    if(!ownerId||!email||typeof key!=="string"||!/^re_[A-Za-z0-9_-]{12,150}$/.test(key))return
    const query=(sql,...params)=>env.DB.prepare(sql).bind(...params)
    const inbox=await gymMailSettings(env,query)
    if(inbox.ownerId!==ownerId||inbox.verified!==email||inbox.alerts)return
    const cipher=await sealSender(env,inbox,key)
    if(await openSender(env,{...inbox,alerts:{resend_cipher:cipher}})!==key)return
    await query(
      "INSERT OR IGNORE INTO gym_mail_alerts(owner_id,address_hash,consented,state,last_action,resend_cipher,last_result) "+
      "SELECT m.id,?,1,'on',?,?,'accepted' FROM members m JOIN gym_google g ON g.member_id=m.id "+
      "WHERE m.id=? AND m.role='owner' AND m.enabled=1 AND g.status='approved' AND g.email=?",
      inbox.addressHash,acceptedAt,cipher,ownerId,email).run()
  }catch{
    // A configuration error must never block login or expose a credential.
    console.error("Initial email configuration failed")
  }
}
async function sendResend(inbox,kind,id,key,from){
  const {subject,body,link}=mailContent(inbox,kind)
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),13000)
  try{
    const res=await fetch("https://api.resend.com/emails",{
      method:"POST",redirect:"manual",signal:controller.signal,
      headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"vyora-"+kind+"-"+id},
      body:JSON.stringify({from,to:[inbox.VYORA_OWNER_EMAIL],subject,text:body+"\n\nReview in Vyora\n"+link})
    })
    if(res.status===401)return "credentials"
    if(res.status===403)return "account"
    if(res.status===429)return "limited"
    if(!res.ok||res.redirected)return "failed"
    const json=await res.json()
    return typeof json.id==="string"&&json.id?"accepted":"failed"
  }catch{return controller.signal.aborted?"timeout":"unavailable"}finally{clearTimeout(timer)}
}
async function deliver(inbox,kind,id){
  if(hasResend(inbox))return sendResend(inbox,kind,id,inbox.RESEND_API_KEY,inbox.VYORA_MAIL_FROM)
  if(!inbox.verified||!inbox.alerts?.consented)return "off"
  if(!inbox.alerts.resend_cipher)return relayAlert(inbox,kind)
  let token
  try{token=await openSender(inbox,inbox)}catch{return "storage"}
  return sendResend(inbox,kind,id,token,"Vyora <onboarding@resend.dev>")
}
async function relayAlert(env,kind){
  if(!env.verified||!env.alerts?.consented)return "off"
  const {origin,link,subject,body}=mailContent(env,kind)
  const to=encodeURIComponent(env.verified).replace(/%40/g,"@")
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),14500)
  try{
    const response=await fetch("https://formsubmit.co/ajax/"+to,{
      method:"POST",redirect:"manual",signal:controller.signal,
      headers:{"Content-Type":"application/json",Accept:"application/json",Origin:new URL(origin).origin,Referer:origin},
      body:JSON.stringify({_subject:subject,_template:"box",_url:origin,message:body,"Review in Vyora":link})
    })
    if(response.status===429)return "limited"
    if(!response.ok||response.redirected)return "failed"
    const result=await response.json()
    if(/\b(activate|activation|confirm your form)\b/i.test(String(result.message||"")))return "confirm"
    return result.success===true||result.success==="true"?"accepted":"failed"
  }catch{return controller.signal.aborted?"timeout":"unavailable"}finally{clearTimeout(timer)}
}
async function notifyGymOwner(env,query,row,now){
  if(row.notified||!mailConfigured(env))return !!row.notified
  const claim=await query(
    "UPDATE gym_google SET retry_at=? WHERE request_id=? AND status='pending' AND notified=0 AND retry_at<=? RETURNING request_id",
    now+90,row.request_id,now
  ).first()
  if(!claim)return false
  try{
    const delivery=await deliver(env,"request",row.request_id)
    if(!hasResend(env))await query(
      "UPDATE gym_mail_alerts SET state=?,last_result=? WHERE owner_id=? AND consented=1 AND address_hash=? AND last_action=?",
      mailState(delivery),delivery,env.ownerId,env.addressHash,env.alerts.last_action).run()
    if(delivery!=="accepted")return false
    await query("UPDATE gym_google SET notified=1 WHERE request_id=?",row.request_id).run()
    return true
  }catch{return false}
}

async function gymMailSettings(env,query){
  const destination=await query(
    "SELECT m.id,i.email AS inbox,g.email AS verified FROM members m "+
    "LEFT JOIN gym_approval_inbox i ON i.owner_id=m.id "+
    "LEFT JOIN gym_google g ON g.member_id=m.id AND g.status='approved' "+
    "WHERE m.role=? AND m.enabled=1","owner"
  ).first()
  const address=destination?.verified||destination?.inbox||env.VYORA_OWNER_EMAIL
  const addressHash=destination?.verified?await sha(destination.verified.toLowerCase()):""
  const alerts=addressHash?await query("SELECT state,consented,resend_cipher,last_result,last_action FROM gym_mail_alerts WHERE owner_id=? AND address_hash=?",destination.id,addressHash).first():null
  return {
    RESEND_API_KEY:env.RESEND_API_KEY,VYORA_MAIL_FROM:env.VYORA_MAIL_FROM,VYORA_PUBLIC_URL:env.VYORA_PUBLIC_URL,
    VYORA_OWNER_EMAIL:destination?address:undefined,verified:destination?.verified,
    ownerId:destination?.id,addressHash,alerts,VYORA_MAIL_ENCRYPTION_KEY:env.VYORA_MAIL_ENCRYPTION_KEY
  }
}
async function ownerAlerts(env,query,m,data,now){
  const inbox=await gymMailSettings(env,query)
  if(m.role!=="owner"||m.id!==inbox.ownerId)return denied()
  if(data.operation==="off"){
    await query("UPDATE gym_mail_alerts SET consented=0,state='off',resend_cipher=NULL,last_result=NULL,last_action=? WHERE owner_id=?",now+1,m.id).run()
    return reply({state:"off"})
  }
  if(!inbox.verified||!inbox.VYORA_PUBLIC_URL||hasResend(inbox))
    return fail("Email setup requires the verified Google owner account.",409)
  if(data.operation==="connectResend"){
    if(!secretReady(env))return fail("Secure sender setup is unavailable.",503)
    if(data.permission!==sendPermission)return fail("Confirm your choice of sender first.")
    const provided=clean(data.sendingKey)
    if(!/^re_[A-Za-z0-9_-]{12,150}$/.test(provided))return fail("Enter a valid Resend sending key.")
    const reserved=await query(
      "INSERT INTO gym_mail_alerts(owner_id,address_hash,consented,state,last_action) VALUES(?,?,0,'off',?) "+
      "ON CONFLICT(owner_id) DO UPDATE SET last_action=excluded.last_action WHERE last_action<=? RETURNING owner_id",
      m.id,inbox.addressHash,now,now-60).first()
    if(!reserved)return fail("Please wait one minute before requesting another email.",429)
    const encrypted=await sealSender(env,inbox,provided)
    const result=await sendResend(inbox,"test",crypto.randomUUID(),provided,"Vyora <onboarding@resend.dev>")
    if(result!=="accepted")return fail(mailResults[result]||mailResults.failed,502)
    const saved=await query(
      "UPDATE gym_mail_alerts SET consented=1,state='on',address_hash=?,resend_cipher=?,last_result='accepted' WHERE owner_id=? AND last_action=?",
      inbox.addressHash,encrypted,m.id,now).run()
    if(!saved.meta.changes)return fail("Sender settings changed while the test was running. Refresh to check the current sender.",409)
    return reply({state:"on",message:mailResults.accepted})
  }
  const setup=data.operation==="setup"
  if(setup&&inbox.alerts?.resend_cipher)return fail("Disconnect the current sender first.",409)
  if(!setup&&data.operation!=="test")return fail("Choose an email action.")
  if(setup&&data.permission!==alertPermission)return fail("Confirm the email sharing notice to continue.",400)
  if(!setup&&!inbox.alerts?.consented)return fail("Enable notifications before sending a test.",409)
  const lock=setup?await query(
    "INSERT INTO gym_mail_alerts(owner_id,address_hash,consented,state,last_action) VALUES(?,?,1,'confirm',?) "+
    "ON CONFLICT(owner_id) DO UPDATE SET address_hash=excluded.address_hash,consented=1,state='confirm',last_result=NULL,last_action=excluded.last_action "+
    "WHERE last_action<=? RETURNING owner_id",m.id,inbox.addressHash,now,now-60).first():
    await query("UPDATE gym_mail_alerts SET last_action=? WHERE owner_id=? AND address_hash=? AND consented=1 AND last_action<=? RETURNING owner_id",
      now,m.id,inbox.addressHash,now-60).first()
  if(!lock)return fail("Please wait one minute before requesting another email.",429)
  const authorized=await gymMailSettings(env,query)
  const result=await deliver(authorized,setup?"setup":"test",crypto.randomUUID())
  const state=mailState(result)
  const saved=await query("UPDATE gym_mail_alerts SET state=?,last_result=? WHERE owner_id=? AND last_action=? AND consented=1",
    state,result,m.id,now).run()
  if(!saved.meta.changes)return fail("Email settings changed. Refresh and try again.",409)
  return reply({state,message:mailResults[result]||mailResults.failed})
}
async function googleEntry({action,env,data,mobile,request,query,now,login,throttle}){
  const ip=request.headers.get("CF-Connecting-IP")
  if(ip&&await throttle("google-address:"+ip,240))return fail("Too many attempts. Wait a few minutes.",429)
  if(action==="googleCode"){
    if(!mobile)return denied()
    const code=clean(data.code).replace(/[\s-]/g,"").toLowerCase()
    if(!/^[a-f0-9]{16}$/.test(code))return fail("Enter all 16 characters.")
    const row=await query("DELETE FROM gym_google_challenges WHERE digest=? AND kind='mobile' AND expires_at>? RETURNING member_id",await sha("code:"+code),now).first()
    if(!row)return fail("This code is invalid or expired. Try Google again.",403)
    const active=await query("SELECT m.* FROM members m JOIN gym_google g ON g.member_id=m.id WHERE m.id=? AND m.enabled=1 AND g.status='approved'",row.member_id).first()
    return active?login({...active,google:true}):invalid()
  }
  const client=clean(env.VYORA_GOOGLE_CLIENT_ID)
  if(!/^[0-9]+-[\w-]+\.apps\.googleusercontent\.com$/.test(client))
    return fail("Google access is awaiting gym setup. Existing members can use their gym login.",503)
  if(action==="googleStart"){
    if(!["continue","join","login","nativeJoin","nativeLogin"].includes(data.intent))return fail("Select a sign-in option.")
    // Check key availability before inviting the user to choose a Google account.
    try{await googleKeys(now)}catch(e){return verificationFailure(e)}
    const nonce=random()
    await env.DB.batch([
      query("DELETE FROM gym_google_challenges WHERE expires_at<=?",now),
      query("INSERT INTO gym_google_challenges(digest,kind,expires_at) VALUES(?,?,?)",await sha("nonce:"+nonce),data.intent,now+600)
    ])
    return reply({clientId:client,nonce})
  }
  let verified
  try{verified=await verifyGoogle(data.credential,client,now)}
  catch(e){return verificationFailure(e)}
  const gate=await query("DELETE FROM gym_google_challenges WHERE digest=? AND expires_at>? AND kind<>'mobile' RETURNING kind",await sha("nonce:"+verified.nonce),now).first()
  if(!gate)return fail("This Google sign-in expired. Please try again.",403)
  const joining=gate.kind==="join"||gate.kind==="nativeJoin"
  const {sub,email}=verified
  if(joining||gate.kind==="continue"){
    await query("INSERT OR IGNORE INTO gym_google(subject,request_id,email,status,created_at) VALUES(?,?,?,'pending',?)",sub,crypto.randomUUID(),email,now).run()
  }
  const row=await query("SELECT * FROM gym_google WHERE subject=?",sub).first()
  if(!row)return (joining||gate.kind==="continue")?fail("Unable to save your request. Please try again.",503):reply({stage:"unknown"})
  if(row.status==="denied")return reply({stage:"denied"})
  if(row.status==="pending"){
    const sent=await notifyGymOwner(await gymMailSettings(env,query),query,row,now)
    if(gate.kind==="continue"&&!mobile){
      // Browser proof of verified signup only. This is never a workout session.
      const ticket=random()
      await query("INSERT INTO gym_google_challenges(digest,kind,expires_at) VALUES(?,?,?)",
        await sha("wait:"+ticket),"wait:"+row.request_id,now+86400).run()
      return reply({stage:"pending",sent},200,ticket)
    }
    return reply({stage:"pending",sent})
  }
  if(row.status!=="approved"||!row.member_id)return denied()
  // This link is determined solely by the verified subject and the stored approval.
  const member=await query("SELECT m.* FROM members m JOIN gym_google g ON g.member_id=m.id WHERE m.id=? AND m.enabled=1 AND g.subject=? AND g.status='approved'",row.member_id,sub).first()
  if(!member)return reply({stage:"paused"})
  if(joining)return reply({stage:"approved"})
  if(gate.kind==="nativeLogin"){
    const code=random().slice(0,16)
    await query("INSERT INTO gym_google_challenges(digest,kind,expires_at,member_id) VALUES(?,'mobile',?,?)",await sha("code:"+code),now+120,member.id).run()
    return reply({stage:"device",code:code.toUpperCase().match(/.{4}/g).join("-")})
  }
  return login({...member,google:true})
}

async function reviewMembership({action,env,data,m,query,now}){
  if(m.role!=="owner")return fail("Gym owner access required.",403)
  if(action==="ownerAlerts")return ownerAlerts(env,query,m,data,now)
  if(action==="requestInbox"){
    const email=clean(data.email)
    if(email.length>254||!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email))return fail("Enter one valid notification address.")
    const {verified}=await gymMailSettings(env,query)
    if(verified&&verified.toLowerCase()!==email.toLowerCase())return fail("Use the verified gym owner email address.",403)
    await query("INSERT INTO gym_approval_inbox(owner_id,email) VALUES(?,?) ON CONFLICT(owner_id) DO UPDATE SET email=excluded.email",m.id,email).run()
    return reply({ok:true})
  }
  if(action==="joinRequests"){
    const result=await env.DB.prepare("SELECT request_id,email,created_at,notified FROM gym_google WHERE status='pending' ORDER BY created_at ASC LIMIT 100").all()
    const inbox=await gymMailSettings(env,query)
    const delivery=hasResend(inbox)?"managed":inbox.verified?(inbox.alerts?.state||"off"):"unavailable"
    const provider=hasResend(inbox)?"Managed":inbox.alerts?.resend_cipher?"Resend":inbox.alerts?.consented?"FormSubmit":null
    return reply({requests:result.results,inbox:inbox.VYORA_OWNER_EMAIL||"",delivery,configured:delivery==="managed"||delivery==="on",
      provider,senderSetup:!!inbox.verified&&secretReady(env)&&!hasResend(inbox),
      detail:mailResults[inbox.alerts?.last_result]||""})
  }
  const id=clean(data.id)
  if(!id||!["approve","decline"].includes(data.decision))return fail("Select a pending membership request.")
  if(data.decision==="decline"){
    const out=await query("UPDATE gym_google SET status='denied',decided_by=?,decided_at=? WHERE request_id=? AND status='pending'",m.id,now,id).run()
    return out.meta.changes?reply({ok:true}):fail("This request has already been reviewed.",409)
  }
  const userId=crypto.randomUUID()
  const username="google-"+random().slice(0,20)
  // Provision a random internal identifier. The verified Google subject is the only
  // link to an existing Google membership. An email match never links a password account.
  const changes=await env.DB.batch([
    query("INSERT INTO members(id,username,role,salt,password_hash,vault,created_at) SELECT ?,?,'member',?,?,?,? FROM gym_google WHERE request_id=? AND status='pending'",
      userId,username,random(),random(),random(),now,id),
    query("UPDATE gym_google SET status='approved',member_id=?,decided_by=?,decided_at=? WHERE request_id=? AND status='pending'",userId,m.id,now,id)
  ])
  return changes[0].meta.changes===1&&changes[1].meta.changes===1?reply({ok:true}):fail("This request has already been reviewed.",409)
}
