// This hosted checkout includes the exported Next application. Keep the original
// page module in app/ and rebuild the deployed page with each access update.
import {readFileSync,writeFileSync,renameSync,existsSync,cpSync,readdirSync} from "node:fs"
import {createHash} from "node:crypto"
import {Script} from "node:vm"
import assert from "node:assert/strict"
const read=file=>readFileSync(file,"utf8")
const write=writeFileSync
const dir="dist/client/_next/static/chunks/app/"
const file="app/page-v5.js"
const previous=read("dist/client/index.html").match(/chunks\/app\/(page-[0-9a-f]+\.js)/)[1]
if (!existsSync(file)) {
  assert.equal(previous,"page-81261627974cf95f.js")
  renameSync(dir+previous,file)
}
function changePublicJS(code,ui){
  const once=(what,value)=>{
    if(!code.includes(what)||code.indexOf(what)!==code.lastIndexOf(what))throw Error("Vyora version mismatch: "+what.slice(0,54))
    code=code.replace(what,()=>value)
  }
  const start='function sh({enter:e,activation:s,leave:t,notice:n}){'
  const kit='{jsx:a.jsx,jsxs:a.jsxs,useState:r.useState,useRef:r.useRef,useEffect:r.useEffect,Btn:eS,Modal:eD,Username:sd,Password:sc,useAccount:sl,api:so,native:sa,origin:"https://vyora.srimanbachu-9149.chatgpt.site"}'
  once(start,"\n"+ui+"\n"+'function sh(props){return props.activation?(0,a.jsx)(vyoraOwnerSetup,props):(0,a.jsx)(VyoraEntry,{...props,kit:'+kit+'})}'+start.replace("function sh(","function vyoraOwnerSetup("))
  // Keep the original sign-out handler and pending state. Place the action
  // with Edit profile, before the optional owner and password controls.
  const logoutStart=code.indexOf('(0,a.jsxs)("button",{disabled:c,onClick:async()=>{d(!0),i("");try{await s()}')
  const logoutEnd='c?"Logging out…":"Log out"]})'
  const end=code.indexOf(logoutEnd,logoutStart)
  assert.ok(logoutStart>=0&&end>logoutStart,"Profile logout control missing")
  const logout=code.slice(logoutStart,end+logoutEnd.length)
  once(','+logout,'')
  const edit='(0,a.jsx)(sB.A,{}),"Edit profile"]})'
  const profileStyle='(0,a.jsx)("style",{children:'+JSON.stringify(read("app/profile-actions.css"))+'})'
  once(edit,edit+','+profileStyle+','+logout.replace('{disabled:c,','{className:"profile-logout",type:"button","aria-busy":c,disabled:c,'))
  const mount='(0,a.jsxs)("div",{className:"account-actions",'
  once(mount,'(0,a.jsx)(VyoraReview,{kit:'+kit+'}),!e.google&&'+mount)
  const reset='(0,a.jsxs)(eS,{variant:"outline",disabled:x,onClick:()=>d("password")'
  once(reset,'!h.google&&'+reset)
  once('title:"@"+h.username,close:b','title:h.google?h.name:"@"+h.username,close:b')
  once('children:e.name||e.username}),(0,a.jsxs)("div",{className:"role-caption"', 'children:e.name||(e.google?"Google member":e.username)}),(0,a.jsxs)("div",{className:"role-caption"')
  once('e.name&&(0,a.jsxs)("span",{children:["@",e.username]})','!e.google&&e.name&&(0,a.jsxs)("span",{children:["@",e.username]})')
  once('e.name&&(0,a.jsxs)("small",{children:["@",e.username]})','e.google?(0,a.jsx)("small",{children:"Google"}):e.name&&(0,a.jsxs)("small",{children:["@",e.username]})')
  return code
}

const page=changePublicJS(read(file),read("app/google-entry.js"))
new Script(page)
const launch=read("app/dawn.js")
new Script(launch)
const dawn=read("app/dawn.css")+'</style><script>'+launch+'</script>'
const digest=createHash("sha256").update(page).update(dawn).digest("hex").slice(0,16)
const name="page-"+digest+".js"
write(dir+name,page)
for (const file of ["index.html","index.txt","__next.__PAGE__.txt","sw.js"]) {
  const path="dist/client/"+file
  const input=read(path)
  assert.ok(input.includes(previous))
  let value=input.replaceAll(previous,name)
  if(file==="index.html"){
    const splash='<style id="vyora-dawn">'+dawn
    const old=/<style id="vyora-dawn">[\s\S]*?<\/style>(?:<script>[\s\S]*?<\/script>)?/
    value=old.test(value)?value.replace(old,()=>splash):value.replace("</head>",()=>splash+"</head>")
    assert.ok(value.includes(splash))
  }
  if(file==="sw.js"){
    // The exported service worker can start with a blank line.
    const cacheName="const name='vyora-"+digest+"';"
    value=value.replace(/^const name='[^']+';/m,cacheName)
    assert.ok(value.includes(cacheName),"Offline cache must match the deployed page")
    const assets=JSON.parse(value.match(/const assets=(\[.*\]);/)[1])
    assert.equal(assets.filter(x=>x.startsWith("/photos/positions/")).length,144)
    assert.ok(assets.includes("/_next/static/chunks/app/"+name))
    for(const path of assets)assert.ok(existsSync("dist/client"+(path==="/" ? "/index.html" : path)),path)
  }
  write(path,value)
}
// Preserve the inline entry response for /gym-owner and the public app shell.
const src=read("worker/index.mjs")
const marker="    if (env.ASSETS) {"
assert.equal(src.split(marker).length,2)
const headers={"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-cache","Referrer-Policy":"strict-origin-when-cross-origin","Cross-Origin-Opener-Policy":"same-origin-allow-popups","X-Robots-Tag":"noindex, nofollow"}
const entry='    if (path === "/" || path === "/gym-owner") {\n      return new Response('+JSON.stringify(read("dist/client/index.html"))+', {headers: '+JSON.stringify(headers)+'})\n    }\n'
write("dist/server/index.js",src.replace(marker,()=>entry+marker))
cpSync(".openai/hosting.json","dist/.openai/hosting.json")
for(const file of readdirSync("drizzle"))if(file.endsWith(".sql"))cpSync("drizzle/"+file,"dist/drizzle/"+file)
console.log("Built",name)
