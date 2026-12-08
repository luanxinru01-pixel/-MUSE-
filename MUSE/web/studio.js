"use strict";
const STUDIO_STORE="muse.curator.1";
let exhibition, studioData, suggestionId, soundRequest, suggestionRequest, soundUrl="", soundKey="";
function rememberExhibit(){store(STUDIO_STORE,exhibition)}
function removeAudio(){
  soundRequest?.abort();soundRequest=null;
  const player=el("studio-player");
  player.pause();player.removeAttribute("src");player.hidden=true;
  if(soundUrl)URL.revokeObjectURL(soundUrl);
  soundUrl="";soundKey="";
}
function leaveStudio(){
  releasePoster();leaveGalleryRoom();stopWallJobs();removeAudio();suggestionRequest?.abort();suggestionRequest=null;el("suggest").disabled=!catalog.local
}
function showStudio(focus=true,mode="edit"){
  leaveMuseum();
  leaveFrame();
  active?.abort();leaveStudio();stopSpeech();cancelRecording();
  el("guide").hidden=true;el("record").hidden=true;el("studio").hidden=false;
  el("nav-guide").removeAttribute("aria-current");el("nav-record").removeAttribute("aria-current");el("nav-studio").setAttribute("aria-current","page");
  if(mode==="view" && !wall.items.length)mode="edit";
  setPageHash(mode==="edit"?"#studio":"#studio/"+mode);
  const roomMode=mode==="room"||mode==="example";
  el("gallery-room").hidden=!roomMode;el("exhibition").hidden=mode==="pair"||roomMode;el("classic-studio").hidden=mode!=="pair";
  if(roomMode)openGalleryRoom(mode==="example");else if(mode==="pair")renderStudio();else renderExhibition(mode==="view");
  if(focus){el(roomMode?"room-title":mode==="pair"?"studio-title":"show-heading").focus();window.scrollTo(0,0)}
}
function heardSize(w){
  const a=studioData.sizes[studioData.anchor],b=studioData.sizes[w];
  return "左幅原作高 "+a.height+" 厘米，右幅高 "+b.height+" 厘米。"+(b.height<a.height?"右幅还不到左幅的一半高。":"右幅比左幅的两倍还高。")
}
function readingText(reading,includeEnding){
  const lines=[reading.passage];
  if(exhibition.scale)lines.push(heardSize(reading.work));
  if(includeEnding)lines.push("策展人给你留了一句话。"+(exhibition.endings[exhibition.reading]||""));
  return lines.join(" ")
}
function renderStudio(){
  const r=studioData.readings[exhibition.reading],anchor=works[studioData.anchor];
  const editing=exhibition.stage==="sign",guest=exhibition.stage==="guest";
  el("choose-panel").hidden=editing||guest;el("sign-panel").hidden=!editing;el("guest-panel").hidden=!guest;
  el("studio-title").textContent=guest?r.title:"第二幅，挂什么？";
  el("studio-intro").textContent=guest?"一场为下一位观众留下的双画展。":"两个人隔窗相望。墙上还剩一个位置，你想让谁出现在他们身旁？";
  el("desk-title").textContent=guest?"你的语音展签":editing?"给下一位留一句话":"试挂一幅画";
  el("wall-first").src=anchor.image;el("wall-first").alt=anchor.alt;el("first-name").textContent=anchor.title;
  el("vacancy").hidden=!!r;el("wall-other").hidden=!r;
  el("keep-pair").disabled=!r;el("opposite").hidden=!r||editing||guest;el("scale-wall").hidden=!r||guest;
  el("scale-wall").setAttribute("aria-pressed",String(exhibition.scale));el("scale-description").hidden=!r||!exhibition.scale;
  el("wall-kicker").textContent=guest?"展览导语":r?"试挂中的两幅画":"已挂作品";
  el("wall-title").textContent=r?r.title:anchor.title;
  el("wall-text").textContent=r?(guest?r.passage:r.pitch):anchor.overview;
  el("listen-wall").hidden=guest;el("listen-wall").querySelector("span").textContent=r?"试听这组":"听第一幅";
  el("studio-sources").replaceChildren(sourceLink(anchor));
  if(r){
    const w=works[r.work];el("wall-other").src=w.image;el("wall-other").alt=w.alt;
    el("other-name").textContent=w.title;el("studio-sources").append(sourceLink(w));
    const ratio=studioData.sizes[r.work].height/studioData.sizes[anchor.id].height;
    el("wall-first").style.height=(exhibition.scale?100/Math.max(1,ratio):100)+"%";
    el("wall-other").style.height=(exhibition.scale?100*Math.min(1,ratio):100)+"%";
    el("scale-description").textContent=heardSize(w.id);
    el("ending").value=exhibition.endings[exhibition.reading]||"";
    el("guest-quote").textContent=el("ending").value;
    el("draft-line").textContent="MUSE 拟稿　“"+r.ending+"”"
  } else {el("other-name").textContent="空展位";el("wall-first").style.height="100%"}
  for(const b of el("candidates").children)b.setAttribute("aria-pressed",String(r?.work===b.dataset.work));
}
function moveStudio(stage){
  cancelRecording();removeAudio();stopSpeech();
  exhibition.stage=stage;rememberExhibit();renderStudio();el("desk-title").focus()
}
function hang(id){
  if(!studioData.readings[id])return;
  cancelRecording();stopSpeech();removeAudio();
  exhibition.reading=id;exhibition.stage="choose";rememberExhibit();renderStudio();
  const r=studioData.readings[id];announce("已试挂"+works[r.work].title+"。"+r.pitch+(exhibition.scale?heardSize(r.work):""))
}
async function studioAudio(download=false){
  const r=studioData.readings[exhibition.reading],guest=exhibition.stage==="guest";
  if(!r){say(works[studioData.anchor].overview);return}
  cancelRecording();stopSpeech();
  const payload={reading:exhibition.reading,ending:guest?exhibition.endings[exhibition.reading]:"",scale:exhibition.scale};
  const cacheKey=JSON.stringify(payload),player=el("studio-player");
  try{
    if(soundKey!==cacheKey){
      removeAudio();
      const ctrl=new AbortController();soundRequest=ctrl;
      announce("正在本机制作语音展签。");
      const resp=await fetch("/api/studio/audio",{method:"POST",signal:ctrl.signal,headers:{"Content-Type":"application/json"},body:cacheKey});
      if(!resp.ok)throw Error("这次语音制作失败。");
      const file=await resp.blob();if(soundRequest!==ctrl)return;
      soundUrl=URL.createObjectURL(file);soundKey=cacheKey;soundRequest=null;player.src=soundUrl
    }
    if(download){
      const a=node("a");a.href=soundUrl;a.download="MUSE-"+r.title.replace(/[？?]/g,"")+"-语音展签.m4a";a.click();announce("语音展签已准备下载。")
    }else{
      player.hidden=false;player.currentTime=0;
      try{await player.play()}catch{announce("语音已就绪，按音频播放器的播放键即可。");player.focus()}
    }
  }catch(e){
    if(e.name==="AbortError")return;
    if(download)notice("暂时无法保存语音展签，请再试一次。");
    else{notice("改用浏览器朗读这一组。");say(readingText(r,guest))}
  }
}
function initStudio(){
  studioData=catalog.studio;
  initExhibition();
  const saved=readStorage(STUDIO_STORE)||{},id=Object.hasOwn(studioData.readings,saved.reading)?saved.reading:"";
  const endings={};
  for(const name of Object.keys(studioData.readings)){const line=saved.endings?.[name];if(typeof line==="string")endings[name]=line.slice(0,180)}
  exhibition={reading:id,scale:!!saved.scale,endings,stage:id&&saved.stage==="guest"&&endings[id]?.trim()?"guest":id&&saved.stage==="sign"?"sign":"choose"};
  for(const [id,tag] of [["threshold","一扇对你打开的窗"],["gaze","一面映着烛火的镜子"]]){
    const r=studioData.readings[id],w=works[r.work],b=button("",()=>hang(id));b.className="pick-card";b.dataset.work=w.id;
    const img=node("img");img.src=w.image;img.alt="";const copy=node("span");copy.append(node("strong",tag),node("small",w.title+" · "+w.artist));
    const plus=node("span","↗","choice-icon");plus.setAttribute("aria-hidden","true");b.append(img,copy,plus);el("candidates").append(b)
  }
  el("opposite").onclick=()=>{const cur=studioData.readings[exhibition.reading];const alt=Object.keys(studioData.readings).find(k=>k!==exhibition.reading&&studioData.readings[k].work===cur.work);hang(alt)};
  el("scale-wall").onclick=()=>{removeAudio();stopSpeech();exhibition.scale=!exhibition.scale;rememberExhibit();renderStudio();announce(exhibition.scale?el("scale-description").textContent:"已切换为等高展示。")};
  el("keep-pair").onclick=()=>moveStudio("sign");el("change-pair").onclick=()=>moveStudio("choose");el("back-edit").onclick=()=>moveStudio("sign");
  el("ending").oninput=()=>{exhibition.endings[exhibition.reading]=el("ending").value;rememberExhibit()};
  el("use-draft").onclick=()=>{el("ending").value=studioData.readings[exhibition.reading].ending;el("ending").dispatchEvent(new Event("input"));el("ending").focus()};
  el("open-exhibit").onclick=()=>{if(!el("ending").value.trim()){notice("给下一位观众留一句话，也可以采用下方的拟稿。");el("ending").focus();return}moveStudio("guest");studioAudio()};
  el("guest-play").onclick=el("listen-wall").onclick=()=>studioAudio();
  el("save-audio").onclick=()=>studioAudio(true);
  el("ending-mic").onclick=()=>toggleMic("ending");el("idea-mic").onclick=()=>toggleMic("idea-input");
  el("idea-mic").disabled=el("ending-mic").disabled=!catalog.speech;
  el("suggest").disabled=!catalog.local;
  el("idea-input").oninput=()=>{suggestionRequest?.abort();suggestionRequest=null;el("suggestion").hidden=true;el("suggest").disabled=!catalog.local};
  el("idea-form").onsubmit=async e=>{
    e.preventDefault();const input=el("idea-input").value.trim();if(!input){el("idea-input").focus();return}
    suggestionRequest?.abort();const ctrl=new AbortController();suggestionRequest=ctrl;
    el("suggest").disabled=true;el("suggest").textContent="正在配画…";
    try{
      const data=await jsonRequest("/api/studio/suggest",{method:"POST",signal:ctrl.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({intent:input})});
      if(suggestionRequest!==ctrl)return;suggestionId=data.reading;const r=studioData.readings[suggestionId];
      el("suggestion-text").textContent="MUSE 提议挂《"+works[r.work].title+"》。"+r.pitch;
      el("suggestion").hidden=false;announce(el("suggestion-text").textContent)
    }catch(err){if(err.name!=="AbortError")notice(err.message)}
    finally{if(suggestionRequest===ctrl){suggestionRequest=null;el("suggest").disabled=false}el("suggest").textContent="请 MUSE 提议"}
  };
  el("try-suggestion").onclick=()=>hang(suggestionId);
  el("nav-studio").onclick=()=>showStudio();
  renderStudio()
}
