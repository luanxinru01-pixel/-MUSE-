"use strict";

const SHOW_STORE="muse.exhibition.2";
let wall, searchJob, writingJob, picking=null, readyGroup=false;
let exporting=false,tourStop=0;

function saveWall(){store(SHOW_STORE,wall);}
function stopWallJobs(){
  searchJob?.abort();writingJob?.abort();searchJob=null;writingJob=null;
  el("show-propose").disabled=false;el("show-write").disabled=false;
  if(el("show-tour").open)el("show-tour").close();
}
function editWall(){
  writingJob?.abort();writingJob=null;el("show-write").disabled=false;
  el("show-text-offer").hidden=true;
  saveWall();
}
function artForWall(w){
  return {id:w.id,name:paintingTitle(w),title:w.title,artist:w.artist,date:w.date,image:linkForImage(w),
    clue:w.alt||w.title,source:"https://www.metmuseum.org/art/collection/search/"+w.id,matches:[],caption:""};
}
function addCurrentPainting(){
  if(!museumWork?.title)return;
  addWorkToExhibit(artForWall(museumWork),el("museum-input").value.trim()||museumSelection.turns.filter(t=>t.role==="user").at(-1)?.text||"");
}
function addWorkToExhibit(item,remark){
  const existing=wall.items.find(w=>w.id===item.id);
  if(!existing && wall.items.length>=5){notice("展墙已有五幅画，请先移出一幅。");return;}
  if(!existing){
    item.caption=remark.slice(0,320);
    wall.items.push(item);
    if(!wall.anchor)wall.anchor=item.id;
    if(!wall.intent && item.caption)wall.intent=item.caption.slice(0,180);
    editWall();
  }
  showStudio();
  el("show-status").textContent="《"+item.name+"》已在你的展墙上。";
}
function showImage(w){
  const img=node("img");img.alt=w.name;img.src="/api/museum/image?id="+encodeURIComponent(w.id);
  img.onerror=()=>{img.onerror=null;if(w.image?.startsWith("https://images.metmuseum.org/"))img.src=w.image;};
  return img;
}
function sourceFor(w){
  const a=node("a","馆藏原页 ↗");a.href="https://www.metmuseum.org/art/collection/search/"+w.id;a.target="_blank";a.rel="noopener";return a;
}
function changeOrder(index,step){  // 观众可以把梅曲移到利皮前面。这里保存的作品顺序随后由 room.js 读作实际参观顺序。
  const other=index+step;if(other<0||other>=wall.items.length)return;
  [wall.items[index],wall.items[other]]=[wall.items[other],wall.items[index]];
  editWall();renderExhibition();announce("已调整展出顺序。");
}
function wallCard(w,index,preview){
  const fig=node("article",undefined,"show-piece");
  const mat=preview?button("",()=>walkWall(index)):node("div");
  mat.className="show-mat";if(preview)mat.setAttribute("aria-label","看《"+w.name+"》");mat.append(showImage(w));fig.append(mat);
  const body=node("div",undefined,"show-piece-body");
  body.append(node("h3",w.name));
  if(w.name!==w.title)body.append(node("small",w.title));
  body.append(node("small",[w.artist,w.date].filter(Boolean).join(" · ")));
  if(preview){
    if(w.caption)body.append(node("p",w.caption));
    body.append(sourceFor(w));
  }else{
    const controls=node("div",undefined,"show-piece-tools");
    const left=button("前移",()=>changeOrder(index,-1)),right=button("后移",()=>changeOrder(index,1));
    left.disabled=index===0;right.disabled=index===wall.items.length-1;
    controls.append(left,right,button("换画",()=>openPicker(w.id)),button("移出",()=>{
      wall.items=wall.items.filter(x=>x.id!==w.id);if(wall.anchor===w.id)wall.anchor=null;
      if(picking===w.id)picking=null;editWall();renderExhibition();announce("已移出《"+w.name+"》。");
    }));
    body.append(controls);
    const label=node("details"),summary=node("summary",w.caption?"编辑这幅的展签":"给这幅画写展签");
    const field=node("textarea");field.rows=2;field.maxLength=320;field.value=w.caption||"";
    field.setAttribute("aria-label","《"+w.name+"》的展签");
    field.oninput=()=>{w.caption=field.value;editWall();};
    label.append(summary,field);
    if(w.caption)body.append(node("p",w.caption,"show-label"));
    const basis=node("details");basis.append(node("summary","查看选画依据"));
    if(w.matches?.length)basis.append(node("small","检索线索 · "+w.matches.join("、")));
    basis.append(node("p",w.clue),sourceFor(w));body.append(label,basis);
    field.onchange=()=>{const visible=body.querySelector(".show-label");if(visible)visible.textContent=w.caption;};
  }
  fig.append(body);return fig;
}
function renderExhibition(preview=location.hash==="#studio/view"){
  preview=preview && wall.items.length>0;
  const has=wall.items.length>0;
  el("show-heading").textContent=preview?(wall.name||wall.theme||"我的小展"):"我的小展";
  el("show-edit").hidden=preview;el("show-visit").hidden=!preview;
  el("show-preview").hidden=preview||!has;el("show-draft").hidden=!has;
  el("show-theme").value=wall.intent;el("show-name").value=wall.name;el("show-text").value=wall.text;
  renderRoomFeature(preview);el("show-cover").hidden=true;el("show-starters").hidden=Boolean(wall.theme);
  el("show-propose").textContent=has && wall.theme?"重新找候选作品":"按主题找画";
  el("show-add").disabled=wall.items.length>=5;
  if(preview){
    el("show-opening").textContent=wall.text;el("show-opening").hidden=!wall.text;
    el("show-gallery").replaceChildren(...wall.items.map((w,i)=>wallCard(w,i,true)));
  }else{
    el("show-wall").replaceChildren(...wall.items.map((w,i)=>wallCard(w,i,false)));
    renderPicker();
  }
}
function openPicker(id){
  picking=id;readyGroup=false;renderPicker();
  el("show-picker").scrollIntoView({block:"nearest"});el("show-search").focus({preventScroll:true});
}
function pickWork(w){
  if(wall.items.some(x=>x.id===w.id))return;
  const target=wall.items.findIndex(x=>x.id===picking);
  if(target>=0){
    if(wall.anchor===picking)wall.anchor=null;
    wall.items[target]={...w,caption:""};
  }else if(wall.items.length<5){wall.items.push({...w,caption:""});}
  else return;
  if(!wall.theme){wall.theme=wall.pendingTheme||wall.intent;if(!wall.name)wall.name=wall.theme;}
  picking=null;readyGroup=false;editWall();renderExhibition();
  el("show-status").textContent="展墙已更新。";
}
function renderPicker(){
  const panel=el("show-picker");panel.hidden=picking===null;
  if(panel.hidden)return;
  const target=wall.items.find(x=>x.id===picking);
  el("show-picker-label").textContent=target?"替换《"+target.name+"》":"从候选作品中选一幅";
  const list=el("show-choices");list.replaceChildren();
  if(readyGroup && wall.pool.length){
    list.append(button("采用这组新提议",()=>applyProposal(wall.pendingTheme)));
  }
  const candidates=wall.pool.filter(w=>!wall.items.some(item=>item.id===w.id));
  if(!candidates.length)list.append(node("p","换个线索，在馆藏里继续找。"));
  for(const w of candidates){
    const option=button("",()=>pickWork(w));option.className="show-option";option.append(showImage(w));
    const copy=node("span");copy.append(node("strong",w.name),node("small",w.matches.join(" · ")||w.artist));
    option.append(copy,node("span",target?"替换":"加入"));list.append(option);
  }
}
function applyProposal(theme){  // 把建议变成可编辑的草案。已有的作品编号和展签可以保留，观众随后能删画、换画和重排。
  const anchor=wall.items.find(w=>w.id===wall.anchor);
  const plan=wall.pendingPlan,byId=new Map(wall.pool.map(w=>[w.id,w]));
  const selected=plan?.picks?.length?plan.picks.filter(p=>byId.has(p.id)).map(p=>{
    const work=byId.get(p.id);
    const name=/[\u4e00-\u9fff]/.test(work.name)?work.name:(p.name_zh||work.name);
    return {...work,name,caption:p.caption};
  }):wall.pool.slice(0,anchor?2:3);
  wall.items=[...(anchor?[anchor]:[]),...selected.map(w=>wall.items.find(old=>old.id===w.id)||{...w,caption:w.caption||""})];
  if(!wall.name || wall.name===wall.theme || wall.name===wall.suggestedName)wall.name=plan?.title||theme;
  wall.suggestedName=plan?.title||theme;
  wall.theme=theme;wall.intent=theme;picking=null;readyGroup=false;
  editWall();renderExhibition();
  el("show-status").textContent="已选入 "+wall.items.length+" 幅画。你可以换画、移动顺序，或给它们写一段开场白。";
  el("show-wall").scrollIntoView({block:"nearest"});
}
async function findForWall(theme,searchOnly=false){
  theme=theme.trim();if(!theme){(searchOnly?el("show-search"):el("show-theme")).focus();return;}
  searchJob?.abort();const job=new AbortController();searchJob=job;
  el("show-status").textContent="正在按你的线索查找馆藏…";el("show-propose").disabled=true;
  try{
    const result=await jsonRequest("/api/studio/proposal",{method:"POST",signal:job.signal,headers:{"Content-Type":"application/json"},
      body:JSON.stringify({theme,anchor:searchOnly?null:wall.anchor,arrange:!searchOnly,note:wall.items.find(w=>w.id===wall.anchor)?.caption||""})});
    if(searchJob!==job)return;
    wall.pool=result.candidates;wall.pendingTheme=theme;wall.pendingPlan=result.plan;saveWall();
    if(searchOnly)readyGroup=false;
    if(!wall.pool.length){readyGroup=false;el("show-status").textContent="馆藏里暂时没有找到这个线索。可以换一个物件、场景或画家名。";renderPicker();return;}
    if(result.partial){
      picking=picking||"add";readyGroup=false;renderPicker();
      el("show-status").textContent="没有作品同时匹配这些线索。下面列出部分匹配，点作品可自行选入。";
      el("show-picker").scrollIntoView({block:"nearest"});return;
    }
    if(!searchOnly && (!wall.items.length || (wall.items.length===1 && wall.items[0].id===wall.anchor && !wall.theme)))applyProposal(theme);
    else{
      if(!searchOnly){picking="add";readyGroup=true;}
      renderPicker();el("show-status").textContent="找到了 "+wall.pool.length+" 幅候选作品。";
      el("show-picker").scrollIntoView({block:"nearest"});
    }
  }catch(e){if(!job.signal.aborted)el("show-status").textContent=e.message;}
  finally{if(searchJob===job){searchJob=null;el("show-propose").disabled=false;}}
}
async function composeWall(){
  const theme=wall.intent.trim()||wall.name.trim();
  if(!theme){el("show-status").textContent="先写下你希望这个小展讲什么。";el("show-theme").focus();return;}
  writingJob?.abort();const job=new AbortController();writingJob=job;
  el("show-write").disabled=true;el("show-status").textContent="MUSE 正在按展出顺序读这些作品…";
  try{
    const data=await jsonRequest("/api/studio/statement",{method:"POST",signal:job.signal,headers:{"Content-Type":"application/json"},
      body:JSON.stringify({theme,title:wall.name,opening:wall.userOpening??wall.text,works:wall.items.map(x=>x.id),notes:Object.fromEntries(wall.items.map(x=>[x.id,x.caption||""]))})});
    if(writingJob!==job)return;
    el("show-text-proposal").textContent=data.text;el("show-text-offer").hidden=false;
    el("show-status").textContent="拟稿已就绪，可采用或继续保留自己的文字。";
    el("show-text-offer").scrollIntoView({block:"nearest"});
  }catch(e){if(!job.signal.aborted)el("show-status").textContent=e.message;}
  finally{if(writingJob===job){writingJob=null;el("show-write").disabled=false;}}
}
function wallChanged(){el("show-text-offer").hidden=true;editWall();}
function walkWall(index){
  const work=wall.items[index];if(!work)return;
  tourStop=index;const dialog=el("show-tour");
  el("show-tour-position").textContent=(index+1)+" / "+wall.items.length;
  el("show-tour-picture").replaceChildren(showImage(work));el("show-tour-name").textContent=work.name;
  el("show-tour-meta").textContent=[work.artist,work.date].filter(Boolean).join(" · ");
  el("show-tour-caption").textContent=work.caption||"";
  el("show-tour-prev").disabled=index===0;el("show-tour-next").textContent=index===wall.items.length-1?"看完，回到展墙":"下一幅　→";
  if(!dialog.open)dialog.showModal();el("show-tour-name").focus({preventScroll:true});
}
async function exportWall(){
  if(exporting)return;exporting=true;el("show-export").disabled=true;
  const items=wall.items.map(w=>({...w})),name=wall.name||wall.theme||"我的小展",intro=wall.text;
  try{
    const doc=document.implementation.createHTMLDocument(name);doc.documentElement.lang="zh-CN";
    const style=doc.createElement("style");style.textContent="body{max-width:760px;margin:40px auto;padding:0 22px;color:#302e29;background:#faf8f1;font:18px/1.75 Georgia,serif}figure{margin:42px 0}img{max-width:100%;max-height:65vh}a{color:#365b49}";
    doc.head.append(style);doc.body.append(node("h1",name),node("p",intro));
    let missing=0;
    for(const [i,w] of items.entries()){
      const fig=node("figure");
      try{
        const resp=await fetch("/api/museum/image?id="+w.id,{signal:AbortSignal.timeout(12000)});
        if(!resp.ok)throw Error();
        const blob=await resp.blob(),reader=new FileReader();
        const url=await new Promise((resolve,reject)=>{reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob);});
        const img=node("img");img.src=url;img.alt=w.name;fig.append(img);
      }catch{missing++;}
      fig.append(node("h2",(i+1)+". "+w.name),node("p",[w.artist,w.date].filter(Boolean).join(" · ")),node("p",w.caption||""),sourceFor(w));doc.body.append(fig);
    }
    const href=URL.createObjectURL(new Blob(["<!doctype html>"+doc.documentElement.outerHTML],{type:"text/html;charset=utf-8"}));
    const a=node("a");a.href=href;a.download="MUSE-"+name.replace(/[\\/:*?"<>|]/g,"").slice(0,45)+".html";a.click();setTimeout(()=>URL.revokeObjectURL(href),30000);
    el("show-visit-status").textContent=missing?"已保存网页。有 "+missing+" 幅图暂时无法嵌入，作品旁已附馆方链接。":"已保存含作品图片的展览网页。";
  }finally{exporting=false;el("show-export").disabled=false;}
}
function initExhibition(){
  const saved=readStorage(SHOW_STORE);
  wall=saved && Array.isArray(saved.items)&&Array.isArray(saved.pool)?saved:{intent:"",theme:"",name:"",text:"",items:[],pool:[],anchor:null};
  el("room-enter").onclick=el("room-visit").onclick=()=>showStudio(true,"room");
  el("room-sample").onclick=()=>showStudio(true,"example");
  el("show-back").onclick=continueLooking;el("museum-exhibit").onclick=addCurrentPainting;
  for(const theme of ["夜里航行的船","一封迟迟没有来的信","冬日的街道"]){
    el("show-starters").append(button(theme,()=>{wall.intent=theme;el("show-theme").value=theme;saveWall();findForWall(theme);}));
  }
  el("show-theme").oninput=()=>{searchJob?.abort();searchJob=null;el("show-propose").disabled=false;wall.intent=el("show-theme").value;wallChanged();};
  el("show-form").onsubmit=e=>{e.preventDefault();findForWall(el("show-theme").value);};
  el("show-search-form").onsubmit=e=>{e.preventDefault();findForWall(el("show-search").value,true);};
  el("show-add").onclick=()=>openPicker("add");el("show-picker-close").onclick=()=>{picking=null;readyGroup=false;searchJob?.abort();renderPicker();};
  el("show-name").oninput=()=>{wall.name=el("show-name").value;editWall();};
  el("show-text").oninput=()=>{wall.text=el("show-text").value;wall.userOpening=wall.text;wallChanged();};
  el("show-write").onclick=composeWall;
  el("show-accept").onclick=()=>{wall.userOpening??=wall.text;wall.text=el("show-text-proposal").textContent;el("show-text").value=wall.text;wallChanged();};
  el("show-preview").onclick=()=>showStudio(true,"view");el("show-revise").onclick=()=>showStudio();
  el("show-legacy").onclick=()=>showStudio(true,"pair");el("classic-back").onclick=()=>showStudio();
  el("show-read").onclick=()=>say([wall.name,wall.text,...wall.items.map(w=>w.name+"。"+(w.caption||""))].filter(Boolean).join("。"));
  el("show-walk").onclick=()=>walkWall(0);el("show-tour-close").onclick=()=>el("show-tour").close();
  el("show-tour-prev").onclick=()=>walkWall(tourStop-1);
  el("show-tour-next").onclick=()=>tourStop===wall.items.length-1?el("show-tour").close():walkWall(tourStop+1);
  el("show-tour").onkeydown=e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();walkWall(tourStop+(e.key==="ArrowLeft"?-1:1));}};
  el("show-export").onclick=exportWall;
}
