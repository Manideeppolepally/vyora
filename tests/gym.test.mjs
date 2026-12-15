import test from "node:test"
import assert from "node:assert/strict"
import service from "../worker/index.mjs"
import { localGym } from "./local-gym.mjs"
import { randomUUID } from "node:crypto"
test("Gym setup, access, profiles and session revocation", async () => {
  const code = randomUUID(),
    password = randomUUID()
  const env = localGym(code)
  async function call(action, body = {}, cookie = "", expected = 200, extra = {}) {
    const response = await service.fetch(
      new Request("https://test.local/api/gym/" + action, {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json", "X-Vyora-Client": "1", cookie, ...extra },
      }),
      env,
    )
    const data = await response.json()
    assert.equal(response.status, expected, action + " " + (data.error || ""))
    assert.match(response.headers.get("cache-control"), /no-store/)
    assert.equal(data.password_hash, undefined)
    return { data, cookie: response.headers.get("set-cookie") || "" }
  }
  const creds = { username: "owner", password }
  await call("activate", creds, "", 403)
  await call("create", creds, "", 401)
  const owner = await call("activate", { ...creds, code })
  assert.match(owner.cookie, /HttpOnly; Secure; SameSite=Lax/)
  const auth = owner.cookie.split(";")[0],
    account = owner.data.user.id
  await call("activate", { ...creds, username: "ownerTwo", code }, "", 409)
  await call("create", { account, username: "test", password, role: "owner" }, auth, 201)
  await call("create", { account, username: "TEST", password }, auth, 409)
  const list = (await call("members", { account }, auth)).data.members
  assert.equal(list.length, 1)
  assert.deepEqual(Object.keys(list[0]).sort(), ["enabled", "id", "name", "username"])
  const id = list[0].id,
    member = await call("login", { username: "Test", password })
  const token = member.cookie.split(";")[0]
  assert.equal(member.data.user.role, "member")
  assert.notEqual(member.data.user.vault, owner.data.user.vault)
  await call("members", { account: id }, token, 403)
  await call("access", { account: id, id: account, enabled: false }, token, 403)
  await call("reset", { account: id, id, password }, token, 403)
  await call("profile", { account, name: "cross account", photo: "" }, token, 401)
  await call("profile", { account: id, name: "bad", photo: "javascript:invalid" }, token, 400)
  await call("profile", { account: id, name: "Jane", photo: "" }, token)
  assert.equal((await call("session", {}, token)).data.user.name, "Jane")
  await call("access", { id, account, enabled: false }, auth)
  await call("check", { account: id }, token, 401)
  await call("login", { username: "test", password }, "", 403)
  await call("access", { id, account, enabled: true }, auth)
  const replacement = randomUUID()
  await call("reset", { id, account, password: replacement }, auth)
  await call("login", { username: "test", password }, "", 403)
  const native = { "X-Vyora-Native": "1" }
  const fresh = await call("login", { username: "test", password: replacement }, "", 200, native)
  assert.equal(fresh.data.user.vault, member.data.user.vault)
  native["X-Vyora-Session"] = fresh.data.token
  await call("check", { account: id }, "", 200, native)
  await call("password", { account: id, current: replacement, password: randomUUID() }, "", 200, native)
  await call("logout", {}, "", 200, native)
  await call("check", { account: id }, "", 401, native)
  await call("logout", {}, auth)
  assert.equal((await call("session", {}, auth)).data.user, null)
  assert.notEqual(
    env.DB.prepare("SELECT password_hash FROM members WHERE id=?").bind(account).first().password_hash,
    password,
  )
})
