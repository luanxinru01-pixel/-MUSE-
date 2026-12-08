"use strict";
const el = id => document.getElementById(id);
const STORE = "muse.visit.1", PREF = "muse.preferences.1";
const toolNames = {overview:"整幅画的意思",next:"跟随线索",region:"画面局部",evidence:"馆藏资料",compare:"作品对照",open:"进入作品",pause:"已暂停",back:"回到先前的线索",clarify:"待探索的问题",note:"个人发现",finish:"参观结束"};
const evidenceNames = {artist:"画家是谁",background:"时代背景",identity:"人物与身份",medium:"绘画材料",overview:"整体介绍"};
const modeNames = {local:"本地 Qwen",cloud:"OpenAI",cards:"馆藏导览"};
toolNames.collection="馆藏中的对照作品";
toolNames.reading="这处细节的依据";
toolNames.reconsider="顺着你的看法再看一处";
let foldedDetail=false;
let catalog, works, visit, mode, autoRead, key="", model="gpt-4o-mini", active, errorTimer, recording, startingMic=false;
function node(tag,text,css){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(css)n.className=css;return n}
function readStorage(k){try{return JSON.parse(localStorage.getItem(k))}catch{return null}}
function store(k,data){try{localStorage.setItem(k,JSON.stringify(data))}catch{notice("浏览器未允许保存记录，本次观展仍可继续。")}}
function current(){return works[visit.current]}
function announce(text){el("status").textContent=text}
function notice(text){clearTimeout(errorTimer);el("notice").textContent=text;el("notice").hidden=false;errorTimer=setTimeout(()=>el("notice").hidden=true,10000)}
function stopSpeech(){if("speechSynthesis" in window) window.speechSynthesis.cancel()}
function say(text){
  stopSpeech();if(!text)return;
  if(!("speechSynthesis" in window)){notice("此浏览器未提供朗读，可以使用系统屏幕阅读器。");return}
  const voice=window.speechSynthesis.getVoices().find(v=>/^zh[-_]CN/i.test(v.lang)) || window.speechSynthesis.getVoices().find(v=>/^zh/i.test(v.lang));
  const u=new SpeechSynthesisUtterance(text);u.lang="zh-CN";if(voice)u.voice=voice;u.rate=.98;
  u.onerror=e=>{if(!["canceled","interrupted"].includes(e.error))notice("当前系统语音无法朗读，可在系统里添加中文语音。")};
  window.speechSynthesis.speak(u)
}
function button(label,fn){const b=node("button",label);b.type="button";b.onclick=fn;return b}
function workLabel(w,key){
  if(key.startsWith("compare:"))return "与《"+(works[key.slice(8)]?.title || "")+"》比较";
  return w.regions.find(r=>r.id===key)?.label || evidenceNames[key] || key
}
function sourceLink(w){const a=node("a","馆藏依据 · "+w.title+" ↗");a.href=w.url;a.target="_blank";a.rel="noopener";return a}
function focusedDetail(){
  const w=current();
  return w.regions.find(r=>r.crop && r.id===visit.works[w.id].focus);
}
function drawDetail(){
  const r=focusedDetail(), img=el("art-image"), canvas=el("detail-image");
  if(!r || foldedDetail || !img.complete || !img.naturalWidth)return;
  const [x,y,width,height]=r.crop;
  const sx=img.naturalWidth/100, sy=img.naturalHeight/100;
  canvas.width=Math.round(width*sx);canvas.height=Math.round(height*sy);
  canvas.getContext("2d").drawImage(img,x*sx,y*sy,width*sx,height*sy,0,0,canvas.width,canvas.height);
}
function renderPortrait(w,last){  // 专题导览收到 agent.py 的当前局部后，在这里用 catalog.py 里的标记显示对应的原画区域。
  const r=focusedDetail(), first=w.regions.some(item=>item.crop);
  const entry=first && !visit.works[w.id].seen.some(id=>w.regions.some(item=>item.id===id));
  el("portrait-entry").hidden=!entry;
  if(entry)el("first-impressions").replaceChildren(...w.regions.map(item=>button(item.prompt,()=>turn("ask","",item.prompt))));
  el("detail-controls").hidden=!r;
  el("note").textContent=r?"留下我的看法":"记下发现";
  el("question").placeholder=r?"看过"+r.label+"，你现在怎么想？":"写一句感觉，或问一个问题。";
  el("detail-view").hidden=!r || foldedDetail;
  if(r){
    el("detail-caption").textContent=r.label+" · "+r.position;
    el("detail-image").setAttribute("aria-label",r.observation);
    el("toggle-detail").textContent=foldedDetail?"再看一眼局部":"收起局部，看全图";
    el("toggle-detail").setAttribute("aria-expanded",String(!foldedDetail));
    drawDetail();
  }
  const prev=last && visit.messages[visit.messages.lastIndexOf(last)-1];
  const remark=first && ["region","reconsider"].includes(last?.tool) && prev?.role==="user" && prev.work===w.id;
  el("visitor-remark").hidden=!remark;
  if(remark)el("visitor-remark").textContent="你说：“"+prev.text+"”";
  if(last?.museum_id && /^\d+$/.test(last.museum_id)){
    const link=node("a","打开这幅馆藏作品 ↗");
    link.href="http://127.0.0.1:8530/artwork/met_"+last.museum_id;
    link.target="_blank";link.rel="noopener";el("sources").append(link);
  }
}
function setPageHash(hash){
  if(location.hash===hash)return;
  if(!location.hash || (location.hash==="#frame" && hash.startsWith("#frame/")))history.replaceState(null,"",hash);
  else history.pushState(null,"",hash);
}
function switchPage(record,focus=true){
  leaveMuseum();
  leaveFrame();
  if(!el("studio").hidden){leaveStudio();cancelRecording();stopSpeech()}
  el("studio").hidden=true;el("nav-studio").removeAttribute("aria-current");
  setPageHash(record?"#record":"#guide");
  el("guide").hidden=record;el("record").hidden=!record;
  for(const [id,selected] of [["nav-guide",!record],["nav-record",record]]){if(selected)el(id).setAttribute("aria-current","page");else el(id).removeAttribute("aria-current")}
  if(record){stopSpeech();cancelRecording();renderRecord()}
  if(focus){(record?el("record-title"):el("main")).focus();window.scrollTo(0,0)}
}
function paint(){
  const w=current(),p=visit.works[w.id],idx=catalog.works.findIndex(a=>a.id===w.id);
  el("work-select").value=w.id;el("art-title").textContent=w.title;
  if(el("art-image").getAttribute("src")!==w.image)el("art-image").src=w.image;
  el("art-image").alt=w.alt;
  el("art-meta").textContent=[w.artist,w.date,w.medium].join("  ·  ");el("art-source").href=w.url;
  el("plate").textContent=String(idx+1).padStart(2,"0")+" / 03";
  const focused=document.activeElement?.dataset?.region;
  el("hotspots").replaceChildren();el("regions").replaceChildren();
  w.regions.forEach((r,i)=>{
    const name=r.label+"，"+r.position,selected=p.focus===r.id;
    const dot=button("",()=>turn("region",r.id));dot.className="hotspot";dot.style.left=r.x+"%";dot.style.top=r.y+"%";
    dot.setAttribute("aria-label",name);dot.setAttribute("aria-pressed",selected);dot.dataset.region="dot-"+r.id;
    dot.append(node("span",i+1));el("hotspots").append(dot);
    const li=node("li"),b=button("",()=>turn("region",r.id));b.setAttribute("aria-label",name);b.setAttribute("aria-pressed",selected);b.dataset.region="list-"+r.id;
    const num=node("span",i+1,"region-number");num.setAttribute("aria-hidden","true");b.append(num,document.createTextNode(r.label));li.append(b);el("regions").append(li);
    if(focused===dot.dataset.region)dot.focus({preventScroll:true});if(focused===b.dataset.region)b.focus({preventScroll:true})
  });
  const last=visit.messages.filter(m=>m.role==="assistant" && m.work===w.id).at(-1);
  el("reply").textContent=last?.text || w.overview;
  el("reply-label").textContent=last?(toolNames[last.tool]||"MUSE 导览"):"整幅画";
  el("clue").textContent=last?.clue || "";el("clue").hidden=!last?.clue;
  el("sources").replaceChildren(...(last?.sources||[w.id]).filter(k=>works[k]).map(k=>sourceLink(works[k])));
  renderPortrait(w,last);
  el("next").querySelector("span").textContent=p.started?"继续带看":"带我看一处";
  el("mode-label").textContent=modeNames[mode];el("pause").setAttribute("aria-pressed",String(visit.quiet));
  el("back").disabled=!visit.back.length;
  el("history").replaceChildren(...visit.messages.map(m=>node("li",(m.role==="user"?"你":"MUSE")+" · "+(works[m.work]?.title||"")+"　"+m.text)));
  if(!el("record").hidden)renderRecord()
}
async function jsonRequest(path,options){
  const resp=await fetch(path,options);const data=await resp.json();
  if(!resp.ok)throw Error(data.error||"连接失败，请重试。");return data
}
async function turn(action,value="",text=""){
  if(!visit)return;
  stopSpeech();cancelRecording();if(active)active.abort();
  const ctrl=new AbortController();active=ctrl;el("guide-title").textContent="正在处理…";el("notice").hidden=true;
  const origin=visit.current;
  try{
    const data=await jsonRequest("/api/turn",{method:"POST",headers:{"Content-Type":"application/json"},signal:ctrl.signal,
      body:JSON.stringify({visit,action,value,text,mode,model,key:mode==="cloud"?key:""})});
    if(active!==ctrl)return;
    if(["region","reading","reconsider","overview","next","open","back"].includes(data.tool))foldedDetail=false;
    visit=data.visit;store(STORE,visit);paint();
    if(["ask","note"].includes(action) && text===el("question").value.trim())el("question").value="";
    if(data.tool==="finish")switchPage(true);
    announce(data.reply+" "+data.clue);
    if(autoRead && !visit.quiet && data.tool!=="pause")say(data.reply+" "+data.clue);
  }catch(e){if(e.name!=="AbortError"){el("work-select").value=origin;notice(e.message)}}
  finally{if(active===ctrl){active=null;el("guide-title").textContent="MUSE 带看"}}
}
function selectTopics(compare){
  const dlg=el("topics-dialog");el("topic-title").textContent=compare?"选择要比较的作品":"查阅作品资料";
  const targets=compare?catalog.works.filter(w=>w.id!==visit.current).map(w=>[w.id,w.title]):Object.entries(evidenceNames).filter(([id])=>id!=="overview");
  el("topic-list").replaceChildren(...targets.map(([id,label])=>button(label,()=>{dlg.close();turn(compare?"compare":"evidence",id)})));dlg.showModal()
}
function recordPieces(){
  const results=[];
  for(const w of catalog.works){
    const p=visit.works[w.id],notes=visit.notes.filter(n=>n.work===w.id),questions=(visit.questions||[]).filter(n=>n.work===w.id);
    if(!p.started&&!notes.length&&!questions.length)continue;
    const lines=[];if(p.started)lines.push("已探索 · "+(p.seen.map(k=>workLabel(w,k)).join("、") || "整体介绍"));
    if(p.interests?.length)lines.push("我选择深入的线索 · "+p.interests.map(k=>workLabel(w,k)).join("、"));
    const saved=visit.back.filter(([oid,k])=>oid===w.id && !p.seen.includes(k)).map(([,k])=>k);
    const pending=[...new Set([p.offer,...saved].filter(Boolean))];
    if(pending.length)lines.push("留待继续 · "+pending.map(k=>workLabel(w,k)).join("、"));
    questions.forEach(n=>lines.push("仍想了解 · "+n.text));
    notes.forEach(n=>{
      if(n.before)lines.push("起初我说 · "+n.before);
      lines.push((n.detail?"看过"+workLabel(w,n.detail)+"后 · ":"我的发现 · ")+n.text);
    });
    results.push({w,lines})
  }
  return results
}
function renderRecord(){
  const frames=(visit.frames||[]).filter(f=>/^\d+$/.test(f.work) && validFrame(f.crop));
  const explored=new Set([...Object.keys(visit.works).filter(id=>visit.works[id].started),...frames.map(f=>f.work),...(visit.looks||[]).map(f=>f.id)]);
  const res=recordPieces();el("record-count").textContent=explored.size?"这里有你看过的 "+explored.size+" 件作品。":"";
  el("return-guide").textContent=lastPainting()?"继续看刚才那幅画":"去选一幅画";
  const container=el("record-body");container.replaceChildren();
  container.append(...frames.map(frameRecordCard));
  for(const look of [...(visit.looks||[])].reverse()){
    const item=node("article",undefined,"record-card");item.append(node("h2",look.title));
    if(look.anchor&&look.anchor!==look.remark)item.append(node("small","当时的问题 · "+look.anchor));
    if(look.answer)item.append(node("p","MUSE 的回答 · "+look.answer));
    if(look.remark)item.append(node("p",look.remark));
    const resumeRoom=typeof roomNoteReturn==="function"?roomNoteReturn(look):null;
    if(resumeRoom)item.append(button("回到展厅继续聊",resumeRoom));
    if(look.lens)item.append(node("small","当时看的地方 · "+look.lens.title));
    if(look.a && look.b)item.append(node("p","两处颜色分别位于"+atLocation(look.a)+"和"+atLocation(look.b)));
    item.append(button(look.lens?"回到这个细节":"继续看这幅画",()=>openLooking(look.id,undefined,look)),button("用这条笔记做小展",async()=>{
      try{const work=await jsonRequest("/api/museum/card?id="+look.id);if(!el("record").hidden)addWorkToExhibit(work,look.remark||"");}
      catch(e){notice(e.message);}
    }));container.append(item);
  }
  if(!res.length&&!frames.length&&!visit.looks?.length){const empty=node("div",undefined,"record-card");empty.append(node("p","还没有留下笔记。看画时写下一句话，点“记到笔记里”，下次就能从那里接着看。"));container.append(empty)}
  for(const {w,lines} of res){
    const card=node("article",undefined,"record-card");card.append(node("h2",w.title));const list=node("ul");
    lines.forEach(line=>list.append(node("li",line)));card.append(list,button("回到这件作品",()=>{switchPage(false);turn("open",w.id)}));container.append(card)
  }
}
function exportRecord(){
  const frames=(visit.frames||[]).map(f=>"我的取景《"+f.title+"》 · 原作《"+(f.original||works[f.work]?.title||f.work)+"》 · "+cropLabel(f.crop));
  const content=["MUSE · 我的看画笔记",el("record-count").textContent,...frames,...(visit.looks||[]).map(l=>"《"+l.title+"》 "+l.remark+(l.anchor&&l.anchor!==l.remark?" · 当时的问题："+l.anchor:"")+(l.answer?" · MUSE 的回答："+l.answer:"")+(l.lens?" · "+l.lens.title:"")+(l.a && l.b?" · A "+atLocation(l.a)+" · B "+atLocation(l.b):"")),...recordPieces().flatMap(({w,lines})=>["","《"+w.title+"》",...lines,w.url])].join("\n");
  const url=URL.createObjectURL(new Blob(["\uFEFF"+content],{type:"text/plain;charset=UTF-8"}));const a=node("a");a.href=url;a.download="MUSE-我的观展记录.txt";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
let micGeneration=0, recognitionRequest, micTarget="question";
const micControls={
  question:["mic-btn","mic-msg"],"museum-input":["museum-mic","museum-mic-msg"],ending:["ending-mic","ending-mic-msg"],"idea-input":["idea-mic","idea-mic-msg"]
};
function micButton(){return el(micControls[micTarget][0])}
function micHint(){return el(micControls[micTarget][1])}
function micLabel(text){(micButton().querySelector("span") || micButton()).textContent=text}
function micMessage(text){micHint().textContent=text;micHint().hidden=!text;if(text)announce(text)}
function cancelRecording(){
  micGeneration++;startingMic=false;
  if(recognitionRequest){recognitionRequest.abort();recognitionRequest=null}
  if(recording)endRecording(false);
  micLabel("语音输入");micButton().setAttribute("aria-pressed","false");micHint().hidden=true
}
function makeWav(parts,rate){
  const length=parts.reduce((sum,a)=>sum+a.length,0),buf=new ArrayBuffer(44+length*2),view=new DataView(buf);
  const str=(pos,s)=>Array.from(s).forEach((c,i)=>view.setUint8(pos+i,c.charCodeAt(0)));
  str(0,"RIFF");view.setUint32(4,36+length*2,true);str(8,"WAVE");str(12,"fmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);str(36,"data");view.setUint32(40,length*2,true);
  let offset=44;for(const part of parts)for(const s of part){view.setInt16(offset,Math.round(Math.max(-1,Math.min(1,s))*32767),true);offset+=2}return buf
}
async function endRecording(send){
  const r=recording;if(!r)return;recording=null;clearTimeout(r.timer);r.stream.getTracks().forEach(t=>t.stop());r.source.disconnect();r.worklet.disconnect();r.mute.disconnect();
  const rate=r.ctx.sampleRate;r.ctx.close().catch(()=>{});micLabel("语音输入");micButton().setAttribute("aria-pressed","false");
  if(!send)return;
  micMessage("正在本机识别…");const ctrl=new AbortController();recognitionRequest=ctrl;
  try{const data=await jsonRequest("/api/transcribe",{method:"POST",headers:{"Content-Type":"audio/wav"},body:makeWav(r.parts,rate),signal:ctrl.signal});
    if(recognitionRequest!==ctrl)return;const field=el(micTarget);field.value=(field.value+" "+data.text).trim().slice(0,field.maxLength);field.dispatchEvent(new Event("input"));field.focus();micMessage("识别完成，可以先修改文字。")
  }catch(e){if(e.name!=="AbortError")micMessage(e.message)}finally{if(recognitionRequest===ctrl)recognitionRequest=null}
}
async function toggleMic(target="question"){
  if(micTarget!==target){cancelRecording();micTarget=target}
  if(!el("studio").hidden){el("studio-player").pause()}
  stopSpeech();if(recording){await endRecording(true);return}if(startingMic||recognitionRequest)return;
  if(active)active.abort();startingMic=true;const generation=++micGeneration;let stream,ctx;
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error("此浏览器无法访问麦克风，请在本机浏览器用 localhost 打开。");
    stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true}});
    if(micGeneration!==generation){stream.getTracks().forEach(t=>t.stop());return}
    ctx=new AudioContext();await ctx.resume();await ctx.audioWorklet.addModule("/recorder.js");
    if(micGeneration!==generation){stream.getTracks().forEach(t=>t.stop());await ctx.close();return}
    const source=ctx.createMediaStreamSource(stream),worklet=new AudioWorkletNode(ctx,"muse-recorder"),mute=ctx.createGain();mute.gain.value=0;
    const parts=[];worklet.port.onmessage=e=>parts.push(e.data);
    source.connect(worklet);worklet.connect(mute);mute.connect(ctx.destination);
    recording={stream,ctx,source,worklet,mute,parts,timer:setTimeout(()=>endRecording(true),60000)};
    micLabel("结束录音");micButton().setAttribute("aria-pressed","true");micMessage("正在录音。说完后按“结束录音”，最长 60 秒。")
  }catch(e){if(stream)stream.getTracks().forEach(t=>t.stop());if(ctx&&ctx.state!=="closed")ctx.close().catch(()=>{});
    micMessage(e.name==="NotAllowedError"?"浏览器未取得麦克风权限。请在地址栏的网站设置中允许麦克风，或直接输入文字。":e.name==="NotFoundError"?"未找到麦克风，请连接输入设备或输入文字。":e.message)}
  finally{startingMic=false}
}
function setup(){
  el("new-visit").onclick=()=>el("reset-dialog").showModal();
  el("reset-confirm").onclick=()=>{if(active)active.abort();stopSpeech();cancelRecording();visit=structuredClone(catalog.visit);store(STORE,visit);clearLookingDrafts();el("question").value="";el("reset-dialog").close();showMuseum();paint();announce("已开始新参观。")};
  el("nav-record").onclick=()=>switchPage(true);el("nav-guide").onclick=()=>showMuseum();el("return-guide").onclick=continueLooking;
  document.querySelector(".brand").onclick=e=>{e.preventDefault();showMuseum()};
  el("guide-frame").onclick=()=>showFrame(visit.current);
  el("frame-guide").onclick=()=>openLooking(frameWork);
  el("work-select").onchange=e=>turn("open",e.target.value);
  el("next").onclick=()=>visit.works[visit.current].started?turn("next"):turn("region",current().regions[0].id);
  el("art-image").onload=drawDetail;
  el("toggle-detail").onclick=()=>{
    foldedDetail=!foldedDetail;paint();
    if(foldedDetail)el("art-image").scrollIntoView({block:"nearest"});
  };
  el("explain-detail").onclick=()=>turn("reading",focusedDetail().id);
  el("find-companion").onclick=()=>turn("collection",focusedDetail().id);
  el("pause").onclick=()=>turn("pause");el("back").onclick=()=>turn("back");el("finish").onclick=()=>turn("finish");
  el("artist").onclick=()=>selectTopics(false);el("compare").onclick=()=>selectTopics(true);
  el("replay").onclick=()=>say(el("reply").textContent+" "+el("clue").textContent);
  el("ask-form").onsubmit=e=>{e.preventDefault();const q=el("question").value.trim();if(q)turn("ask","",q);else {notice("先输入或说出你的问题。");el("question").focus()}};
  el("question").onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();el("ask-form").requestSubmit()}};
  el("note").onclick=()=>{const q=el("question").value.trim();if(q)turn("note","",q);else{notice("把想留下的原话写在输入框里，再点记下发现。");el("question").focus()}};
  el("mic-btn").onclick=()=>toggleMic("question");el("export").onclick=exportRecord;
  initGuideSettings();
  window.addEventListener("pagehide",()=>{cancelRecording();stopSpeech()});
}
async function boot(){
  try{
    catalog=await jsonRequest("/api/catalog");works=Object.fromEntries(catalog.works.map(w=>[w.id,w]));
    const saved=readStorage(STORE);visit=saved&&works[saved.current]&&saved.works&&catalog.works.every(w=>saved.works[w.id])&&Array.isArray(saved.messages)&&Array.isArray(saved.back)&&Array.isArray(saved.notes)?saved:catalog.visit;
    const pref=readStorage(PREF)||{};autoRead=!!pref.autoRead;mode=pref.mode==="cards"||!catalog.local?"cards":"local";
    el("mode").querySelector('[value="local"]').disabled=!catalog.local;el("mic-btn").disabled=!catalog.speech;
    el("work-select").replaceChildren(...catalog.works.map((w,i)=>{const o=node("option",String(i+1).padStart(2,"0")+"　"+w.title);o.value=w.id;return o}));
    setup();paint();initStudio();initFrame();initMuseum();
    function restorePage(focus){
      const hash=location.hash;
      if(hash==="#record")switchPage(true,focus);
      else if(hash==="#studio")showStudio(focus);
      else if(["#studio/view","#studio/pair","#studio/room","#studio/example"].includes(hash))showStudio(focus,hash.slice(8));
      else if(hash==="#guide")switchPage(false,focus);
      else if(hash==="#frame")showFrame(undefined,undefined,focus);
      else if(/^#frame\/\d+$/.test(hash))openMuseumFrame(hash.slice(7));
      else if(/^#look\/\d+$/.test(hash))openLooking(hash.slice(6));
      else showMuseum(focus);
    }
    restorePage(false);
    window.addEventListener("hashchange",()=>restorePage(true));
  }catch(e){notice("展览未能载入，请确认本地服务已启动后刷新。")}
}
boot();
