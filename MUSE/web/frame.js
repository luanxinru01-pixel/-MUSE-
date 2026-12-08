"use strict";

const FRAME_STORE = "muse.frame-drafts.1";
const entirePainting = [0, 0, 100, 100];
const edgeNames = ["左边", "上边", "右边", "下边"];
const otherFrameWorks = new Map();
function framingWork(id){return works[id] || otherFrameWorks.get(id);}
let frameWork, frameBox, frameDrafts, secondFrame, frameRequest, frameDrag;
const frameEl = id => document.getElementById(id);

function validFrame(box) {
  return Array.isArray(box) && box.length === 4 &&
    box.every(n => Number.isInteger(n) && n >= 0 && n <= 100) &&
    box[2] - box[0] >= 10 && box[3] - box[1] >= 10;
}
function cropLabel(box) {
  return `从左 ${box[0]}% 到 ${box[2]}%，从上 ${box[1]}% 到 ${box[3]}%`;
}
function drawPrint(canvas, image, box, label) {
  if (!image.complete || !image.naturalWidth) return;
  const [x,y,right,bottom] = box;
  const xs = image.naturalWidth / 100, ys = image.naturalHeight / 100;
  const width = (right-x)*xs, height = (bottom-y)*ys;
  const scale = Math.min(1, 960 / Math.max(width,height));
  canvas.width = Math.max(1, Math.round(width*scale));
  canvas.height = Math.max(1, Math.round(height*scale));
  canvas.getContext("2d").drawImage(image, x*xs, y*ys, width, height, 0, 0, canvas.width, canvas.height);
  canvas.setAttribute("aria-label", label + "。" + cropLabel(box));
}
function saveFrameDraft() {
  frameDrafts.lastWork=frameWork;
  frameDrafts[frameWork] = {crop: [...frameBox], title: frameEl("frame-title").value};
  store(FRAME_STORE, frameDrafts);
}
function dismissFrameReply() {
  frameRequest?.abort(); frameRequest = null; secondFrame = null;
  frameEl("frame-response").hidden = true;
  frameEl("frame-invite").disabled = false;
  frameEl("frame-invite").textContent = "让 MUSE 换个角度";
}
function syncFrame() {
  const [left,top,right,bottom] = frameBox;
  frameEl("frame-outline").style.inset = `${top}% ${100-right}% ${100-bottom}% ${left}%`;
  [...frameEl("frame-sliders").querySelectorAll("input")].forEach((input,i) => {
    input.min = i < 2 ? 0 : frameBox[i-2] + 10;
    input.max = i < 2 ? frameBox[i+2] - 10 : 100;
    input.value = frameBox[i];
    input.nextElementSibling.value = frameBox[i]+"%";
  });
  for (const b of frameEl("frame-presets").children) {
    b.setAttribute("aria-pressed", String(b.dataset.box === frameBox.join(",")));
  }
  const image = frameEl("frame-original-image");
  drawPrint(frameEl("frame-preview"), image, frameBox, "我的取景，"+framingWork(frameWork).title);
}
function applyFrame(box, persist=true) {
  dismissFrameReply();
  frameBox = [...box];
  frameEl("frame-feedback").textContent = "";
  frameEl("frame-open-record").hidden = true;
  syncFrame();
  if (persist) saveFrameDraft();
}
function selectFrameWork(oid, saved) {
  frameDrag = null;
  const work = framingWork(oid);
  const content = catalog.framing[oid] || {question:"换个画框，画里的重点会变吗？",presets:[
    ["中心取景",[20,18,80,82]],["上半幅",[0,0,100,55]],["下半幅",[0,45,100,100]]
  ]};
  if(![...frameEl("frame-work").options].some(o=>o.value===oid))frameEl("frame-work").add(new Option(work.title,oid));
  frameWork = oid;
  const draft = saved || frameDrafts[oid];
  frameEl("frame-work").value = oid;
  frameEl("frame-question").textContent = content.question;
  frameEl("frame-overview").textContent = work.overview;
  frameEl("frame-work-title").textContent = work.title;
  frameEl("frame-credit").textContent = [work.artist, work.date, work.medium].join(" · ");
  frameEl("frame-source").href = work.url;
  frameEl("frame-title").value = typeof draft?.title === "string" ? draft.title : "";
  const image = frameEl("frame-original-image");
  image.alt = work.alt;
  if (image.getAttribute("src") !== work.image) {
    frameEl("frame-preview").getContext("2d").clearRect(0,0,960,960);
    image.src = work.image;
  }
  const presets = [...content.presets, ["整幅原画", entirePainting]];
  frameEl("frame-presets").replaceChildren(...presets.map(([label,box]) => {
    const b = button(label, () => applyFrame(box));
    b.dataset.box = box.join(",");
    return b;
  }));
  applyFrame(validFrame(draft?.crop) ? draft.crop : content.presets[0][1], false);
  saveFrameDraft();
}
function leaveFrame() {
  frameDrag = null; dismissFrameReply();
  frameEl("frame-room").hidden = true;
}
function showFrame(oid=frameWork, saved, focus=true) {
  leaveMuseum();
  active?.abort(); cancelRecording(); stopSpeech(); leaveStudio();
  for (const id of ["guide","studio","record"]) {
    frameEl(id).hidden = true; frameEl("nav-"+id).removeAttribute("aria-current");
  }
  setPageHash("#frame/"+oid);
  frameEl("frame-room").hidden = false;
  frameEl("nav-guide").setAttribute("aria-current","page");
  selectFrameWork(oid || catalog.works[0].id, saved);
  if (focus) { frameEl("frame-question").focus(); window.scrollTo(0,0); }
}
function surfacePoint(event) {
  const rect = frameEl("frame-surface").getBoundingClientRect();
  return [[event.clientX,rect.left,rect.width], [event.clientY,rect.top,rect.height]].map(
    ([point,start,length])=>Math.max(0, Math.min(100, Math.round((point-start)*100/length)))
  );
}
function installFrameDrag() {
  const surface = frameEl("frame-surface");
  surface.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    frameDrag = {start:surfacePoint(event), previous:[...frameBox]};
    surface.setPointerCapture(event.pointerId);
  };
  surface.onpointermove = event => {
    if (!event.isPrimary || !frameDrag) return;
    const [x,y] = surfacePoint(event), [ox,oy] = frameDrag.start;
    const box = [Math.min(ox,x),Math.min(oy,y),Math.max(ox,x),Math.max(oy,y)];
    if (validFrame(box)) applyFrame(box,false);
  };
  surface.onpointerup = event => {
    if (!event.isPrimary || !frameDrag) return;
    frameDrag=null; saveFrameDraft();
  };
  surface.onpointercancel = () => {
    if (frameDrag) applyFrame(frameDrag.previous,false);
    frameDrag=null;
  };
}
async function askForFrame() {
  dismissFrameReply();
  const ctrl = new AbortController(); frameRequest = ctrl;
  const invite = frameEl("frame-invite");
  invite.disabled = true; invite.textContent = "MUSE 正在取景…";
  frameEl("frame-feedback").textContent = "";
  try {
    const result = !catalog.framing[frameWork] ? otherFrameReply() : await jsonRequest("/api/frame", {method:"POST",signal:ctrl.signal,
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({work:frameWork,crop:frameBox,title:frameEl("frame-title").value})});
    if (ctrl !== frameRequest) return;
    secondFrame = result;
    frameEl("frame-response-title").textContent = "MUSE 选了"+result.label;
    frameEl("frame-reading").textContent = result.reading;
    drawPrint(frameEl("frame-alternate"), frameEl("frame-original-image"), result.crop, result.label);
    frameEl("frame-response").hidden = false;
    announce(result.reading);
    if (autoRead && !visit.quiet) say(result.reading);
    frameEl("frame-response").scrollIntoView({block:"nearest"});
  } catch(error) {
    if (!ctrl.signal.aborted) frameEl("frame-feedback").textContent = error.message;
  } finally {
    if (frameRequest===ctrl) { frameRequest=null; invite.disabled=false; invite.textContent="让 MUSE 换个角度"; }
  }
}
function recordFrame() {
  const text = frameEl("frame-title").value.trim() || "无题";
  const frames = visit.frames || [];
  const duplicate = frames.some(f=>f.work===frameWork && f.title===text && f.crop.join()===frameBox.join());
  if (!duplicate && frames.length>=60) { notice("这次参观已收录 60 个取景，可以在记录页导出。");return; }
  if (!duplicate) {
    visit.frames=[...frames,{work:frameWork,title:text,original:framingWork(frameWork).title.slice(0,300),crop:[...frameBox]}];
    store(STORE,visit);
  }
  frameEl("frame-feedback").textContent="《"+text+"》已收入本次观展记录。";
  frameEl("frame-open-record").hidden=false;
}
function frameRecordCard(frame) {
  const w=framingWork(frame.work)||{id:frame.work,title:frame.original||frame.work,image:"/api/museum/image?id="+frame.work}, card=node("article",undefined,"record-card frame-record");
  const image=new Image(), canvas=node("canvas");
  canvas.setAttribute("role","img");
  image.onload=()=>drawPrint(canvas,image,frame.crop,frame.title+"，原作《"+w.title+"》");
  image.src=w.image;
  const copy=node("div");
  copy.append(node("h2",frame.title), node("p","取自《"+w.title+"》"), button("重看这个取景",()=>catalog.framing[w.id]?showFrame(w.id,frame):openMuseumFrame(w.id,frame)));
  card.append(canvas,copy);
  return card;
}
function initFrame() {
  frameDrafts = readStorage(FRAME_STORE) || {};
  frameWork = Object.hasOwn(catalog.framing,frameDrafts.lastWork) ? frameDrafts.lastWork : catalog.works[0].id;
  frameEl("frame-work").replaceChildren(...catalog.works.map(w=>new Option(w.title,w.id)));
  frameEl("frame-work").onchange = event => showFrame(event.target.value,undefined,false);
  frameEl("frame-original-image").onload = event => {
    const image=event.target;
    frameEl("frame-surface").style.setProperty("--art-ratio",image.naturalWidth/image.naturalHeight);
    if(frameBox)syncFrame();
  };
  edgeNames.forEach((name,i)=>{
    const label=node("label",name), input=node("input"), output=node("output");
    input.type="range"; input.setAttribute("aria-label",name);
    input.oninput=()=>{const next=[...frameBox]; next[i]=Number(input.value); applyFrame(next);};
    label.append(input,output);frameEl("frame-sliders").append(label);
  });
  frameEl("frame-title").oninput=()=>{
    dismissFrameReply();saveFrameDraft();
    frameEl("frame-feedback").textContent="";frameEl("frame-open-record").hidden=true;
  };
  frameEl("frame-invite").onclick=askForFrame;
  frameEl("frame-adopt").onclick=()=>{
    if(secondFrame){applyFrame(secondFrame.crop);frameEl("frame-invite").focus({preventScroll:true});announce("已采用 MUSE 的取景。");}
  };
  frameEl("frame-stay").onclick=()=>{
    dismissFrameReply();frameEl("frame-invite").focus({preventScroll:true});announce("保留了你的取景。");
  };
  frameEl("frame-save").onclick=recordFrame;
  frameEl("frame-open-record").onclick=()=>switchPage(true);
  installFrameDrag();
}
