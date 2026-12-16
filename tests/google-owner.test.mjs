import test from "node:test"
import assert from "node:assert/strict"
import {localGym} from "./local-gym.mjs"
import service from "../worker/index.mjs"
import {randomUUID} from "node:crypto"

test("Only the designated account can log in as the Google owner and review members", async t=>{
  const code=randomUUID(), client="123-owner.apps.googleusercontent.com"
  const env={...localGym(code),VYORA_GOOGLE_CLIENT_ID:client,VYORA_PUBLIC_URL:"https://gym.example"}
  const keys=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,hash:"SHA-256",publicExponent:new Uint8Array([1,0,1])},true,["sign","verify"])
  const jwk={...await crypto.subtle.exportKey("jwk",keys.publicKey),kid:"test-owner",use:"sig"}
  const messages=[]
  let activationNeeded=true
  let bounce=false
  const outbound=[]
  let alternateStatus=403
  t.mock.method(globalThis,"fetch",async (req,init)=>{
    if(req==="https://api.resend.com/emails"){
      outbound.push({...JSON.parse(init.body),authorization:init.headers.Authorization})
      return Response.json(alternateStatus===200?{id:randomUUID()}:{error:"rejected"},{status:alternateStatus})
    }
    if(typeof req==="string"&&req.startsWith("https://formsubmit.co/ajax/")){
      messages.push({url:req,headers:init.headers,body:JSON.parse(init.body)})
      if(bounce)return Response.json({error:"offline"},{status:503})
      return Response.json(activationNeeded?
        {success:"false",message:"This form needs Activation."}:
        {success:"true",message:"Submitted"})
    }
    assert.equal(req.url,"https://www.googleapis.com/oauth2/v3/certs")
    return Response.json({keys:[jwk]})
  })
  async function call(action,body={},status=200,cookie="",mobile=false){
    const r=await service.fetch(new Request("https://gym.example/api/gym/"+action,{
      method:"POST",headers:{"Content-Type":"application/json","X-Vyora-Client":"1",cookie,...(mobile?{"X-Vyora-Native":"1"}:{})},
      body:JSON.stringify(body)
    }),env)
    const data=await r.json()
    assert.equal(r.status,status,action+": "+(data.error||""))
    return {...data,cookie:r.headers.get("set-cookie")?.split(";")[0]}
  }
  const encode=x=>Buffer.from(JSON.stringify(x)).toString("base64url")
  async function google(intent,sub,email){
    const {nonce}=await call("googleStart",{intent})
    const now=Math.floor(Date.now()/1000)
    const data=encode({alg:"RS256",kid:jwk.kid})+"."+encode({sub,email,nonce,email_verified:true,iat:now,exp:now+300,aud:client,iss:"https://accounts.google.com"})
    const signature=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",keys.privateKey,new TextEncoder().encode(data))
    return call("googleFinish",{credential:data+"."+Buffer.from(signature).toString("base64url"),role:"owner"})
  }
  const admin=["1111","gym@example.test"], guest=["2222","member@example.test"]
  for(const who of [guest,admin])assert.equal((await google("join",...who)).stage,"pending")
  const rows=env.DB.prepare("SELECT subject,request_id FROM gym_google").all().results
  const target=rows.find(x=>x.subject===admin[0]).request_id
  const other=rows.find(x=>x.subject===guest[0]).request_id
  // An anonymous request can never set its own role. Simulate the previously
  // provisioned database record before testing the normal Google login path.
  await call("activate",{googleRequest:target,role:"owner"},400)
  const ownerId=randomUUID(), now=Math.floor(Date.now()/1000)
  env.DB.batch([
    env.DB.prepare("INSERT INTO members(id,username,role,salt,password_hash,vault,created_at,name) VALUES(?,?,'owner',?,?,?,?,?)")
      .bind(ownerId,"gym-owner",randomUUID(),randomUUID(),randomUUID(),now,"Gym owner"),
    env.DB.prepare("UPDATE gym_google SET status='approved',member_id=?,decided_by=?,decided_at=? WHERE request_id=? AND subject=? AND status='pending'")
      .bind(ownerId,ownerId,now,target,admin[0])
  ])
  await call("activate",{code,username:"newowner",password:randomUUID()},409)
  await call("login",{username:"gym-owner",password:randomUUID()},403)
  assert.equal((await google("login",guest[0],admin[1])).stage,"pending")
  const owner=await google("login",...admin)
  assert.ok(owner.cookie&&owner.user.google)
  assert.equal(owner.user.role,"owner")
  const account=owner.user.id
  assert.equal((await call("session",{},200,owner.cookie)).user.role,"owner")
  const pin=await google("nativeLogin",...admin)
  const native=await call("googleCode",{code:pin.code},200,"",true)
  assert.equal(native.user.id,account)
  assert.equal(native.user.role,"owner")
  const pending=await call("joinRequests",{account},200,owner.cookie)
  assert.deepEqual(pending.requests.map(r=>r.request_id),[other])
  await call("reviewRequest",{account,id:other,decision:"approve"},200,owner.cookie)
  const newMember=await google("login",...guest)
  assert.equal(newMember.user.role,"member")
  await call("joinRequests",{account:newMember.user.id},403,newMember.cookie)
  await call("access",{account,id:account,enabled:false},400,owner.cookie)
  assert.equal((await call("joinRequests",{account},200,owner.cookie)).requests.length,0)
  // Explicit, authenticated consent is required. A review link never grants access.
  const settings=async()=>call("joinRequests",{account},200,owner.cookie)
  const optIn={operation:"setup",permission:"formsubmit-owner-alerts-v1"}
  const update=(data,status=200)=>call("ownerAlerts",{...data,account},status,owner.cookie)
  const resetTimer=()=>env.DB.prepare("UPDATE gym_mail_alerts SET last_action=0").run()
  assert.equal((await settings()).inbox,admin[1])
  assert.equal((await settings()).delivery,"off")
  await call("ownerAlerts",optIn,401)
  await call("ownerAlerts",{account:newMember.user.id,...optIn},403,newMember.cookie)
  await call("requestInbox",{account,email:guest[1]},403,owner.cookie)
  await update({operation:"setup"},400)
  await update({operation:"test"},409)
  assert.equal(messages.length,0)
  assert.equal((await update({...optIn,email:guest[1]})).state,"confirm")
  assert.equal(messages.length,1)
  assert.equal(messages[0].url,"https://formsubmit.co/ajax/"+admin[1])
  await update({operation:"test"},429)
  resetTimer()
  activationNeeded=false
  assert.equal((await update({operation:"test"})).state,"on")
  assert.equal((await settings()).configured,true)
  const newcomer=["333333333333","private-person@example.test"]
  const first=await google("join",...newcomer)
  assert.ok(first.sent&&!first.cookie&&!first.user)
  assert.ok((await google("join",...newcomer)).sent)
  assert.equal(messages.length,3)
  const notification=messages[2]
  assert.equal(notification.body["Review in Vyora"],"https://gym.example/?review=members#settings")
  assert.equal(notification.url,"https://formsubmit.co/ajax/"+admin[1])
  assert.ok(!JSON.stringify(notification).includes(newcomer[1]))
  assert.ok(!JSON.stringify(notification).includes(newcomer[0]))
  const record=(await settings()).requests.find(row=>row.email===newcomer[1])
  assert.ok(record.notified)
  assert.ok(!JSON.stringify(notification).includes(record.request_id))
  await call("reviewRequest",{account,id:record.request_id,decision:"decline"},200,owner.cookie)
  assert.equal((await google("login",...newcomer)).stage,"denied")
  bounce=true
  const waiting=await google("join","4444","delayed@example.test")
  assert.equal(waiting.stage,"pending")
  assert.equal(waiting.sent,false)
  assert.equal((await settings()).delivery,"failed")
  assert.equal((await settings()).requests.length,1)
  assert.equal((await update({operation:"off"})).state,"off")
  await google("join","55555","another@example.test")
  assert.equal(messages.length,4)
  assert.equal((await settings()).delivery,"off")
  // Only the verified owner can connect the alternate service. Never use live keys here.
  env.VYORA_MAIL_ENCRYPTION_KEY="bc".repeat(32)
  const fake="re_"+randomUUID().replaceAll("-","")
  const connect={operation:"connectResend",sendingKey:fake,permission:"resend-owner-alerts-v1"}
  await call("ownerAlerts",{account:newMember.user.id,...connect},403,newMember.cookie)
  await update({...connect,permission:undefined},400)
  resetTimer()
  await update(connect,502)
  assert.equal((await settings()).delivery,"off")
  assert.equal(env.DB.prepare("SELECT resend_cipher FROM gym_mail_alerts").first().resend_cipher,null)
  resetTimer()
  alternateStatus=200
  const accepted=await update({...connect,email:"wrong@example.test"})
  assert.equal(accepted.state,"on")
  assert.equal((await settings()).provider,"Resend")
  assert.ok(!JSON.stringify([accepted,await settings()]).includes(fake))
  const cipher=env.DB.prepare("SELECT resend_cipher FROM gym_mail_alerts").first().resend_cipher
  assert.ok(cipher&&!cipher.includes(fake))
  assert.equal(outbound.at(-1).subject,"Vyora email alerts test")
  assert.deepEqual(outbound.at(-1).to,[admin[1]])
  await update({operation:"test"},429)
  resetTimer()
  assert.equal((await update({operation:"test"})).state,"on")
  assert.equal(outbound.at(-1).authorization,"Bearer "+fake)
  assert.ok((await google("join","67890","sample@example.test")).sent)
  assert.equal(outbound.at(-1).subject,"New Vyora membership request")
  assert.ok(!JSON.stringify(outbound).includes("sample@example.test"))
  assert.deepEqual(outbound.at(-1).to,[admin[1]])
  assert.equal(outbound.length,4)
  await google("join","67890","sample@example.test")
  assert.equal(outbound.length,4)
  assert.equal(messages.length,4)
  await update({operation:"off"})
  assert.equal(env.DB.prepare("SELECT resend_cipher FROM gym_mail_alerts").first().resend_cipher,null)
  assert.equal((await settings()).delivery,"off")
  assert.equal((await settings()).provider,null)
  await google("join","68888","nodelivery@example.test")
  assert.equal(outbound.length,4)

  // Isolate first-time provisioning from the opted-out gym. A browser can
  // never change the sender by submitting setup values in a request body.
  const acceptedAt=Math.floor(Date.now()/1000)-120
  const setup={key:fake,email:admin[1],ownerId:account,acceptedAt}
  env.VYORA_INITIAL_RESEND=JSON.stringify(setup)
  assert.equal((await settings()).delivery,"off")
  delete env.VYORA_INITIAL_RESEND
  await env.DB.prepare("DELETE FROM gym_mail_alerts").run()
  await call("session",{VYORA_INITIAL_RESEND:JSON.stringify(setup)})
  assert.equal((await settings()).delivery,"off")
  for(const bad of [{ownerId:newMember.user.id},{email:guest[1]},{acceptedAt:acceptedAt-3601},{key:"wrong"}]){
    env.VYORA_INITIAL_RESEND=JSON.stringify({...setup,...bad})
    assert.equal((await settings()).delivery,"off")
  }
  env.VYORA_INITIAL_RESEND=JSON.stringify(setup)
  const initialized=await settings()
  assert.equal(initialized.provider,"Resend")
  assert.equal(initialized.delivery,"on")
  assert.equal(outbound.length,4)
  assert.ok(!JSON.stringify(initialized).includes(fake))
  const sealed=env.DB.prepare("SELECT resend_cipher FROM gym_mail_alerts").first().resend_cipher
  assert.ok(sealed&&!sealed.includes(fake))
  delete env.VYORA_INITIAL_RESEND
  const joiner=["88881","fresh@example.test"]
  for(let attempt=0;attempt<2;attempt++)assert.ok((await google("join",...joiner)).sent)
  assert.equal(outbound.length,5)
  assert.deepEqual(outbound.at(-1).to,[admin[1]])
  assert.equal(outbound.at(-1).authorization,"Bearer "+fake)
  assert.equal(outbound.at(-1).subject,"New Vyora membership request")
  assert.ok(!JSON.stringify(outbound).includes(joiner[1]))
  const replacement="re_"+randomUUID().replaceAll("-","")
  alternateStatus=401
  await update({...connect,sendingKey:replacement},502)
  assert.equal(env.DB.prepare("SELECT resend_cipher FROM gym_mail_alerts").first().resend_cipher,sealed)
  assert.equal((await settings()).delivery,"on")
  alternateStatus=200
  resetTimer()
  assert.equal((await update({...connect,sendingKey:replacement})).state,"on")
  assert.ok((await google("join","88882","second@example.test")).sent)
  assert.equal(outbound.at(-1).authorization,"Bearer "+replacement)
  assert.equal(messages.length,4)

  // One Google action for every web user. The waiting cookie conveys no access.
  const before=outbound.length
  const person=["99981","waiting@example.test"]
  const firstVisit=await google("continue",...person)
  assert.equal(firstVisit.stage,"pending")
  assert.ok(firstVisit.cookie&&!firstVisit.user)
  const status=cookie=>call("membershipStatus",{},200,cookie)
  assert.equal((await status("")).stage,"idle")
  assert.equal((await status(firstVisit.cookie)).stage,"pending")
  assert.equal((await call("session",{},200,firstVisit.cookie)).user,null)
  await call("joinRequests",{account},401,firstVisit.cookie)
  const review=async(email,decision)=>{
    const pending=(await settings()).requests.filter(r=>r.email===email)
    assert.equal(pending.length,1)
    await call("reviewRequest",{account,id:pending[0].request_id,decision},200,owner.cookie)
  }
  assert.equal((await status(firstVisit.cookie)).stage,"pending")
  assert.equal(outbound.length,before+1)
  await review(person[1],"approve")
  const opened=await status(firstVisit.cookie)
  assert.equal(opened.user.role,"member")
  assert.ok(opened.cookie&&opened.cookie!==firstVisit.cookie)
  assert.equal((await status(firstVisit.cookie)).stage,"idle")
  assert.equal((await call("session",{},200,opened.cookie)).user.id,opened.user.id)
  assert.equal((await google("continue",...person)).user.id,opened.user.id)
  assert.equal((await google("continue",...admin)).user.role,"owner")
  assert.equal(outbound.length,before+1)
  const rejected=await google("continue","99982","denied@example.test")
  await review("denied@example.test","decline")
  assert.equal((await status(rejected.cookie)).stage,"denied")
  assert.equal((await google("continue","99982","denied@example.test")).stage,"denied")
  const cancelled=await google("continue","99983","left@example.test")
  await call("logout",{},200,cancelled.cookie)
  await review("left@example.test","approve")
  assert.equal((await status(cancelled.cookie)).stage,"idle")
})
