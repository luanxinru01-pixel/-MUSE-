"use strict";

let museumList, museumQuery="", museumSemantic=false, museumWork, museumPageRequest, museumTurnRequest;
let museumSelection, museumImageData, museumCorrecting=false, museumImageReady=false, museumLoading=false;
let museumPage=0;
let museumPendingQuestion="";
// OWL-ViT's top "a tall dark cypress tree" box for Met 436535, checked on the original.
const cypressBox=[73.25,6.84,92.29,67.82];
const windViews={
  left:{box:[0,0,Math.floor(cypressBox[0]),100],caption:"只看左边的云和麦田。你的目光往哪儿走？",label:"画面左侧，云与麦田"},
  whole:{box:[0,0,100,100],caption:"现在右边那棵深色的柏树也在画里了。",label:"整幅画，右侧可见柏树"},
  still:{box:cypressBox,caption:"顺着你的想法，沿着柏树从底部看到树尖。你的目光在哪儿停住？",label:"右侧柏树的局部"},
  windy:{box:[65,3,97,44],caption:"顺着你的想法，看树尖贴着云的地方。哪一笔最让你感觉到风？",label:"树尖和它旁边的云"}
};
let windView=null,windCompared=false,windPicking=false,windOwnBox=null;
function currentWindView(){
  if(windView==="own")return {box:windOwnBox,caption:"这是你指出的局部。哪一笔最接近你刚才说的感觉？",label:"观众自己指出的局部"};
  return windViews[windView];
}

