import test from "node:test"
import assert from "node:assert/strict"
import {localGym} from "./local-gym.mjs"
import service from "../worker/index.mjs"

test("Google sign-in works on Workers without redirect error mode and rejects redirects",async t=>{
  const NativeRequest=globalThis.Request
  // This matches the Request behavior of deployments without fetch_redirect_error.
  class LegacyRequest extends NativeRequest {
    constructor(input,init){
      if(init?.redirect==="error")throw new TypeError("Unsupported redirect mode")
      super(input,init)
    }
  }
  const url="https://www.googleapis.com/oauth2/v3/certs"
  const env={...localGym(crypto.randomUUID()), VYORA_GOOGLE_CLIENT_ID:"123-test.apps.googleusercontent.com"}
  const keys=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,hash:"SHA-256",publicExponent:new Uint8Array([1,0,1])},true,["sign","verify"])
  const jwk={...await crypto.subtle.exportKey("jwk",keys.publicKey),kid:"test-key",use:"sig"}
  const original=globalThis.fetch
  const messages=[]
  t.mock.method(console,"error",(...args)=>messages.push(args.join(" ")))
  globalThis.Request=LegacyRequest
  const responses=[
    new Response(null,{status:302,headers:{Location:"https://other.example"}}),
    new Response(null,{status:503}),
    Response.json({keys:[]}),
    Response.json({keys:[jwk]})
  ]
  const outbound=[]
  globalThis.fetch=async req=>{
    outbound.push([req.url,req.method,req.redirect])
    return responses.shift()
  }
  try{
    for(const status of [503,503,503,200,200]){
      const result=await service.fetch(new Request("https://gym.example/api/gym/googleStart",{
        method:"POST",headers:{"Content-Type":"application/json","X-Vyora-Client":"1"},
        body:JSON.stringify({intent:"join"})
      }),env)
      assert.equal(result.status,status)
      const data=await result.json()
      assert.equal(result.headers.get("set-cookie"),null)
      if(status===503)assert.ok(!data.nonce&&!data.clientId)
      else assert.match(data.nonce,/^[a-f0-9]{64}$/)
    }
    assert.deepEqual(outbound,Array.from({length:4},()=>[url,"GET","manual"]))
    assert.deepEqual(messages.map(m=>m.split(" ").at(-1)),["key_http_302","key_http_503","key_set_empty"])
  }finally{
    globalThis.fetch=original
    globalThis.Request=NativeRequest
  }
})
