import test from "node:test"
import assert from "node:assert/strict"
import {randomUUID} from "node:crypto"
import {localGym} from "./local-gym.mjs"
import worker from "../worker/index.mjs"

test("Google membership requires a verified account, gym approval, and an active membership",async()=>{
  const setup=randomUUID(),pw=randomUUID(),client="12345-example.apps.googleusercontent.com"
  const env={...localGym(setup),VYORA_GOOGLE_CLIENT_ID:client,RESEND_API_KEY:"test-only",VYORA_PUBLIC_URL:"https://gym.example",VYORA_MAIL_FROM:"test@gym.example"}
  const key=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",hash:"SHA-256",modulusLength:2048,publicExponent:new Uint8Array([1,0,1])},true,["sign","verify"])
  const jwk={...await crypto.subtle.exportKey("jwk",key.publicKey),kid:"local-test-key",use:"sig",alg:"RS256"}
  const oldFetch=globalThis.fetch
  const emails=[]
  let rejectEmail=false
  globalThis.fetch=async (url,init)=>{
    if(url?.url==="https://www.googleapis.com/oauth2/v3/certs")return Response.json({keys:[jwk]})
    if(url==="https://api.resend.com/emails"){
      if(rejectEmail)return Response.json({error:"test"},{status:503})
      emails.push(JSON.parse(init.body));return Response.json({id:"mock"})
    }
    throw Error("Unexpected fetch")
  }
  async function call(action,body,cookie="",status=200,native=false){
    const res=await worker.fetch(new Request("https://gym.example/api/gym/"+action,{
      method:"POST",headers:{"Content-Type":"application/json","X-Vyora-Client":"1",cookie,...(native?{"X-Vyora-Native":"1"}:{})},
      body:JSON.stringify(body)
    }),env)
    const payload=await res.json()
    assert.equal(res.status,status,action+" "+(payload.error||""))
    assert.match(res.headers.get("cache-control"),/no-store/)
    return {...payload,cookie:res.headers.get("set-cookie")?.split(";")[0]}
  }
  const encode=v=>Buffer.from(JSON.stringify(v)).toString("base64url")
  async function credential(intent,claims={}){
    const start=await call("googleStart",{intent})
    const now=Math.floor(Date.now()/1000)
    const header=encode({alg:"RS256",kid:jwk.kid})
    const payload=encode({nonce:start.nonce,iat:now,exp:now+300,iss:"https://accounts.google.com",aud:client,sub:"132456",email:"member@example.test",email_verified:true,...claims})
    const part=header+"."+payload
    const sig=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key.privateKey,new TextEncoder().encode(part))
    return part+"."+Buffer.from(sig).toString("base64url")
  }
  const google=async(intent,claims={},status=200)=>call("googleFinish",{credential:await credential(intent,claims)},"",status)
  try{
    const early={sub:"123456780",email:"pending@example.test"}
    const queued=await google("join",early)
    assert.equal(queued.stage,"pending")
    assert.equal(queued.sent,false)
    assert.ok(!queued.user&&!queued.cookie)
    assert.equal((await google("login",early)).stage,"pending")
    assert.equal(emails.length,0)
    const owner=await call("activate",{code:setup,username:"gymowner",password:pw})
    const account=owner.user.id
    const admin=(action,body={},status=200)=>call(action,{...body,account},owner.cookie,status)
    const review=(id,decision,status=200)=>admin("reviewRequest",{id,decision},status)
    const waiting=await admin("joinRequests")
    assert.equal(waiting.configured,false)
    assert.equal(waiting.requests[0].email,early.email)
    await review(waiting.requests[0].request_id,"decline")
    assert.equal((await google("login",early)).stage,"denied")
    await call("requestInbox",{account,email:"other@gym.example"},"",401)
    await admin("requestInbox",{email:"owner@gym.example"})
    assert.equal((await google("login")).stage,"unknown")
    assert.equal(emails.length,0)
    await google("join",{aud:"wrong"},403)
    await google("join",{email_verified:false},403)
    await google("join",{exp:0},403)
    await google("join",{iss:"not-google"},403)
    await google("join",{nonce:"invalid"},403)
    await google("join",{azp:"another-app"},403)
    const tampered=(await credential("login")).split(".")
    tampered[1]=encode({...JSON.parse(Buffer.from(tampered[1],"base64url")),sub:"changed"})
    await call("googleFinish",{credential:tampered.join(".")},"",403)
    const replay=await credential("join")
    const pending=await call("googleFinish",{credential:replay,role:"owner"})
    assert.equal(pending.stage,"pending")
    assert.ok(!pending.user&&!pending.cookie&&pending.sent)
    await call("googleFinish",{credential:replay},"",403)
    assert.equal((await google("join")).stage,"pending")
    assert.equal((await google("login")).stage,"pending")
    assert.equal(emails.length,1)
    assert.equal(emails[0].to[0],"owner@gym.example")
    assert.ok(emails[0].text.includes("?review=members#settings"))
    const requests=(await admin("joinRequests")).requests
    assert.equal(requests.length,1)
    const id=requests[0].request_id
    await call("reviewRequest",{account,id,decision:"approve"},"",401)
    await review(id,"approve")
    await review(id,"approve",409)
    const member=await google("login")
    assert.ok(member.cookie)
    assert.equal(member.user.role,"member")
    assert.equal(member.user.google,true)
    assert.equal((await call("session",{},member.cookie)).user.google,true)
    assert.equal((await admin("members")).members[0].google,true)
    await admin("reset",{id:member.user.id,password:randomUUID()},400)
    await call("password",{account:member.user.id,current:"old",password:randomUUID()},member.cookie,400)
    assert.equal((await google("login")).user.id,member.user.id)
    await call("joinRequests",{account:member.user.id},member.cookie,403)
    await call("reviewRequest",{account:member.user.id,id,decision:"approve"},member.cookie,403)
    await call("requestInbox",{account:member.user.id,email:"other@gym.example"},member.cookie,403)
    const offline=await google("nativeLogin")
    assert.ok(!offline.cookie&&offline.code)
    const auth=await call("googleCode",{code:offline.code},"",200,true)
    assert.equal(auth.user.id,member.user.id)
    assert.ok(auth.token)
    await call("googleCode",{code:offline.code},"",403,true)
    await admin("access",{id:member.user.id,enabled:false})
    assert.equal((await google("login")).stage,"paused")
    await call("check",{account:member.user.id},member.cookie,401)
    await admin("access",{id:member.user.id,enabled:true})
    assert.equal((await google("login")).user.id,member.user.id)
    rejectEmail=true
    const other={sub:"654321",email:"other@example.test"}
    const failedMail=await google("join",other)
    assert.ok(!failedMail.sent&&!failedMail.cookie)
    const second=(await admin("joinRequests")).requests[0]
    assert.equal(second.email,other.email)
    await review(second.request_id,"decline")
    assert.equal((await google("login",other)).stage,"denied")
    assert.equal((await admin("joinRequests")).requests.length,0)
  }finally{globalThis.fetch=oldFetch}
})

test("A missing Google client ID leaves gym password access available",async()=>{
  const setup=randomUUID(), env=localGym(setup)
  const res=await worker.fetch(new Request("https://gym.example/api/gym/googleStart",{
    method:"POST",headers:{"Content-Type":"application/json","X-Vyora-Client":"1"},
    body:JSON.stringify({intent:"login"})
  }),env)
  assert.equal(res.status,503)
  assert.match((await res.json()).error,/gym login/)
})
