import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {runInNewContext} from "node:vm"

// Exercise the shipped account card without signing out any real account.
const read=path=>readFileSync(new URL("../dist/client/"+path,import.meta.url),"utf8")
const chunk=read("index.html").match(/_next\/static\/chunks\/app\/page-[a-f0-9]+\.js/)[0]
const code=read(chunk)
const component=code.slice(code.indexOf("function tJ()"),code.indexOf("var tV=",code.indexOf("function tJ()")))
const jsx=(type,props)=>({type,...props})
function flatten(node){
  if(!node||typeof node!=="object")return []
  return [node,...[node.children].flat().flatMap(flatten)]
}
for(const role of ["owner","member"])for(const google of [true,false]){
  test("Profile logout for "+role+" via "+(google?"Google":"password"),async()=>{
    let calls=0
    const flags=[]
    const icon={A:"icon"}
    const context={
      a:{jsx,jsxs:jsx,Fragment:"fragment"},r:{useState:value=>[value,v=>flags.push(v)]},
      sl:()=>({user:{role,google,name:"Tester"},logout:async()=>{calls++}}),
      su:"avatar",tI:icon,p:icon,eS:"button",sB:icon,tY:icon,o:icon,tK:icon,tU:icon,
      VyoraReview:"review",eD:"modal",sd:"username",sc:"password",so:null,sa:false
    }
    const nodes=flatten(runInNewContext(component+";tJ()",context))
    const summary=nodes.find(x=>x.className==="profile-summary")
    const buttons=flatten(summary).filter(x=>x.type==="button")
    const matches=nodes.filter(x=>x.type==="button"&&x.children?.includes("Log out"))
    assert.equal(matches.length,1)
    const [logout]=matches
    assert.equal(buttons.at(-2).className,"edit-profile")
    assert.equal(buttons.at(-1),logout)
    assert.equal(logout.className,"profile-logout")
    assert.equal(logout.disabled,false)
    assert.ok(nodes.indexOf(logout)<nodes.findIndex(x=>x.type==="review"))
    assert.equal(nodes.some(x=>x.className==="account-actions"),!google)
    assert.equal(nodes.some(x=>x.className==="manage-members"),role==="owner")
    const style=nodes.find(x=>x.type==="style").children
    assert.match(style,/\.profile-logout\s*\{[^}]*min-height:\s*48px[^}]*background:\s*#cf2838[^}]*color:\s*#fff/)
    assert.match(style,/@media \(max-width: 760px\)[\s\S]*\.profile-logout\s*\{ width: 100%/)
    assert.equal(calls,0)
    await logout.onClick()
    assert.equal(calls,1)
    assert.deepEqual(flags,[true,"",false])
  })
}
