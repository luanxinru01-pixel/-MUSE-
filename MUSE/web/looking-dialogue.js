"use strict";

// Each work keeps its open question and the turns belonging to it. Older saved
// visits contain only a list of turns; their first question becomes the anchor.
const entryQuestions={
  "436896":["这两个人是什么关系？","为什么男子只露出一张脸？"],
  "437073":["窗台上的东西为什么像伸到了画外？","她手里的苹果有什么含义？"],
  "436839":["画里为什么会出现两簇火焰？","她把手放在头骨上，有什么含义？"],
  "435976":["信都垂下来了，她在做什么？","我们能知道信里写了什么吗？"],
  "436535":["画家怎么让静止的麦田看起来有风？","右侧的柏树改变了什么？"]
};
function initLookingTopic(state){
  state.turns=Array.isArray(state.turns)?state.turns:[];
  state.topics=Array.isArray(state.topics)?state.topics:[];
  state.topicKey||=crypto.randomUUID();
  state.anchor??=state.turns.find(t=>t.role==="user")?.text||"";
}
function replaceLookingTopic(key,seed){
  const s=museumSelection;
  if(key && key===s.topicKey)return;
  const previous={key:s.topicKey,anchor:s.anchor,turns:s.turns,draft:s.draft||"",lens:s.lens||null,anchorLens:s.anchorLens||null,companion:s.companion||null};
  const found=key?s.topics.find(t=>t.key===key):null;
  s.topics=s.topics.filter(t=>t.key!==key);
  if(previous.anchor||previous.draft)s.topics.push(previous);
  const next=found||{key:key||crypto.randomUUID(),anchor:seed||"",turns:[]};
  Object.assign(s,{topicKey:next.key,anchor:next.anchor,turns:next.turns,draft:next.draft||"",lens:next.lens||null,anchorLens:next.anchorLens||null,
    companion:next.companion||null,composeMode:null,attempt:null});
  el("museum-input").value=s.draft;el("museum-feedback").replaceChildren();el("looking-history").open=false;
  closeWind();el("museum-colors").open=false;rememberLooking();renderLooking();
}
function dialogueAction(label,fn,id){
  const b=button(label,fn);if(id)b.id=id;b.disabled=museumLoading;return b;
}
function renderLookingDialogue(){
  const s=museumSelection, last=s.turns.filter(t=>t.role==="assistant").at(-1);
  el("looking-topic").hidden=!s.anchor;
  el("looking-anchor").textContent=s.anchor;
  el("looking-new").disabled=museumLoading;
  const scope=el("looking-scope");scope.hidden=!s.companion;scope.disabled=museumLoading;
  if(s.companion)scope.textContent="正在与《"+s.companion.title+"》对读 · 切回单幅";
  const starters=el("looking-starters");
  const ready=Boolean(museumWork.title&&museumWork.intro);
  starters.hidden=Boolean(s.anchor||s.turns.length||!ready||museumLoading);
  if(!starters.hidden){
    const detail=activeDetail();
    const prompts=detail?["“"+detail.label+"”和整幅画有什么关系？","这一处能支持怎样的解读？"]:
      entryQuestions[museumWork.id]||["这幅画最值得先注意什么？","从哪一处能看出画面的重心？"];
    starters.replaceChildren(node("span","问 MUSE"),...prompts.map(q=>dialogueAction(q,()=>askMuseum(q))));
  }
  const history=el("looking-history");history.hidden=!s.topics.length;
  if(s.topics.length){
    history.querySelector("div").replaceChildren(...[...s.topics].reverse().map(t=>dialogueAction(t.anchor||t.draft,()=>replaceLookingTopic(t.key))));
  }
  const opposing=s.composeMode==="challenge";el("looking-compose-mode").hidden=!opposing;
  if(opposing)el("museum-input").placeholder="我不同意刚才说的……我在画里看到……";
  const next=el("looking-next");
  next.replaceChildren();next.hidden=!last||museumLoading||opposing||Boolean(s.attempt);
  if(next.hidden)return;
  const detail=museumWork.details?.find(d=>d.id===(last.inspectFocus||last.focus));
  const focus=activeDetail();
  if(last.followup && s.turns.at(-2)?.text!==last.followup){
    next.append(dialogueAction(last.followup,()=>askMuseum(last.followup,{guided:true}),"looking-followup"));
  }else if(detail&&!last.inspectFocus&&detail.id!==focus?.id&&museumImageReady){
    next.append(dialogueAction("去画里看"+detail.label,()=>readDetail(detail),"looking-inspect"));
  }
  const canRevisit=last.purpose!=="revisit" && s.anchor && (s.turns.length>2||s.lens||last.related);
  if(last.purpose!=="evidence" && !last.related && (!canRevisit||last.purpose==="explore"&&!last.followup)){
    next.append(dialogueAction("哪一处能支持这个说法？",()=>askMuseum("哪一处能支持你刚才的说法？",{purpose:"evidence",guided:true}),"looking-evidence"));
  }
  if(canRevisit){
    next.append(dialogueAction("回到最初的问题",()=>askMuseum("回到我最初的问题："+s.anchor,{purpose:"revisit",guided:true}),"looking-revisit"));
  }
  next.append(dialogueAction("我有不同看法",()=>{
    s.composeMode="challenge";rememberLooking();renderLooking();el("museum-input").focus();
  },"looking-challenge"));
  if(last.purpose==="revisit"){
    next.replaceChildren(dialogueAction("把这次讨论记到笔记里",()=>saveLookingNote(true),"looking-keep"),
      dialogueAction("另聊一个问题",()=>{replaceLookingTopic();el("museum-input").focus();}));
  }
}
function renderLookingReturn(){
  const panel=el("looking-return"),trip=history.state?.museLookingTrip;
  panel.hidden=!trip||trip.to!==museumWork.id;
  if(panel.hidden)return;
  panel.replaceChildren(node("span","从《"+trip.title+"》带来的问题"),node("p",trip.anchor),
    button("回到《"+trip.title+"》一起回答",async()=>{
      const companion={id:museumWork.id,title:paintingTitle(museumWork)};
      const note=museumSelection.turns.filter(t=>t.role==="user"&&!t.guided).at(-1)?.text;
      const ready=await openLooking(trip.from);
      if(!ready||museumWork.id!==trip.from)return;
      replaceLookingTopic(trip.key,trip.anchor);
      await askMuseum("把这两幅放在一起，再回答我原先的问题："+trip.anchor,{
        purpose:"revisit",guided:true,companion,peerNote:note});
    }));
}
function submitLookingQuestion(){
  let question=el("museum-input").value.trim();
  if(!question||museumLoading)return;
  const fresh=question.match(/^(?:另问一个问题|换个问题|换个话题|新问题)[：:，,。！! ]*(.*)$/);
  if(fresh&&museumSelection.anchor){
    museumSelection.draft="";replaceLookingTopic();question=fresh[1].trim();
    el("museum-input").value=question;museumSelection.draft=question;rememberLooking();
    if(!question){el("museum-input").focus();return;}
  }
  const revisit=museumSelection.anchor&&/回到.{0,6}(原来|原先|最初|最早|开头|刚才的问)|回到原问题/.test(question);
  askMuseum(question,revisit?{purpose:"revisit"}:{});
}
function initLookingDialogue(){
  el("looking-scope").onclick=()=>{museumSelection.companion=null;rememberLooking();renderLooking();el("museum-input").focus();};
  el("looking-new").onclick=()=>{replaceLookingTopic();el("museum-input").focus();};
  el("looking-cancel-mode").onclick=()=>{museumSelection.composeMode=null;rememberLooking();renderLooking();el("museum-input").focus();};
}