function renderWind(){
  const visible=museumWork?.id==="436535" && museumImageReady;
  el("museum-wind").hidden=!visible;
  el("wind-body").hidden=!windView;
  el("wind-open").setAttribute("aria-expanded",String(Boolean(windView)));
  if(!visible || !windView)return;
  const view=currentWindView();
  drawPrint(el("wind-image"),museumImage(),view.box,view.label);
  el("wind-caption").textContent=windPicking?"在原画上点一下，或用方向键移到细节并按回车。":view.caption;
  el("wind-point").setAttribute("aria-pressed",String(windPicking));
  el("wind-toggle").textContent=windView==="whole"?"再只看左边":"看回整幅画";
  el("wind-choices").hidden=!windCompared;
}
function closeWind(){
  windView=null;windCompared=false;windPicking=false;windOwnBox=null;el("wind-letter").open=false;renderWind();
}
function windContext(){
  if(!windView)return "";
  const view=currentWindView();
  return "取景实验：《有柏树的麦田》。本轮 A 表示当前取景。观众目前看的是"+view.label+"（"+cropLabel(view.box)+"）。"+
    (windCompared?"观众已比较左侧取景和全画。":"观众已看过左侧取景。");
}
function chooseWind(choice){
  if(!windView || museumLoading)return;
  windPicking=false;
  if(choice==="own"){
    renderWind();
    el("museum-input").focus();
    return;
  }
  const opinion=choice==="still"?"画面稳下来了一点":"风反而更明显了";
  windView=choice;
  museumSelection.turns.push({role:"user",text:opinion,context:"比较左侧取景与全画"},
    {role:"assistant",text:windViews[choice].caption,evidence:"取景实验 · "+windViews[choice].label});
  museumSelection.turns=museumSelection.turns.slice(-20);
  rememberLooking();renderLooking();renderWind();
}
const museumImage = () => el("museum-image");
function museumSessionKey(id){return "muse.looking."+id;}
const museumNames={"435976":"信","436535":"有柏树的麦田","436528":"鸢尾花","436532":"戴草帽的自画像"};
function paintingTitle(w){return works?.[w.id]?.title||museumNames[w.id]||w.title;}
function lastPainting(){
  try{return sessionStorage.getItem("muse.lastPainting");}catch{return null;}
}
function continueLooking(){
  const id=lastPainting();
  if(id)openLooking(id);else showMuseum();
}
function activeDetail(){
  return museumWork?.details?.find(r=>r.label===museumSelection?.lens?.title);
}
function renderReading(){
  const lens=museumSelection.lens;
  const zoom=Boolean(lens && museumImageReady);
  el("museum-surface").hidden=zoom;el("museum-zoom").hidden=!zoom;el("museum-whole").hidden=!zoom;
  if(zoom)drawPrint(el("museum-zoom"),museumImage(),lens.crop,lens.title);
  const current=activeDetail(),details=museumWork.details||[];
  el("museum-reading-title").textContent=zoom?lens.title:"先看整幅画";
  el("museum-intro").textContent=zoom?(current?.reading||"你可以就这一处接着问，也可以把看到的写进笔记。"):(museumWork.intro||"正在读取作品介绍…");
  const last=museumSelection.turns.at(-1);
  el("museum-intro").hidden=Boolean(zoom && current && last?.text===current.reading);
  const overview=el("looking-overview"),viewKey=[museumWork.id,museumSelection.topicKey,zoom?lens.title:"whole",Boolean(museumSelection.anchor)].join("/");
  if(overview.dataset.current!==viewKey){overview.dataset.current=viewKey;overview.open=zoom||!museumSelection.anchor;}
  const next=details.length?details[(details.indexOf(current)+1)%details.length]:null;
  const clue=el("museum-clue");clue.hidden=!next||!museumImageReady;
  if(next){
    clue.textContent=(zoom?"再看":"看看")+next.label;
    clue.onclick=()=>{
      readDetail(next);
      if(matchMedia("(max-width:730px)").matches)el("museum-zoom").scrollIntoView({block:"nearest"});
    };
  }
  if(museumImageReady)el("museum-image-status").textContent=zoom?lens.title:el("museum-colors").open?"点原画选第一处，MUSE 会找一处颜色对照。":"点画中感兴趣的地方，可以放大看。";
  el("museum-input").placeholder=zoom?"关于"+lens.title+"，你想到了什么？":"你想到了什么？也可以直接问。";
}
function setReading(lens){
  el("museum-colors").open=false;
  museumCorrecting=false;
  if(windView)closeWind();
  museumSelection.lens=lens;rememberLooking();renderLooking();
}
function readDetail(detail){
  setReading({work:museumWork.id,title:detail.label,crop:detail.box});
  announce("已放大"+detail.label);
}
function currentLooking(){return museumWork && !el("museum").hidden && !el("museum-view").hidden;}
function rememberLooking(){if(museumWork)store(museumSessionKey(museumWork.id),museumSelection);}
function leaveMuseum(){
  museumPageRequest?.abort();museumTurnRequest?.abort();
  museumPageRequest=null;museumTurnRequest=null;museumLoading=false;museumPendingQuestion="";
  el("museum").hidden=true;
  if(typeof micTarget!=="undefined" && micTarget==="museum-input")cancelRecording();
}
function showMuseumShell(browsing){
  active?.abort();cancelRecording();stopSpeech();leaveFrame();leaveStudio();
  for(const page of ["frame-room","guide","studio","record"])el(page).hidden=true;
  for(const id of ["nav-studio","nav-record"])el(id).removeAttribute("aria-current");
  el("nav-guide").setAttribute("aria-current","page");el("museum").hidden=false;
  el("museum-browse").hidden=!browsing;el("museum-view").hidden=browsing;
}
function linkForImage(w){return "/api/museum/image?id="+encodeURIComponent(w.id);}
function galleryCard(w,trip){
  const b=button("",()=>{
    if(!trip?.from && !el("museum-browse").hidden){
      history.replaceState({...history.state,museShelf:{id:w.id,page:museumPage,q:museumQuery,semantic:museumSemantic,y:window.scrollY}},"",location.href);
    }
    openLooking(w.id,w,undefined,trip?.from?trip:undefined);
  });b.dataset.work=w.id;b.className="museum-card";
  const image=new Image();image.alt="";image.loading="lazy";image.referrerPolicy="no-referrer";
  image.src=w.image;image.onerror=()=>{image.onerror=null;if(w.image!==linkForImage(w))image.src=linkForImage(w)};
  const body=node("span");body.append(node("strong",paintingTitle(w)),node("small",[works[w.id]?.artist||w.artist,w.date].filter(Boolean).join(" · ")));
  b.append(image,body);return b;
}
async function browseMuseum(page=0){
  museumPageRequest?.abort();const ctrl=new AbortController();museumPageRequest=ctrl;
  el("museum-results-info").textContent="正在查找馆藏…";
  const params=new URLSearchParams({q:museumQuery,page:String(page),semantic:museumSemantic?"1":"0"});
  try{
    const data=await jsonRequest("/api/museum/browse?"+params,{signal:ctrl.signal});
    if(museumPageRequest!==ctrl)return;
    museumList=data;museumPage=data.page;
    el("museum-cards").replaceChildren(...data.works.map(galleryCard));
    el("museum-total").textContent="从大都会艺术博物馆的 "+data.collection.toLocaleString()+" 件开放馆藏开始。";
    el("museum-results-info").textContent=museumQuery?data.engine+" · "+data.total+" 个结果":"";
    el("museum-page").textContent=(data.page+1)+" / "+Math.max(1,Math.ceil(data.total/data.page_size));
    el("museum-prev").disabled=data.page===0;el("museum-next").disabled=(data.page+1)*data.page_size>=data.total;
    if(!data.total)el("museum-results-info").textContent="没有找到相符作品。可以换一个画家名或英文关键词。";
  }catch(error){if(!ctrl.signal.aborted)el("museum-results-info").textContent=error.message}
}
function showMuseum(focus=true,returnToShelf=false){
  const shelf=location.hash==="#collection"?history.state?.museShelf:(returnToShelf?history.state?.museOriginShelf:null);
  leaveMuseum();showMuseumShell(true);setPageHash("#collection");
  if(shelf){
    museumQuery=shelf.q;museumSemantic=shelf.semantic;museumPage=shelf.page;
    el("museum-query").value=museumQuery;el("museum-semantic").checked=museumSemantic;
    history.replaceState({...history.state,museShelf:shelf},"",location.href);
    browseMuseum(museumPage).then(()=>{
      if(location.hash!=="#collection")return;
      window.scrollTo(0,shelf.y);el("museum-cards").querySelector('[data-work="'+CSS.escape(shelf.id)+'"]')?.focus({preventScroll:true});
    });
    return;
  }
  browseMuseum(museumPage);
  if(focus){el("museum-title").focus();window.scrollTo(0,0)}
}
const asPct=n=>Math.max(0,Math.min(100,Math.round(n)));
function atLocation(p){
  const row=p.y<34?"上":p.y>66?"下":"中",col=p.x<34?"左":p.x>66?"右":"中";
  return (row==="中" && col==="中"?"中央":col+row)+"（"+p.x+"%，"+p.y+"%）";
}
function sampleColor(p){
  const data=museumImageData.data;
  const x=Math.round(p.x*63/100),y=Math.round(p.y*63/100);
  const rgb=[0,0,0];let n=0;
  for(let j=Math.max(0,y-3);j<=Math.min(63,y+3);j++)
    for(let i=Math.max(0,x-3);i<=Math.min(63,x+3);i++){
      const k=4*(j*64+i);for(let c=0;c<3;c++)rgb[c]+=data[k+c];n++;
    }
  return rgb.map(v=>Math.round(v/n));
}
function light(rgb){return Math.round(.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]);}
function contrastPoint(a){
  const ref=sampleColor(a);let best,score=-1;
  for(let x=15;x<=85;x+=10)for(let y=15;y<=85;y+=10){
    if(Math.hypot(x-a.x,y-a.y)<28)continue;
    const rgb=sampleColor({x,y});
    const difference=rgb.reduce((n,v,i)=>n+(v-ref[i])**2,0);
    if(difference>score){score=difference;best={x,y}}
  }
  return best;
}
function regionBox(p){
  const left=Math.max(0,Math.min(74,p.x-13)),top=Math.max(0,Math.min(74,p.y-13));
  return [left,top,left+26,top+26];
}
function pointData(p){
  const rgb=sampleColor(p);return atLocation(p)+"，局部平均亮度 "+light(rgb)+"/255，RGB "+rgb.join("/");
}
function comparisonText(){
  const s=museumSelection;
  if(!el("museum-colors").open || !s.a || !s.b || !museumImageData)return "";
  return (s.lead?"MUSE 起选 A":"观众指出 A")+" 位于"+pointData(s.a)+"。"+
    (s.edited?"观众修正 B":"MUSE 以颜色差异推荐 B")+" 位于"+pointData(s.b)+"。";
}
function pin(id,p){
  const mark=el(id);mark.hidden=!p;
  if(p){mark.style.left=p.x+"%";mark.style.top=p.y+"%"}
}
function renderLooking(){
  const s=museumSelection;
  renderReading();
  const live=Boolean(el("museum-colors").open && museumImageReady && s.a && s.b);
  pin("museum-pin-a",live?s.a:null);pin("museum-pin-b",live?s.b:null);
  el("museum-pair").hidden=el("museum-compare").hidden=el("museum-correct").hidden=!live;
  el("museum-save").disabled=!museumWork.title;
  el("museum-correct").setAttribute("aria-pressed",String(museumCorrecting));
  el("museum-start").disabled=!museumImageReady;
  if(live){
    const aText=(s.lead?"A · MUSE 先选":"A · 你指出的地方")+" · "+atLocation(s.a);
    const bText=(s.edited?"B · 你调整的位置":"B · MUSE 找的色彩对照")+" · "+atLocation(s.b);
    el("museum-a-label").textContent=aText;el("museum-b-label").textContent=bText;
    drawPrint(el("museum-a"),museumImage(),regionBox(s.a),aText);drawPrint(el("museum-b"),museumImage(),regionBox(s.b),bText);
  }
  const thread=el("museum-thread");
  const previousExpanded=thread.dataset.topic===s.topicKey && thread.querySelector(":scope > details")?.open;
  thread.dataset.topic=s.topicKey;
  const nodes=s.turns.map(t=>{
    const line=node("div",undefined,t.role==="user"?"museum-visitor":"museum-agent");
    line.append(node("small",t.role==="user"?"你":t.evidence?"MUSE · "+t.evidence:"MUSE"),node("p",t.text));
    const suggested=t.role==="assistant"&&museumWork.details?.find(d=>d.id===t.inspectFocus);
    if(suggested&&museumImageReady&&t===s.turns.at(-1)&&suggested.id!==activeDetail()?.id){
      line.append(dialogueAction("在画中看"+suggested.label,()=>readDetail(suggested),"looking-inspect-answer"));
    }
    if(t.related){
      const compare=galleryCard(t.related,{from:museumWork.id,to:t.related.id,title:paintingTitle(museumWork),
        key:s.topicKey,anchor:s.anchor||s.turns.find(turn=>turn.role==="user")?.text||"两幅画有什么联系？"});
      compare.setAttribute("aria-label","进入对照作品 "+t.related.title);
      line.append(compare);
    }
    if(t.letter){
      const link=node("a","读梵高给提奥的第 783 封信 ↗");link.href=el("wind-letter").querySelector("a").href;
      link.target="_blank";link.rel="noopener";line.append(link);
    }
    if(t.role==="assistant")appendGuideTurnInfo(line,t);
    if(t.sources?.length)line.append(sourceDrawer(t.sources));
    if(t.museumSource){
      const link=node("a","核对大都会博物馆的作品记录 ↗");
      link.href="https://www.metmuseum.org/art/collection/search/"+museumWork.id;link.target="_blank";link.rel="noopener";line.append(link);
    }
    return line;
  });
  const latest=s.turns.map(t=>t.role).lastIndexOf("user");
  if(latest>0){
    const past=node("details",undefined,"looking-past");
    past.open=Boolean(previousExpanded);
    const older=nodes.splice(0,latest),body=node("div");
    past.append(node("summary","之前的 "+s.turns.slice(0,latest).filter(t=>t.role==="user").length+" 轮对话"));
    body.append(...older);past.append(body);nodes.unshift(past);
  }
  if(museumLoading && museumPendingQuestion){
    const pending=node("div",undefined,"museum-visitor");
    pending.append(node("small","你"),node("p",museumPendingQuestion));nodes.push(pending);
  }
  el("museum-thread").replaceChildren(...nodes);
  el("museum-send").disabled=museumLoading;el("museum-compare").disabled=el("museum-related").disabled=museumLoading;
  el("museum-background").disabled=museumLoading;
  renderLookingDialogue();
}
function selectPoint(p,lead=false){
  if(!museumImageReady)return;
  if(windPicking && !lead){
    windOwnBox=regionBox(p);windView="own";windPicking=false;renderWind();renderLooking();
    el("museum-image-status").textContent="你指出的局部已在取景实验中放大。";
    el("wind-point").focus();
    return;
  }
  if(windView)closeWind();
  if(!el("museum-colors").open && !lead){
    setReading({work:museumWork.id,title:"你选的细节",crop:regionBox(p)});
    el("museum-whole").focus({preventScroll:true});
    return;
  }
  if(museumTurnRequest){museumTurnRequest.abort();museumTurnRequest=null;museumLoading=false}
  if(museumCorrecting){museumSelection.b=p;museumSelection.edited=true;museumCorrecting=false;}
  else{museumSelection.a=p;museumSelection.b=contrastPoint(p);museumSelection.edited=false;museumSelection.lead=lead;}
  rememberLooking();renderLooking();
  el("museum-feedback").textContent="";
  el("museum-image-status").textContent=comparisonText().replace(/，局部平均亮度[^。]+/g,"")+" 可以比较两处，或重新指定 B。";
}
function imageLoaded(){
  if(!currentLooking() || museumImage().getAttribute("src")!==linkForImage(museumWork) || !museumImage().naturalWidth)return;
  const img=museumImage();el("museum-surface").style.setProperty("--art-ratio",img.naturalWidth/img.naturalHeight);
  const small=document.createElement("canvas");small.width=64;small.height=64;
  const ctx=small.getContext("2d",{willReadFrequently:true});ctx.drawImage(img,0,0,64,64);
  museumImageData=ctx.getImageData(0,0,64,64);museumImageReady=true;
  renderWind();
  renderLooking();
}
async function openLooking(id,seed,savedLook,trip){
  const originShelf=location.hash==="#collection"?history.state?.museShelf:history.state?.museOriginShelf;
  leaveMuseum();showMuseumShell(false);setPageHash("#look/"+id);
  if(originShelf)history.replaceState({...history.state,museOriginShelf:originShelf},"",location.href);
  if(trip)history.replaceState({...history.state,museLookingTrip:trip},"",location.href);
  try{sessionStorage.setItem("muse.lastPainting",id);}catch{}
  museumWork=seed||{id,title:""};museumImageReady=false;museumImageData=null;museumCorrecting=false;
  closeWind();
  museumSelection=readStorage(museumSessionKey(id))||{turns:[],a:null,b:null};
  initLookingTopic(museumSelection);
  if(savedLook?.topic_key && savedLook.topic_key!==museumSelection.topicKey)replaceLookingTopic(savedLook.topic_key,savedLook.anchor);
  if(savedLook)museumSelection.lens=savedLook.lens||null;
  renderLookingReturn();
  el("museum-colors").open=Boolean(savedLook?.a && savedLook?.b && !savedLook.lens);
  el("museum-more").open=false;
  if(savedLook?.a && savedLook?.b){
    Object.assign(museumSelection,{a:savedLook.a,b:savedLook.b,edited:savedLook.edited,lead:false});
    rememberLooking();
  }
  el("museum-work-title").textContent=seed?.title||"载入作品…";el("museum-meta").textContent=seed?.artist||"";
  el("museum-intro").textContent="正在读取作品介绍…";el("museum-evidence").textContent="";
  el("museum-input").value=museumSelection.draft||"";el("museum-feedback").textContent="";el("museum-classic").hidden=!works[id];
  el("museum-source").href="https://www.metmuseum.org/art/collection/search/"+id;
  el("museum-image-status").textContent="正在读取馆方原图…";museumImage().alt=seed?.title||"馆藏原画";
  museumImage().src=linkForImage(museumWork);renderLooking();
  el("museum-work-title").focus();window.scrollTo(0,0);
  const ctrl=new AbortController();museumPageRequest=ctrl;
  try{
    const w=await jsonRequest("/api/museum/work?id="+id,{signal:ctrl.signal});
    if(museumPageRequest!==ctrl)return;
    museumWork=w;el("museum-work-title").textContent=paintingTitle(w);el("museum-meta").textContent=works[id]?[works[id].artist,works[id].date,works[id].medium].join(" · "):[w.artist,w.date,w.medium].filter(Boolean).join(" · ");
    el("museum-intro").textContent=w.intro;museumImage().alt=w.alt||w.title;
    el("museum-evidence").textContent="馆藏信息来自大都会博物馆。项目原有的 AI 画面描述为："+(w.description||w.alt||"本条目暂无描述。");
    if(museumImage().complete && museumImage().naturalWidth)imageLoaded();else renderLooking();
    if(museumSelection.attempt)showMuseumFailure(museumSelection.attempt);
    return true;
  }catch(error){if(!ctrl.signal.aborted)el("museum-intro").textContent=error.message;}
}
function imageForCloud(image,max){
  const canvas=document.createElement("canvas"),ratio=Math.min(1,max/Math.max(image.naturalWidth,image.naturalHeight));
  canvas.width=Math.round(image.naturalWidth*ratio);canvas.height=Math.round(image.naturalHeight*ratio);
  canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);return canvas.toDataURL("image/jpeg",.78);
}
function museumCropForCloud(state){
  if(windView==="whole")return "";
  if(windView)return el("wind-image").toDataURL("image/jpeg",.72);
  if(state.lens)return el("museum-zoom").toDataURL("image/jpeg",.72);
  return comparisonText()?el("museum-a").toDataURL("image/jpeg",.78):"";
}
function showMuseumFailure(attempt){
  const actions=[node("span",attempt.error||"这条提问未完成。"),button("重试这次提问",()=>askMuseum(attempt.question,attempt.options))];
  if(attempt.cloud)actions.push(button("改用本机回答这一问",()=>askMuseum(attempt.question,{...attempt.options,local:true})));
  el("museum-feedback").replaceChildren(...actions);
}
async function askMuseum(question,options={}){
  question=question.trim();if(!question||museumLoading)return;
  const state=museumSelection,config=guideConfig(options.local),cloud=guideLegacyVision(options.local)&&!options.companion&&!state.companion;
  if(cloud&&!museumImageReady){el("museum-feedback").textContent="请等原画载入后再开始读图。";return;}
  const ctrl=new AbortController();museumTurnRequest=ctrl;museumLoading=true;museumPendingQuestion=question;
  const lens=state.lens,experiment=windContext(),anchor=state.anchor||question;
  const purpose=options.purpose||state.composeMode||"explore";
  const context=experiment||(lens?"正在看"+lens.title+"。"+cropLabel(lens.crop):comparisonText());
  const companion=options.companion||state.companion;
  const observation=[context,options.peerNote&&companion?"观众看《"+companion.title+"》时说："+options.peerNote:""].filter(Boolean).join(" ").slice(0,450);
  const prior=state.turns.slice(-8).map(t=>({role:t.role,text:(t.text+(t.context?" ["+t.context+"]":"")).slice(0,750)}));
  state.attempt=null;
  el("museum-feedback").textContent=companion?"正在对照两幅画的资料…":cloud?"正在看原画…":"正在读这幅画的资料…";
  renderLooking();el("museum-thread").scrollTop=el("museum-thread").scrollHeight;
  try{
    const response=await jsonRequest("/api/museum/turn",{method:"POST",signal:ctrl.signal,headers:{"Content-Type":"application/json"},
      body:JSON.stringify({...config,work:museumWork.id,question:question.slice(0,750),prior,observation,focus:activeDetail()?.id||"",
        last_focus:state.turns.filter(t=>t.role==="assistant").at(-1)?.focus||"",mode:cloud?"cloud":"local",
        anchor_question:anchor.slice(0,750),purpose,compare_to:companion?.id||null,
        image:cloud?imageForCloud(museumImage(),800):"",crop_image:cloud?museumCropForCloud(state):""})});
    if(museumTurnRequest!==ctrl)return;
    if(!state.anchor){state.anchor=anchor;state.anchorLens=lens||null;}
    if(companion)state.companion=companion;
    state.composeMode=null;
    state.turns.push({role:"user",text:question,context,guided:!!options.guided},
      {role:"assistant",text:response.reply,evidence:response.evidence,sources:response.sources,...guideTurnInfo(response),related:response.related,
       letter:response.source_id==="vangogh-783",museumSource:response.museum_source,focus:response.focus||activeDetail()?.id||"",
       inspectFocus:response.inspect_focus,followup:response.followup,purpose});
    state.turns=state.turns.slice(-20);
    if(purpose==="revisit" && !companion && state.lens===lens)setReading(state.anchorLens||null);
    else{
      const focus=museumWork.details?.find(r=>r.id===response.focus);
      if(focus && state.lens===lens)readDetail(focus);
      if(response.view==="whole" && state.lens===lens)setReading(null);
    }
    if(el("museum-input").value.trim()===question){el("museum-input").value="";state.draft="";}
    el("museum-feedback").textContent="";rememberLooking();if(autoRead&&!visit.quiet)say(response.reply);
  }catch(error){
    if(!ctrl.signal.aborted){
      state.attempt={question,options:{...options,purpose},error:error.message,cloud:cloud||["openai","deepseek","ollama"].includes(config.provider)};rememberLooking();showMuseumFailure(state.attempt);
    }
  }finally{
    if(museumTurnRequest===ctrl){museumTurnRequest=null;museumLoading=false;museumPendingQuestion="";renderLooking();el("museum-thread").scrollTop=el("museum-thread").scrollHeight;}
  }
}
function initMuseum(){
  initLookingDialogue();
  el("museum-enter").onclick=()=>openLooking("436896");
  el("museum-background").onclick=()=>askMuseum("画家与时代");
  el("museum-whole").onclick=()=>{setReading(null);el("museum-surface").focus({preventScroll:true});};
  el("museum-colors").ontoggle=()=>{
    if(!currentLooking()||!museumSelection)return;
    if(el("museum-colors").open && museumSelection.lens){museumSelection.lens=null;rememberLooking();}
    renderLooking();
  };
  el("museum-input").oninput=()=>{museumSelection.draft=el("museum-input").value;rememberLooking();};
  el("wind-open").onclick=()=>{
    if(windView){closeWind();return;}
    setReading(null);windView="left";renderWind();
  };
  el("wind-toggle").onclick=()=>{
    windPicking=false;
    windView=windView==="whole"?"left":"whole";
    if(windView==="whole")windCompared=true;
    renderWind();
  };
  el("wind-point").onclick=()=>{
    windPicking=!windPicking;renderWind();
    el("museum-image-status").textContent=windPicking?"请在原画上指出自己的细节，或用方向键选择后按回车。":"可在原画上重新点选 A。";
    if(windPicking){
      el("museum-surface").focus();
    }
  };
  for(const element of el("wind-choices").querySelectorAll("[data-wind]")){
    element.onclick=()=>chooseWind(element.dataset.wind);
  }
  el("museum-search").onsubmit=e=>{e.preventDefault();museumQuery=el("museum-query").value.trim();museumSemantic=el("museum-semantic").checked;browseMuseum()};
  for(const q of ["窗","海边","梵高","读信","自画像"])el("museum-shortcuts").append(button(q,()=>{el("museum-query").value=q;el("museum-search").requestSubmit()}));
  el("museum-prev").onclick=()=>browseMuseum(museumPage-1);el("museum-next").onclick=()=>browseMuseum(museumPage+1);
  el("museum-back").onclick=()=>showMuseum(true,true);
  el("museum-random").onclick=async()=>{
    try{const result=await jsonRequest("/api/museum/random");openLooking(result.id,result)}
    catch(e){notice(e.message)}
  };
  museumImage().onload=imageLoaded;
  museumImage().onerror=()=>{
    if(!currentLooking())return;
    el("museum-image-status").textContent="馆方图像未能载入。";
    el("museum-image-status").append(button("重试原图",()=>{museumImage().src=linkForImage(museumWork)}));
  };
  el("museum-start").onclick=()=>{museumCorrecting=false;selectPoint(contrastPoint({x:50,y:50}),true);};
  el("museum-correct").onclick=()=>{museumCorrecting=!museumCorrecting;renderLooking();el("museum-image-status").textContent=museumCorrecting?"点原画，替换 MUSE 提议的 B。":"点原画重新选择 A。";el("museum-surface").focus({preventScroll:true})};
  const surface=el("museum-surface");
  surface.onclick=e=>{const r=surface.getBoundingClientRect();selectPoint({x:asPct((e.clientX-r.left)*100/r.width),y:asPct((e.clientY-r.top)*100/r.height)})};
  let cursor={x:50,y:50};
  surface.onfocus=()=>{cursor={...(museumCorrecting?museumSelection?.b:museumSelection?.a)||{x:50,y:50}}};
  surface.onkeydown=e=>{
    const offsets={ArrowDown:[0,5],ArrowUp:[0,-5],ArrowLeft:[-5,0],ArrowRight:[5,0]};
    if(e.key==="Enter"||e.key===" "){e.preventDefault();selectPoint({...cursor});return;}
    if(!offsets[e.key])return;e.preventDefault();const [x,y]=offsets[e.key];cursor={x:asPct(cursor.x+x),y:asPct(cursor.y+y)};
    pin(museumCorrecting?"museum-pin-b":"museum-pin-a",cursor);el("museum-image-status").textContent="待确认位置 "+atLocation(cursor)+"，按回车确认。";
  };
  el("museum-form").onsubmit=e=>{e.preventDefault();submitLookingQuestion();};
  el("museum-mic").onclick=()=>toggleMic("museum-input");el("museum-mic").disabled=!catalog.speech;
  el("museum-related").onclick=()=>askMuseum("沿着刚才的线索，从馆藏找一幅作对照。");
  el("museum-compare").onclick=()=>{if(windView)closeWind();askMuseum("请对照我标出的 A 和 B，结合刚才的想法，带我再看一眼。");};
  el("museum-frame").onclick=()=>openMuseumFrame(museumWork.id,museumSelection.lens?{title:"",crop:museumSelection.lens.crop}:undefined);
  el("museum-classic").onclick=()=>{const id=museumWork.id;switchPage(false);if(visit.current!==id)turn("open",id)};
  el("museum-save").onclick=()=>saveLookingNote(false);
}
function saveLookingNote(includeReply=false){
    const remark=el("museum-input").value.trim()||museumSelection.turns.filter(t=>t.role==="user"&&!t.guided).at(-1)?.text||museumSelection.anchor||"";
    const colors=Boolean(comparisonText()),lens=windView?{work:museumWork.id,title:currentWindView().label,crop:currentWindView().box.map(Math.round)}:museumSelection.lens||null;
    if(!remark && !colors && !lens){el("museum-feedback").textContent="想记住什么？写一句话，再点“记到笔记里”。";el("museum-input").focus();return;}
    const item={id:museumWork.id,title:paintingTitle(museumWork),a:colors?museumSelection.a:null,b:colors?museumSelection.b:null,lens,
      edited:colors&&Boolean(museumSelection.edited),remark,topic_key:museumSelection.topicKey,anchor:museumSelection.anchor||null};
    if(includeReply)item.answer=museumSelection.turns.filter(t=>t.role==="assistant").at(-1)?.text||"";
    const records=visit.looks||[];
    if(!records.some(x=>JSON.stringify(x)===JSON.stringify(item))){
      if(records.length>=80){notice("本次参观的记录已满，可先导出。");return}
      visit.looks=[...records,item];store(STORE,visit);
    }
    el("museum-feedback").replaceChildren(document.createTextNode("已记下。 "),button("查看我的笔记",()=>switchPage(true)));
}

