"use strict";
const windowExhibit=[
  {id:"436896",name:"窗边的双人肖像",artist:"弗拉·菲利波·利皮",date:"约 1440 年",caption:"男子已经探进窗里，身体却只露出一小部分。目光从他移向女子时，要越过什么？"},
  {id:"437073",name:"坐在窗前的女子",artist:"加布里埃尔·梅曲",date:"1660 年代初",caption:"先把目光落在窗台边。红色书带垂过石沿，书还在画里，带子却像到了你伸手可及的地方。"}
];
let gallery=null;
let galleryPoster=null,posterVersion=0,posterKey="";
function releasePoster(){
  posterVersion++;posterKey="";galleryPoster?.dispose();galleryPoster=null;
}
async function renderRoomFeature(preview){
  const feature=el("room-feature"),art=feature.querySelector(".room-poster"),copy=feature.querySelector(".room-feature-copy");
  feature.hidden=preview;
  if(preview){releasePoster();return;}
  const has=wall.items.length>0,title=has?(wall.name||wall.theme||"我的小展"):"窗的两边";
  copy.querySelector("h2").textContent=title;
  copy.querySelector("p").textContent=has?wall.items.length+" 件作品 · 我的展览":"双画展 · 利皮与梅曲";
  const lead=copy.querySelectorAll("p")[1];lead.textContent=has?wall.text||wall.items.map(w=>w.name).join("　／　"):"一扇窗把两个人隔开。另一扇窗前，一根书带垂到了我们这一侧。你觉得自己站在哪里？";
  el("room-sample").textContent=has?"走进我的展厅　↗":"走进这间展厅　↗";
  el("room-sample").onclick=()=>showStudio(true,has?"room":"example");
  const key=has?JSON.stringify([title,wall.items.map(w=>w.id)]):"example";
  if(key===posterKey)return;
  releasePoster();posterKey=key;const serial=posterVersion;
  if(!has){
    const img=node("img");img.src="/art/room-cover.jpg";img.alt="深青色前厅里悬着利皮的肖像，穿过石拱可看到暖色后厅的梅曲作品";art.replaceChildren(img);return;
  }
  const visible=node("div",undefined,"room-miniatures");visible.inert=true;art.replaceChildren(visible);
  try{
    const {mountGallery}=await import("/room-scene.js");
    if(serial!==posterVersion)return;
    galleryPoster=mountGallery(visible,wall.items,()=>{},title);
  }catch{
    if(serial===posterVersion)visible.replaceChildren(...wall.items.slice(0,3).map(showImage));
  }
}
function leaveGalleryRoom(){
  if(!gallery)return;
  gallery.request?.abort();gallery.scene?.dispose();gallery=null;
  el("room-scene").replaceChildren();el("room-talk").hidden=true;
}
function sourceDrawer(groups){
  const detail=node("details");detail.append(node("summary","核对这次用到的资料"));
  for(const group of groups||[]){
    const anchor=node("a",group.title+" ↗");anchor.href="https://www.metmuseum.org/art/collection/search/"+group.id;anchor.target="_blank";anchor.rel="noopener";detail.append(anchor);
    for(const passage of group.passages)detail.append(node("p",passage.kind+" · "+passage.text));
  }
  return detail;
}
function roomPeer(g){
  if(g.items.length<2)return null;
  if(g.pairId)return g.items.find(w=>w.id===g.pairId);
  return g.items[g.previous!==null && g.previous!==g.selected?g.previous:(g.selected===0?1:g.selected-1)];
}
function roomTopic(g){
  const id=g.items[g.selected].id;
  const key=g.pairId?[id,g.pairId].sort().join("+"):id;
  return g.topics[key]??=( {anchor:"",turns:[],draft:""} );
}
function rememberRoom(g){
  try{sessionStorage.setItem(g.storageKey,JSON.stringify(g.topics));}catch{/* The conversation still works in memory. */}
}
function archivedRoomTopic(topic){
  return {anchor:topic.anchor,turns:topic.turns,draft:topic.draft||"",bridge:topic.bridge,observed:topic.observed};
}
function switchRoomTopic(g,selected){
  const topic=roomTopic(g);
  if(topic===selected)return;
  const saved=(topic.archived||[]).filter(t=>t!==selected);
  if(topic.anchor||topic.draft)saved.unshift(archivedRoomTopic(topic));
  Object.assign(topic,{anchor:"",turns:[],draft:"",bridge:null,observed:null},selected||{}, {archived:saved.slice(0,4)});
  clearRoomAction(g);rememberRoom(g);
  el("room-question").value=topic.draft;renderRoomThread();el("room-topics").open=false;
}
function clearRoomAction(g){
  g.request?.abort();g.request=null;g.pending=null;g.retry=null;g.inspection=null;g.purpose="explore";
  el("room-detail").hidden=true;el("room-retry").hidden=el("room-notes").hidden=true;
  el("room-state").textContent="";
}
function roomSelection(i,keepPair=false){
  const g=gallery;if(!g||!g.items[i])return;
  const previous=g.selected;
  clearRoomAction(g);
  if(previous!==i){g.previous=previous;g.selected=i;}
  g.pairId=keepPair&&previous!==null&&previous!==i?g.items[previous].id:null;
  const w=g.items[i];
  el("room-talk").hidden=false;el("room-art-title").textContent=w.name;
  el("room-artist").textContent=[w.artist,w.date].filter(Boolean).join(" · ");
  el("room-label").textContent=w.caption||"";
  for(const [k,b] of [...el("room-stops").children].entries())b.setAttribute("aria-pressed",String(k===i));
  el("room-question").value=roomTopic(g).draft||"";
  renderRoomThread();el("room-art-title").focus({preventScroll:true});
  requestAnimationFrame(()=>{if(g===gallery&&g.selected===i)g.scene?.approach(i);});
}
function changeRoomScope(g,peer){
  const old=roomTopic(g);
  clearRoomAction(g);g.pairId=peer?.id||null;
  const topic=roomTopic(g);
  // A new comparison can help answer a question raised in front of one work.
  if(peer&&!topic.anchor&&old.anchor){
    topic.anchor=old.anchor;
    const last=old.turns.at(-1);
    if(last)topic.bridge={question:last.question,reply:last.reply,art:g.items[g.selected].name};
  }
  el("room-question").value=topic.draft||"";renderRoomThread();
}
function appendRoomTurn(container,turn,work){
  const line=node("article");
  line.append(node("small","你"),node("p",turn.question),node("small",turn.evidence||"MUSE"),node("p",turn.reply));
  appendGuideTurnInfo(line,turn);
  if(turn.sources?.length)line.append(sourceDrawer(turn.sources));
  else if(turn.museumSource)line.append(sourceFor(work));
  container.append(line);
}
function refreshRoomActions(){
  const g=gallery;if(!g||g.selected===null)return;
  const w=g.items[g.selected],peer=roomPeer(g),topic=roomTopic(g),last=topic.turns.at(-1),pair=Boolean(g.pairId),busy=!!g.request;
  el("room-scope").textContent=pair?"对读《"+w.name+"》和《"+peer.name+"》":"正在聊《"+w.name+"》";
  el("room-solo").hidden=!pair;el("room-solo").disabled=busy;
  el("room-topic-line").hidden=!topic.anchor;
  el("room-new").disabled=busy;
  el("room-topics").hidden=!topic.archived?.length;
  el("room-topics").querySelector("div").replaceChildren(...(topic.archived||[]).map(saved=>{
    const pick=button(saved.anchor||saved.draft,()=>switchRoomTopic(g,saved));pick.disabled=busy;return pick;
  }));
  el("room-anchor").hidden=!topic.anchor;el("room-anchor").textContent=topic.anchor?"原问题 · "+topic.anchor:"";
  el("room-overall").hidden=!!last||pair;
  el("room-compare").hidden=pair||!peer;
  if(peer)el("room-compare").textContent="和《"+peer.name+"》对读";
  el("room-light").hidden=!peer||(!pair&&!!last);
  el("room-to-peer").hidden=!pair||!peer;
  if(peer)el("room-to-peer").textContent="走到《"+peer.name+"》前";
  el("room-inspect").hidden=pair||!last?.inspect||!el("room-detail").hidden;
  el("room-inspect").textContent="放大这处原画";
  el("room-follow").hidden=!last?.follow||(!pair&&!!last.inspect);
  el("room-follow").textContent=last?.follow||"";
  el("room-discuss").hidden=!last;el("room-revisit").hidden=!topic.anchor||(!topic.bridge&&!topic.observed&&topic.turns.length<2);
  el("room-save").hidden=!last;
  el("room-form").querySelector("button").disabled=busy;
  for(const b of document.querySelectorAll("#room-options button, #room-discuss button"))b.disabled=busy;
  el("room-prompt").textContent=g.purpose==="challenge"?"你不同意哪一点？可以从一个细节说起。":pair?"问这两幅画":"问眼前这幅画";
}
function renderRoomThread(){
  const g=gallery,w=g.items[g.selected],topic=roomTopic(g);
  const log=el("room-thread");log.replaceChildren();
  if(topic.turns.length>1){
    const history=node("details");history.className="room-earlier";history.setAttribute("aria-live","off");
    history.append(node("summary","之前的 "+(topic.turns.length-1)+" 轮对话"));
    for(const turn of topic.turns.slice(0,-1))appendRoomTurn(history,turn,w);
    log.append(history);
  }
  if(topic.turns.length)appendRoomTurn(log,topic.turns.at(-1),w);
  if(g.pending)el("room-thread").append(node("p",g.pending,"room-pending"));
  refreshRoomActions();
}
async function inspectRoomDetail(){
  const g=gallery,w=g.items[g.selected],topic=roomTopic(g),id=topic.turns.at(-1)?.inspect;
  if(!id)return;
  const job={};g.inspection=job;el("room-state").textContent="正在打开原画局部…";
  try{
    const info=await jsonRequest("/api/museum/work?id="+encodeURIComponent(w.id));
    if(gallery!==g||g.inspection!==job)return;
    const area=info.details?.find(d=>d.id===id);
    if(!area)throw Error("这处局部暂时没有坐标，可以先看整幅原画。");
    const image=new Image();image.src="/api/museum/image?id="+encodeURIComponent(w.id);await image.decode();
    if(gallery!==g||g.inspection!==job)return;
    const [x,y,right,bottom]=area.box;
    const width=image.naturalWidth*(right-x)/100,height=image.naturalHeight*(bottom-y)/100;
    const canvas=el("room-detail").querySelector("canvas");
    canvas.width=Math.min(640,Math.ceil(width));canvas.height=Math.max(1,Math.round(canvas.width*height/width));
    canvas.getContext("2d").drawImage(image,image.naturalWidth*x/100,image.naturalHeight*y/100,width,height,0,0,canvas.width,canvas.height);
    canvas.setAttribute("aria-label",area.label);
    el("room-detail").querySelector("figcaption").textContent=area.label+"　"+area.reading;
    topic.observed={work:w.id,id:area.id,label:area.label};rememberRoom(g);
    el("room-detail").hidden=false;el("room-state").textContent="";refreshRoomActions();
    el("room-detail-back").focus({preventScroll:true});el("room-detail").scrollIntoView({block:"nearest"});
  }catch(e){if(gallery===g&&g.inspection===job)el("room-state").textContent=e.message;}
}
function roomHistory(topic,workId){
  const exchanges=topic.turns.slice(-4).flatMap(t=>[
    {role:"user",text:(t.work!==workId?"看《"+t.art+"》时问："+t.question:t.question).slice(0,750)},
    {role:"assistant",text:t.reply.slice(0,750)}
  ]);
  if(topic.bridge&&exchanges.length<=6){
    exchanges.unshift({role:"user",text:("看《"+topic.bridge.art+"》时问："+topic.bridge.question).slice(0,750)},
      {role:"assistant",text:topic.bridge.reply.slice(0,750)});
  }
  return exchanges;
}
async function askInRoom(question,{pair=false,purpose="explore"}={}){  // 在画旁问“两扇窗分别隔开谁”，这一轮同时携带当前画、对照画、展名和先前的提问，沿用观众选的看画模型。
  const g=gallery;question=question.trim();
  if(!g||g.selected===null||g.request||!question)return;
  const w=g.items[g.selected],peer=roomPeer(g),fromTopic=roomTopic(g);
  if(!g.pairId&&peer&&(pair||/两[幅张件]|这组|放在一起|上一幅|另一幅|对读|并置/.test(question)))changeRoomScope(g,peer);
  const topic=roomTopic(g);
  const previous=topic.turns.at(-1);
  const anchor=topic.anchor||question;
  const controller=new AbortController();g.request=controller;g.pending=question;g.retry=null;
  el("room-retry").hidden=el("room-notes").hidden=true;
  el("room-state").textContent=g.pairId?"正在核对两幅画的资料…":"正在查这幅画的依据…";
  renderRoomThread();
  try{
    const config=guideConfig(),visual=guideLegacyVision()&&!g.pairId;
    let image="";
    if(visual){
      const original=new Image();original.src="/api/museum/image?id="+encodeURIComponent(w.id);await original.decode();
      if(controller.signal.aborted||g!==gallery)return;
      image=imageForCloud(original,800);
    }
    const data=await jsonRequest("/api/museum/turn",{method:"POST",signal:controller.signal,headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...config,work:w.id,image,question,compare_to:g.pairId,exhibit_theme:g.title.slice(0,180),prior:roomHistory(topic,w.id),
        anchor_question:anchor,purpose,focus:topic.observed?.work===w.id?topic.observed.id:(previous?.work===w.id?previous.focus||"":""),
        observation:topic.observed?.work===w.id?"观众在本轮打开看过原画局部："+topic.observed.label:"",mode:visual?"cloud":"local"})});
    if(gallery!==g||g.request!==controller)return;
    if(!data?.reply?.trim())throw Error("这次还没收到回答。");
    const turn={work:w.id,art:w.name,question,reply:data.reply,evidence:data.evidence,sources:data.sources,...guideTurnInfo(data),
      museumSource:data.museum_source,focus:data.focus||data.inspect_focus,inspect:data.inspect_focus||data.focus,follow:data.followup};
    topic.anchor=anchor;topic.turns=[...topic.turns,turn].slice(-10);
    if(fromTopic!==topic && fromTopic.draft?.trim()===question)fromTopic.draft="";
    if(el("room-question").value.trim()===question){el("room-question").value="";topic.draft="";}
    g.purpose="explore";el("room-detail").hidden=true;g.inspection=null;
    rememberRoom(g);el("room-state").textContent="";
  }catch(e){
    if(controller.signal.aborted)return;
    g.retry={question,purpose};el("room-retry").hidden=false;el("room-state").textContent=e.message;
  }finally{
    if(gallery===g&&g.request===controller){
      g.request=null;g.pending=null;renderRoomThread();
      if(!g.retry)el("room-thread").lastElementChild?.scrollIntoView({block:"nearest"});
    }
  }
}
function saveRoomTurn(){
  const g=gallery,topic=roomTopic(g),turn=topic.turns.at(-1);if(!turn)return;
  const itemWork=g.items.find(w=>w.id===turn.work);
  const pairWork=g.pairId?g.items.find(w=>w.id!==turn.work&&(w.id===g.pairId||w.id===g.items[g.selected].id)):null;
  const remark=(pairWork?"与《"+pairWork.name+"》对读 · ":"")+turn.question;
  const records=visit.looks||[];
  let item=records.find(x=>{
    if(x.id!==itemWork.id||x.remark!==remark||x.answer!==turn.reply||x.anchor!==topic.anchor)return false;
    try{return JSON.parse(sessionStorage.getItem("muse.note."+x.topic_key))?.roomKey===g.storageKey;}catch{return false;}
  });
  if(!item){
    if(records.length>=80){el("room-state").textContent="本次参观的笔记已满，可以先导出。";return;}
    item={id:itemWork.id,title:itemWork.name,a:null,b:null,lens:null,edited:false,remark,anchor:topic.anchor,answer:turn.reply,topic_key:"room."+crypto.randomUUID()};
    visit.looks=[...records,item];store(STORE,visit);
  }
  const ref={roomKey:g.storageKey,example:g.example,peer:pairWork?.id,topic:archivedRoomTopic(topic)};
  try{sessionStorage.setItem("muse.note."+item.topic_key,JSON.stringify(ref));}catch{/* The note itself is already saved. */}
  el("room-state").textContent="这段对话已存入我的笔记。";el("room-notes").hidden=false;
}
function roomNoteReturn(look){
  if(!look.topic_key?.startsWith("room."))return null;
  let ref;
  try{ref=JSON.parse(sessionStorage.getItem("muse.note."+look.topic_key));}catch{return null;}
  if(!ref?.roomKey||!ref.topic?.anchor)return null;
  const items=ref.example?windowExhibit:wall.items,title=ref.example?"窗的两边":wall.name||wall.theme||"我的小展";
  if(roomStorageKey(ref.example,title,items)!==ref.roomKey||!items.some(w=>w.id===look.id))return null;
  return ()=>{
    showStudio(true,ref.example?"example":"room");
    const g=gallery;if(!g||g.storageKey!==ref.roomKey)return;
    const i=g.items.findIndex(w=>w.id===look.id);
    roomSelection(i);
    if(ref.peer)changeRoomScope(g,g.items.find(w=>w.id===ref.peer));
    const current=roomTopic(g);
    if(current.anchor!==ref.topic.anchor||!current.turns.some(t=>t.reply===look.answer)){
      const saved=current.archived?.find(t=>t.anchor===ref.topic.anchor&&t.turns.some(x=>x.reply===look.answer))||ref.topic;
      switchRoomTopic(g,saved);
    }
    el("room-state").textContent="已回到笔记中的讨论，可接着问。";
  };
}
function roomStorageKey(example,title,items){
  return "muse.room.dialog.1."+JSON.stringify([example,title,items.map(w=>w.id)]);
}
async function openGalleryRoom(sample){  // 进入自建小展时，展墙的最终名单和次序决定每一站挂哪幅画。示例展使用单独的预设名单。
  const useExample=sample||!wall.items.length;
  const g={items:useExample?windowExhibit:wall.items.map(w=>({...w})),title:useExample?"窗的两边":wall.name||wall.theme||"我的小展",selected:null,previous:null,pairId:null,topics:{},purpose:"explore",scene:null,request:null};
  g.example=useExample;g.storageKey=roomStorageKey(useExample,g.title,g.items);
  try{g.topics=JSON.parse(sessionStorage.getItem(g.storageKey))||{};}catch{g.topics={};}
  gallery=g;el("room-title").textContent=g.title;el("room-size").textContent=g.items.length+" 件作品 · "+(useExample?"双画展":"我的展览");
  el("room-talk").hidden=true;el("room-flat").hidden=true;el("room-advance").hidden=el("room-retreat").hidden=false;
  el("room-help").textContent="拖动画面转头，WASD 移动。点画靠近，也可以在这里选画。";
  function overview(){clearRoomAction(g);el("room-talk").hidden=true;g.scene?.overview();for(const b of el("room-stops").children)b.setAttribute("aria-pressed","false");}
  el("room-stops").replaceChildren(...g.items.map((w,i)=>{
    const btn=button("",()=>roomSelection(i));btn.setAttribute("aria-pressed","false");btn.append(showImage(w),node("span",w.name));return btn;
  }));
  el("room-exit").onclick=()=>showStudio();el("room-overview").onclick=overview;
  el("room-fold").onclick=()=>{overview();el("room-stops").children[g.selected]?.focus({preventScroll:true});};
  el("room-advance").onclick=()=>g.scene?.move(0,.65);el("room-retreat").onclick=()=>g.scene?.move(0,-.65);
  el("room-new").onclick=()=>{switchRoomTopic(g,null);el("room-question").focus();};
  el("room-overall").onclick=()=>askInRoom("这幅画整体想表达什么？");
  el("room-light").onclick=()=>askInRoom("这两幅哪幅更暗？可以量出来吗？",{pair:true});
  el("room-evidence").onclick=()=>askInRoom("你刚才的解读，有哪处细节或资料支持？",{purpose:"evidence"});
  el("room-compare").onclick=()=>{
    const anchor=roomTopic(g).anchor;
    const question=anchor?"带着刚才的问题“"+anchor.slice(0,530)+"”看这两幅画，它们各有什么细节可以检验刚才的读法？"
      :"把这两幅放在一起看，哪一处差别最能解释这个展名？";
    askInRoom(question,{pair:true});
  };
  el("room-challenge").onclick=()=>{g.purpose="challenge";refreshRoomActions();el("room-question").focus();};
  el("room-revisit").onclick=()=>askInRoom("结合刚才看到的，再回答我的原问题。",{purpose:"revisit"});
  el("room-follow").onclick=()=>askInRoom(roomTopic(g).turns.at(-1)?.follow||"");
  el("room-inspect").onclick=inspectRoomDetail;
  el("room-detail-back").onclick=()=>{g.inspection=null;el("room-detail").hidden=true;refreshRoomActions();el("room-revisit").focus({preventScroll:true});};
  el("room-solo").onclick=()=>changeRoomScope(g,null);
  el("room-to-peer").onclick=()=>{const i=g.items.indexOf(roomPeer(g));if(i>=0)roomSelection(i,true);};
  el("room-form").onsubmit=e=>{e.preventDefault();askInRoom(el("room-question").value,{purpose:g.purpose});};
  el("room-question").oninput=()=>{if(g.selected!==null){roomTopic(g).draft=el("room-question").value;rememberRoom(g);}};
  el("room-retry").onclick=()=>{if(g.retry)askInRoom(g.retry.question,{purpose:g.retry.purpose});};
  el("room-save").onclick=saveRoomTurn;
  el("room-notes").onclick=()=>switchPage(true);
  try{
    const {mountGallery}=await import("/room-scene.js");
    if(gallery!==g)return;
    g.scene=mountGallery(el("room-scene"),g.items,roomSelection,g.title);
    if(g.selected!==null)g.scene.approach(g.selected);
  }catch(error){
    if(gallery!==g)return;
    el("room-scene").replaceChildren();el("room-flat").hidden=false;el("room-advance").hidden=el("room-retreat").hidden=true;
    el("room-help").textContent="当前浏览器使用平面展墙。点画可以查看展签、提问和对读。";
    el("room-flat").replaceChildren(...g.items.map((w,i)=>{const b=button("",()=>roomSelection(i));b.setAttribute("aria-label",w.name);b.append(showImage(w));return b;}));
  }
}
