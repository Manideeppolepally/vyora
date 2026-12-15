const VYORA_ENTRY_CSS=".vyora-choice{display:flex;gap:4px;padding:4px;background:#18181d;border:1px solid #35353b;border-radius:18px}\n.vyora-choice button{flex:1;font-size:15px;min-height:44px;border-radius:14px;font-weight:650;color:#c7c7ce}\n.vyora-choice button[aria-pressed=true],.vyora-browser{background:var(--accent,#f5fa48);color:#101014}\n.vyora-entry .access-heading h1{font-size:clamp(32px,6vw,44px);line-height:1.08;overflow-wrap:anywhere}\n.vyora-google{display:grid;justify-items:center;min-width:0;gap:8px;color:#c7c7ce;font-size:14px}\n.vyora-google>div:first-child{width:100%;max-width:400px;min-width:0;overflow:hidden;border-radius:32px}\n.vyora-google>div:first-child:empty{display:none}\n.vyora-google>div:first-child>div{min-height:40px}\n.vyora-pin{font:600 clamp(16px,4.5vw,21px) monospace;letter-spacing:.02em;text-align:center;padding:16px 4px;border-radius:14px;background:#202026;color:var(--accent,#f5fa48)}\n.vyora-browser{display:block;padding:16px;text-align:center;font-size:16px;font-weight:700;text-decoration:none;border-radius:15px}\n.vyora-entry .access-help{min-height:44px;font-size:14px}\n.vyora-entry .access-right{min-width:0}.vyora-entry .access-form{max-width:400px}.vyora-entry .access-help{color:#f3f4a6}.vyora-entry .access-heading p{max-width:390px}.vyora-entry .vyora-help{justify-self:center;width:100%;color:#b9b9c4;font-size:14px;text-align:center;line-height:1.55;margin-top:-8px}.vyora-help summary{cursor:pointer;list-style:none;padding:7px}.vyora-help summary::-webkit-details-marker{display:none}.vyora-help summary:hover,.vyora-choice button:not([aria-pressed=true]):hover{color:white}.vyora-help p{padding:6px 4px}.vyora-help[open]{border:1px solid #35353b;border-radius:16px;padding:8px 14px;background:#18181d}.vyora-google{width:100%}.vyora-choice button:focus-visible,.vyora-help summary:focus-visible{outline:2px solid white;outline-offset:2px}.vyora-entry .access-help:last-child{border-top:1px solid #2b2b32;padding-top:15px;margin-top:-8px}\n@media(max-width:760px){.vyora-entry .access-image{height:clamp(148px,32svh,355px)}.vyora-entry .access-form{gap:16px}.vyora-entry .access-right{padding-bottom:max(20px,env(safe-area-inset-bottom))}}\n@media(max-height:650px) and (max-width:760px){.vyora-entry .access-image{height:132px}.vyora-entry .access-form{gap:12px}.vyora-entry .access-heading h1{font-size:30px}}"
function vyoraQuery(key){return new URLSearchParams(window.location.search).get(key)}
function vyoraRememberLogin(){try{localStorage.setItem("vyora.hasLogin","1")}catch{}}
function vyoraScreenMode(notice){
  if(vyoraQuery("review")==="members")return "login"
  const app=vyoraQuery("appLogin")
  if(app==="login"||app==="join")return app
  try{if(notice||localStorage.getItem("vyora.hasLogin")==="1")return "login"}catch{}
  return notice?"login":"join"
}
let vyoraGoogleLoader=null
function vyoraLoadGoogle(){
  if(window.google?.accounts?.id)return Promise.resolve(window.google.accounts.id)
  if(vyoraGoogleLoader)return vyoraGoogleLoader
  vyoraGoogleLoader=new Promise((resolve,reject)=>{
    const script=document.createElement("script")
    const fail=()=>{clearTimeout(timer);script.remove();vyoraGoogleLoader=null;reject(Error("Google did not load. Check your connection and retry."))}
    const timer=setTimeout(fail,14000)
    script.src="https://accounts.google.com/gsi/client"
    script.async=true
    script.referrerPolicy="strict-origin-when-cross-origin"
    script.onerror=fail
    script.onload=()=>{clearTimeout(timer);const id=window.google?.accounts?.id;if(id)resolve(id);else fail()}
    document.head.appendChild(script)
  })
  return vyoraGoogleLoader
}
function VyoraEntry({kit,enter,notice}){
  const {jsx:h,jsxs:hs,useEffect,useState,useRef,api,Username,Password,Btn,native,origin}=kit
  const [mode,modeSet]=useState(()=>vyoraScreenMode(notice))
  const [busy,wait]=useState(false),[ready,setReady]=useState(false),[error,warn]=useState(notice||"")
  const [info,update]=useState(null),[retry,reload]=useState(0)
  const target=useRef(null)
  const review=vyoraQuery("review")==="members"
  const pairing=["login","join"].includes(vyoraQuery("appLogin"))
  const join=mode==="join",legacy=mode==="password"
  function switchTo(next){
    update(null);warn("");setReady(false);modeSet(next);reload(v=>v+1)
  }
  function finish(r){
    if(r.user){vyoraRememberLogin();enter(r.user);return}
    if(!r.stage)throw Error("Sign-in was not completed.")
    if(["pending","approved","device"].includes(r.stage))vyoraRememberLogin()
    update(r);warn("")
  }
  useEffect(()=>{
    if(legacy||native||info)return
    let active=true,submitting=false,timer
    const holder=target.current
    setReady(false)
    async function makeButton(){
      try{
        const intent=pairing?(join?"nativeJoin":"nativeLogin"):mode
        const config=await api("googleStart",{intent})
        if(!active)return
        const g=await vyoraLoadGoogle()
        if(!active||!holder)return
        g.initialize({client_id:config.clientId,nonce:config.nonce,auto_select:false,ux_mode:"popup",
          callback:async result=>{
            if(!active||submitting)return
            submitting=true;wait(true);warn("")
            try{
              if(!result.credential)throw Error("Please choose a Google account.")
              const out=await api("googleFinish",{credential:result.credential})
              if(active)finish(out)
            }catch(e){if(active){holder.replaceChildren();setReady(false);warn(e.message)}}
            finally{if(active)wait(false)}
          }})
        holder.replaceChildren()
        const width=Math.max(200,Math.min(400,Math.floor(holder.clientWidth||holder.parentElement?.clientWidth||260)))
        g.renderButton(holder,{type:"standard",theme:"outline",size:"large",shape:"pill",
          text:join?"signup_with":"signin_with",logo_alignment:"left",width})
        setReady(true)
        timer=setTimeout(()=>{if(active&&!submitting)reload(v=>v+1)},540000)
      }catch(e){if(active)warn(e.message)}
    }
    void makeButton()
    return ()=>{active=false;clearTimeout(timer);holder?.replaceChildren()}
  },[mode,retry,info])
  async function manual(event){
    event.preventDefault()
    if(busy)return
    const fields=new FormData(event.currentTarget)
    wait(true);warn("")
    try{
      const out=legacy?await api("login",{username:fields.get("username"),password:fields.get("password")}):await api("googleCode",{code:fields.get("code")})
      finish(out)
    }catch(e){warn(e.message)}finally{wait(false)}
  }
  const stage=info?.stage
  const screens={
    pending:["Awaiting approval",info?.sent?"Your request was sent to the gym owner. Once approved, log in with the same Google account.":"Your request is saved. Ask the gym owner to review it in Profile → Membership requests."],
    approved:["You’re approved","Log in with the same Google account to open your workouts."],
    unknown:["New to Vyora?","This Google account hasn’t requested membership yet. Create an account to ask the gym owner for access."],
    paused:["Access paused","Ask the gym owner to reactivate your membership."],
    denied:["Request declined","Please contact the gym owner if you think this was a mistake."],
    device:["Return to the app","Enter this one-time code in the Vyora app within two minutes. Keep it private."]
  }
  const [title,copy]=screens[stage]||(legacy?[review?"Gym owner login":"Gym login",review?"Log in as the gym owner to review new members.":"Use your existing gym username and password."]:
    join?["Create account","Sign up with Google to request access. Your gym owner will review your membership."]:
    review?["Gym owner login","Sign in with your gym owner Google account to review membership requests."]:
    ["Welcome back","Log in with the Google account your gym approved."])
  const link=(label,to)=>h("button",{type:"button",className:"access-help",disabled:busy,onClick:()=>switchTo(to),children:label})
  const toggle=(label,to)=>h("button",{type:"button",disabled:busy,"aria-pressed":mode===to,onClick:()=>switchTo(to),children:label})
  return hs("div",{className:"access-page vyora-entry",children:[
    h("style",{children:VYORA_ENTRY_CSS}),
    hs("div",{className:"access-image",children:[
      h("img",{src:"/login.webp",alt:"",fetchPriority:"high"}),
      hs("div",{className:"access-brand",children:[h("img",{src:"/logo.svg",alt:""}),"vyora"]})
    ]}),
    h("div",{className:"access-right",children:hs("form",{method:"post",className:"access-form",onSubmit:legacy||(native&&!join&&!info)?manual:e=>e.preventDefault(),children:[
      !legacy&&!info&&hs("div",{className:"vyora-choice",role:"group","aria-label":"Member access",children:[toggle("Sign up","join"),toggle("Log in","login")]}),
      hs("div",{className:"access-heading","aria-live":"polite",children:[hs("h1",{children:[title,h("em",{children:"."})]}),h("p",{children:copy})]}),
      stage==="device"&&h("output",{className:"vyora-pin",children:info.code}),
      info&&stage!=="device"&&h(Btn,{type:"button",onClick:()=>switchTo(stage==="unknown"?"join":"login"),children:stage==="unknown"?"Create account":"Go to login"}),
      info&&stage==="device"&&link("Get a new code","login"),
      !info&&legacy&&h(Username,{}),!info&&legacy&&h(Password,{}),
      !info&&legacy&&h(Btn,{type:"submit",disabled:busy,children:busy?"Logging in…":"Log in"}),
      !legacy&&!native&&!info&&hs("div",{className:"vyora-google",children:[
        h("div",{ref:target,"aria-label":join?"Sign up with Google":"Sign in with Google",style:{pointerEvents:busy?"none":"auto"}}),
        (busy||(!ready&&!error))&&h("div",{role:"status",children:busy?"Checking account…":"Connecting to Google…"})
      ]}),
      !legacy&&native&&!info&&h("a",{className:"vyora-browser",target:"_blank",rel:"noopener noreferrer",href:origin+"/?appLogin="+mode,children:join?"Sign up with Google":"Continue with Google"}),
      !legacy&&native&&!info&&!join&&hs("label",{className:"credential",children:["Code from your browser",h("input",{style:{border:"1px solid #43434a",borderRadius:12,padding:14,width:"100%",fontSize:16,background:"#17171a",color:"white"},name:"code",placeholder:"XXXX-XXXX-XXXX-XXXX",autoComplete:"one-time-code",required:true,maxLength:22})]}),
      !legacy&&native&&!info&&!join&&h(Btn,{type:"submit",disabled:busy,children:busy?"Verifying…":"Finish login"}),
      error&&h("p",{role:"alert",className:"access-error",children:error}),
      error&&!ready&&!native&&!legacy&&!info&&link("Retry Google",mode),
      !legacy&&!native&&!info&&ready&&h("details",{className:"vyora-help",children:[h("summary",{children:"Trouble with Google?"},"summary"),h("p",{children:"Open Vyora in Safari or Chrome and allow pop-ups. If Google says this site is blocked, ask the gym owner to authorize the Vyora address in Google Cloud."},"help"),h("button",{className:"access-help",type:"button",disabled:busy,onClick:()=>switchTo(mode),children:"Retry Google"},"retry")]}),
      !pairing&&!info&&(legacy?link("Back to Google login","login"):link("Log in with a gym username","password")),
      pairing&&!info&&h("small",{children:"After signing in, return to the Vyora app."})
    ]},mode)})
  ]})
}
function VyoraReview({kit}){
  const {jsx:h,jsxs:hs,useState,useEffect,Btn,Modal,useAccount}=kit
  const {user,request}=useAccount()
  const [open,setOpen]=useState(()=>vyoraQuery("review")==="members")
  const [prefs,config]=useState(null),[saved,save]=useState(false)
  const [consent,allow]=useState(false),[feedback,report]=useState("")
  async function connectSender(event){
    event.preventDefault()
    const form=event.currentTarget,fields=new FormData(form)
    if(busy||!fields.has("permission"))return
    const sendingKey=String(fields.get("senderKey")||"").trim()
    form.reset()
    setBusy("sender");report("");warn("")
    try{
      const result=await request("ownerAlerts",{operation:"connectResend",permission:"resend-owner-alerts-v1",sendingKey})
      await loadRequests()
      report(result.message)
    }catch(e){report(e.message)}finally{setBusy("")}
  }
  async function setAlerts(operation){
    if(busy||(operation==="setup"&&!consent))return
    setBusy("alerts");report("");warn("")
    try{
      const data=await request("ownerAlerts",{operation,...(operation==="setup"?{permission:"formsubmit-owner-alerts-v1"}:{})})
      allow(false)
      await loadRequests()
      if(data.message)report(data.message)
      if(data.state==="off")report("Alerts are off.")
    }catch(e){report(e.message)}finally{setBusy("")}
  }
  const [rows,setRows]=useState(null),[busy,setBusy]=useState(""),[error,warn]=useState("")
  async function loadRequests(){
    try{warn("");const data=await request("joinRequests");setRows(data.requests);config(data)}
    catch(e){warn(e.message)}
  }
  useEffect(()=>{if(user.role==="owner")void loadRequests()},[open,user.id])
  if(user.role!=="owner")return null
  function close(){
    allow(false);report("")
    setOpen(false)
    const url=new URL(location.href)
    if(url.searchParams.has("review")){url.searchParams.delete("review");history.replaceState(history.state,"",url)}
  }
  async function changeInbox(event){
    event.preventDefault()
    if(busy)return
    const email=new FormData(event.currentTarget).get("email")
    setBusy("inbox");warn("")
    try{await request("requestInbox",{email});save(true);await loadRequests()}
    catch(e){warn(e.message)}finally{setBusy("")}
  }
  async function decide(row,decision){
    if(busy)return
    if(decision==="decline"&&!window.confirm("Reject the membership request from "+row.email+"?"))return
    setBusy(row.request_id);warn("")
    try{
      await request("reviewRequest",{id:row.request_id,decision})
      setRows(all=>all.filter(r=>r.request_id!==row.request_id))
    }catch(e){warn(e.message)}finally{setBusy("")}
  }
  return hs("div",{className:"vyora-requests",children:[
    h(Btn,{type:"button",variant:"outline",style:{width:"100%",marginBlock:"12px"},onClick:()=>setOpen(true),children:"Membership requests"+(rows?.length?" ("+rows.length+")":"")}),
    open&&h(Modal,{title:"Membership requests",close,children:hs("div",{className:"stack",children:[
      error&&h("p",{role:"alert",className:"access-error",children:error}),
      !rows&&!error&&h("p",{role:"status",children:"Checking requests…"}),
      rows?.length===0&&h("p",{role:"status",children:"No pending requests."}),
      rows?.map(row=>hs("section",{className:"stack",style:{paddingBlock:"14px",borderBottom:"1px solid var(--line)"},children:[
        h("strong",{style:{overflowWrap:"anywhere"},children:row.email}),
        h("small",{children:"Requested "+new Date(row.created_at*1000).toLocaleDateString()+(row.notified?"":" · In app")}),
        hs("div",{style:{display:"flex",gap:"10px",flexWrap:"wrap"},children:[
          h(Btn,{disabled:!!busy,onClick:()=>decide(row,"approve"),children:busy===row.request_id?"Saving…":"Approve"}),
          h(Btn,{variant:"outline",disabled:!!busy,onClick:()=>decide(row,"decline"),children:"Reject"})
        ]})
      ]},row.request_id)),
      h(Btn,{variant:"outline",disabled:!!busy,onClick:loadRequests,children:"Refresh"}),
      prefs&&hs("section",{"aria-label":"Email alerts",style:{display:"grid",gap:12,padding:16,border:"1px solid #36363d",borderRadius:18,background:"#18181c"},children:[
        hs("div",{style:{display:"flex",gap:10,alignItems:"center",justifyContent:"space-between",flexWrap:"wrap"},children:[
          h("strong",{children:"Email alerts"}),
          h("span",{style:{fontSize:14,fontWeight:650,color:prefs.configured?"var(--accent,#f5fa48)":"#cdcdd6"},children:({off:"Off",on:"On",confirm:"Check inbox",failed:"Needs attention",managed:"On",unavailable:"Setup needed"})[prefs.delivery]})
        ]}),
        prefs.inbox&&h("span",{style:{overflowWrap:"anywhere",fontSize:15},children:prefs.inbox}),
        prefs.provider&&h("small",{children:"Sender · "+prefs.provider}),
        prefs.detail&&!feedback&&h("p",{role:"status",style:{fontSize:14,color:"#dedee4",lineHeight:1.5},children:prefs.detail}),
        prefs.senderSetup&&hs("details",{style:{background:"#111114",border:"1px solid #34343c",borderRadius:14,padding:"0 14px"},children:[
          h("summary",{style:{cursor:"pointer",padding:"15px 0",fontWeight:650,color:"var(--accent,#f5fa48)"},children:prefs.provider==="Resend"?"Replace Resend key":"Connect Resend"}),
          hs("form",{className:"stack",method:"post",autoComplete:"off",onSubmit:connectSender,style:{paddingBottom:14},children:[
            prefs.provider==="Resend"&&h("p",{style:{fontSize:14,lineHeight:1.5},children:"Your current key stays active until Resend accepts a test with the new key. Then revoke the old key in Resend."}),
            hs("p",{style:{fontSize:14,color:"#d0d0d9",lineHeight:1.55},children:["Use the same email shown above to sign in to ",h("a",{href:"https://resend.com/api-keys",target:"_blank",rel:"noopener noreferrer",style:{color:"var(--accent,#f5fa48)",textDecoration:"underline"},children:"Resend"}),". Create a key with Sending access and enter it here. Keep it private."]}),
            hs("label",{className:"credential",children:["Sending key",h("input",{required:true,type:"password",autoComplete:"off",name:"senderKey",placeholder:"re_…",maxLength:153,spellCheck:false,autoCapitalize:"none",style:{width:"100%",minWidth:0,padding:13,fontSize:16,color:"#fff",background:"#19191e",border:"1px solid #43434a",borderRadius:12}})]}),
            hs("label",{style:{display:"flex",gap:10,alignItems:"flex-start",fontSize:14,lineHeight:1.5},children:[
              h("input",{type:"checkbox",name:"permission",required:true,style:{width:19,height:19,flexShrink:0,marginTop:2,accentColor:"var(--accent,#f5fa48)"}}),
              h("span",{children:"Use Resend for this test and future membership alerts. Resend receives my email address, the notification text and the review link. Vyora encrypts the saved key."})
            ]}),
            h(Btn,{type:"submit",disabled:!!busy,children:busy==="sender"?"Waiting for Resend…":prefs.provider==="Resend"?"Test and replace key":"Connect and send test"})
          ]})
        ]}),
        prefs.delivery==="off"&&hs("div",{className:"stack",children:[
          h("p",{style:{fontSize:15,lineHeight:1.5},children:"Get a link to review each new membership request. Only you can approve or reject it after signing in."}),
          hs("label",{style:{display:"flex",gap:10,alignItems:"flex-start",fontSize:14,lineHeight:1.5,color:"#d0d0d9",cursor:"pointer"},children:[
            h("input",{type:"checkbox",checked:consent,onChange:e=>allow(e.target.checked),disabled:!!busy,style:{width:19,height:19,flexShrink:0,marginTop:2,accentColor:"var(--accent,#f5fa48)"}}),
            h("span",{children:"I agree to share my owner email address, the Vyora link and notification text with FormSubmit for activation and future alerts. FormSubmit stores submissions for up to 30 days. Applicant details stay in Vyora."})
          ]}),
          h(Btn,{type:"button",disabled:!consent||!!busy,onClick:()=>setAlerts("setup"),children:busy==="alerts"?"Sending…":"Activate FormSubmit and send test"})
        ]}),
        prefs.delivery==="confirm"&&h("p",{style:{fontSize:15,lineHeight:1.5},children:"After confirming the FormSubmit email, send a test below. If nothing arrives, connect Resend."}),
        prefs.delivery==="failed"&&h("p",{role:"alert",children:"Delivery is unconfirmed. Your membership requests are still available here."}),
        prefs.configured&&h("p",{style:{fontSize:15,lineHeight:1.5},children:"Each new request sends a review link. Applicant details stay in Vyora."}),
        ["confirm","on","failed"].includes(prefs.delivery)&&hs("div",{className:"stack",children:[
          h(Btn,{type:"button",variant:"outline",disabled:!!busy,onClick:()=>setAlerts("test"),children:busy==="alerts"?"Working…":prefs.delivery==="failed"?"Retry email":"Send test email"}),
          h(Btn,{type:"button",variant:"ghost",disabled:!!busy,onClick:()=>setAlerts("off"),children:prefs.provider==="Resend"?"Disconnect Resend and delete key":"Turn off alerts"})
        ]}),
        prefs.delivery==="unavailable"&&hs("form",{className:"stack",method:"post",onSubmit:changeInbox,children:[
          hs("label",{className:"credential",children:["Approval email",h("input",{style:{border:"1px solid #43434a",borderRadius:12,padding:14,width:"100%",fontSize:16,background:"#17171a",color:"white"},name:"email",required:true,type:"email",maxLength:254,placeholder:"Owner’s email address",defaultValue:prefs.inbox,autoComplete:"off",onChange:()=>save(false)},prefs.inbox)]}),
          h(Btn,{type:"submit",disabled:!!busy,children:busy==="inbox"?"Saving…":"Save email"}),
          saved&&h("p",{role:"status",children:"Approval address saved."}),
          h("p",{children:"A mail sender is required for an owner who uses a gym password."})
        ]}),
        feedback&&h("p",{role:"status",style:{fontSize:14,lineHeight:1.5},children:feedback})
      ]})
    ]})})
  ]})
}