async function openMuseumFrame(id,saved){
  if(works[id]){showFrame(id,saved);return;}
  const origin=location.hash;
  try{
    const w=(museumWork?.id===id && museumWork.intro)?museumWork:await jsonRequest("/api/museum/work?id="+id);
    if(location.hash!==origin)return;
    otherFrameWorks.set(id,{...w,image:linkForImage(w),overview:w.intro,url:"https://www.metmuseum.org/art/collection/search/"+id});
    showFrame(id,saved);
  }catch(error){notice(error.message)}
}
function otherFrameReply(){
  const img=frameEl("frame-original-image");
  if(!img.complete || !img.naturalWidth)throw Error("请等原图显示后再试。");
  const sample=document.createElement("canvas");sample.width=sample.height=32;
  const ctx=sample.getContext("2d");ctx.drawImage(img,0,0,32,32);
  const pixels=ctx.getImageData(0,0,32,32).data;
  const crop=frameBox;
  function average(box){
    const sum=[0,0,0];let total=0;
    for(let y=0;y<32;y++)for(let x=0;x<32;x++){
      const px=(x+.5)*100/32,py=(y+.5)*100/32;
      if(px<box[0]||px>box[2]||py<box[1]||py>box[3])continue;
      for(let c=0;c<3;c++)sum[c]+=pixels[(y*32+x)*4+c];total++;
    }
    return sum.map(n=>Math.round(n/total));
  }
  const ref=average(crop);let best,score=-1;
  for(const x of [4,25,48,68])for(const y of [4,25,48,68]){
    const rect=[x,y,x+26,y+26];if(rect.join()===crop.join())continue;
    const rgb=average(rect),difference=rgb.reduce((n,v,i)=>n+(v-ref[i])**2,0);
    if(difference>score){best={rect,rgb};score=difference;}
  }
  const change=light(best.rgb)-light(ref);
  const reading=Math.abs(change)<12?"两处平均明暗接近。并排看，你先注意到哪一种颜色？":change>0?"这一块比你的取景更亮。把画框移过来，谁或什么最先吸引你？":"这一块比你的取景更暗。框外少了哪些光亮，让你改变了判断？";
  return {crop:best.rect,label:"一个色彩对照",reading:"我按原画像素和你的取景比较了 16 个局部。"+reading};
}

function clearLookingDrafts(){
  try {
    const keys=Object.keys(localStorage).filter(k=>k.startsWith("muse.looking."));
    keys.forEach(k=>localStorage.removeItem(k));
    localStorage.removeItem(FRAME_STORE);
    sessionStorage.removeItem("muse.lastPainting");
  } catch { /* Session data remains usable when storage is unavailable. */ }
  frameDrafts={}; frameWork=catalog.works[0].id;
}
