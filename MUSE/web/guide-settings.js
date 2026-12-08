"use strict";
// “模型与资料 → 看画对话”在这里组装设置。作品页和展厅都调用 guideConfig，密码栏里输入的密钥仅留在当前页面内存。
const GUIDE_PREF="muse.dialogue.model.v1";
const GUIDE_NAMES={default:"MUSE 内置导览",local:"本地模型",openai:"OpenAI",deepseek:"DeepSeek",ollama:"Ollama",legacy:"馆藏 OpenAI 读图"};
const GUIDE_DEFAULT_MODELS={local:"",openai:"gpt-4o-mini",deepseek:"deepseek-flash",ollama:""};
const guideKeys={openai:"",deepseek:""};
let guidePrefs, guideDraft, guideFiles=[], guideLibraryBusy=false, guideRefresh=0,guideLists=0;

function guideConfig(forceLocal=false){
  const choice=forceLocal?"default":guidePrefs.provider;
  const external=["openai","deepseek","ollama","local"].includes(choice);
  return {provider:choice==="legacy"?"default":choice,model:external?guidePrefs.models[choice]:"",
    api_key:external?(guideKeys[choice]||""):"",use_library:guidePrefs.useLibrary};
}
function guideLegacyVision(forceLocal=false){return !forceLocal&&guidePrefs.provider==="legacy";}
function guideTurnInfo(data){
  return {provider:data.provider,model:data.model,libraryStatus:data.library_status,ragSources:data.rag_sources||[]};
}
function appendGuideTurnInfo(line,turn){  // 点击“查看引用的资料”时，逐条显示后端返回的原文件名、页码或段号、原文。
  const refs=Array.isArray(turn.ragSources)?turn.ragSources:[];
  const statuses={off:"资料库检索已关闭",no_match:"我的资料里没有找到相关段落",not_used:"本次回答未使用我的资料",used:"已参考我的资料",unavailable_in_vision:"馆藏读图模式未检索资料库。可切到文字模型使用资料。"};
  const source=turn.provider?(GUIDE_NAMES[turn.provider]||turn.provider):"";
  const model=turn.model&&turn.model!==source?turn.model:"";
  const text=[[source,model].filter(Boolean).join(" · "),statuses[turn.libraryStatus]].filter(Boolean).join("　·　");
  if(text)line.append(node("small",text,"guide-turn-meta"));
  if(!refs.length)return;
  const detail=node("details",undefined,"guide-excerpts");detail.append(node("summary","查看引用的资料（"+refs.length+" 段）"));
  for(const ref of refs){
    const group=node("div");
    group.append(node("strong",[ref.filename,ref.locator].filter(Boolean).join(" · ")),node("blockquote",ref.text));
    detail.append(group);
  }
  line.append(detail);
}
function readGuidePrefs(){
  const prefs=readStorage(GUIDE_PREF)||{},models={...GUIDE_DEFAULT_MODELS};
  for(const name of Object.keys(models)){
    if(typeof prefs.models?.[name]==="string")models[name]=prefs.models[name].slice(0,100);
  }
  const provider=["default","local","openai","deepseek","ollama","legacy"].includes(prefs.provider)?prefs.provider:"default";
  return {provider,models,useLibrary:prefs.useLibrary!==false};
}
function guideSettingsError(text,field){
  el("guide-settings-error").textContent=text;
  if(field){field.focus();field.setAttribute("aria-invalid","true");}
}
function captureGuideDraft(){
  const choice=guideDraft.provider;
  if(choice==="local"){if(el("guide-local-model").value)guideDraft.models.local=el("guide-local-model").value;}
  else if(choice in GUIDE_DEFAULT_MODELS)guideDraft.models[choice]=el("guide-model-id").value.trim();
  if(choice in guideKeys)guideDraft.keys[choice]=el("guide-api-key").value.trim();
}
function renderProvider(){
  const choice=guideDraft.provider,external=choice in GUIDE_DEFAULT_MODELS,cloud=choice in guideKeys;
  const library=el("guide-use-library").checked;
  const texts={
    default:"使用已安装的本机导览，无需密钥。",
    local:"直接使用这台电脑已安装的模型回答，自由切换模型无需密钥。",
    ollama:"通过本机 Ollama 服务进行文字问答。可读取已安装的模型，也可手动输入标签。",
    legacy:"单幅看画提问时，馆藏服务会将原画、选中的局部、问题及最近对话发送至已配置的 OpenAI，并可能产生 API 费用。"
  };
  if(cloud)texts[choice]="此模式仅发送文字。提问时，"+GUIDE_NAMES[choice]+" 会收到本轮问题、相关馆藏文字和近期对话"+(library?"，以及从资料库检索到的相关摘录":"")+"。按该服务的 API 用量计费。";
  if(choice==="legacy")texts.legacy+=" 此读图服务不检索资料库。使用资料时请选择文字问答模型。";
  el("guide-sharing").textContent=texts[choice];
  el("guide-model-fields").hidden=!external;el("guide-key-fields").hidden=!cloud;
  el("guide-local-model").hidden=choice!=="local";el("guide-model-id").hidden=choice==="local";
  el("guide-model-label").htmlFor=choice==="local"?"guide-local-model":"guide-model-id";
  el("guide-model-list").hidden=!(choice==="local"||choice==="ollama");
  el("guide-model-list").textContent=choice==="local"?"刷新列表":"读取本机模型";el("guide-model-list").disabled=false;
  el("guide-model-label").textContent=choice==="ollama"?"本机模型标签":"模型 ID";
  el("guide-model-id").value=external?guideDraft.models[choice]:"";
  el("guide-model-id").placeholder=choice==="ollama"?"输入 ollama list 中的模型名":"输入服务商提供的模型 ID";
  el("guide-key-label").textContent=GUIDE_NAMES[choice]+" API 密钥";el("guide-api-key").value=cloud?guideDraft.keys[choice]:"";
  el("guide-model-status").textContent="";el("guide-model-suggestions").replaceChildren();el("guide-local-model").replaceChildren();
  for(const id of ["guide-model-id","guide-local-model","guide-api-key"])el(id).removeAttribute("aria-invalid");
  el("guide-settings-error").textContent="";guideLists++;if(choice==="local")listGuideModels();
}
async function listGuideModels(){
  const provider=guideDraft.provider,request=++guideLists,status=el("guide-model-status"),b=el("guide-model-list");b.disabled=true;status.textContent="正在读取本机模型…";
  try{
    const result=await jsonRequest("/api/guide/models?provider="+encodeURIComponent(provider),{signal:AbortSignal.timeout(8000)});
    if(request!==guideLists)return;
    const names=(result.models||[]).filter(x=>typeof x==="string");
    if(provider==="local"){
      const select=el("guide-local-model");
      select.replaceChildren(...names.map(name=>{
        const pretty={"qwen2.5-3b-instruct-q4_k_m.gguf":"Qwen 2.5 · 3B","qwen2.5-0.5b-instruct-q4_k_m.gguf":"Qwen 2.5 · 0.5B"};
        const option=node("option",pretty[name.toLowerCase()]||name);option.value=name;return option;
      }));
      const chosen=guideDraft.models.local||names.find(n=>n.includes("-3b-"));if(names.includes(chosen))select.value=chosen;
      status.textContent=names.length?"":"没有找到已安装的本机模型。";return;
    }
    el("guide-model-suggestions").replaceChildren(...names.map(name=>{const o=node("option");o.value=name;return o;}));
    if(names.length&&!el("guide-model-id").value)el("guide-model-id").value=names[0];
    status.textContent=names.length?"已找到 "+names.length+" 个模型，可点输入框选择。":"本机 Ollama 暂无已安装模型。";
    el("guide-model-id").focus();
  }catch(e){if(request===guideLists)status.textContent="读取失败："+e.message+(provider==="ollama"?"。也可以直接填写已安装的模型标签。":"");}
  finally{if(request===guideLists)b.disabled=false;}
}
function documentChunkCount(d){return Number.isInteger(d.chunks)?d.chunks:d.chunk_count;}
function paintGuideDocuments(){
  const list=el("guide-documents");list.replaceChildren();
  if(!guideFiles.length){list.append(node("li","资料库还是空的。","guide-empty"));return;}
  for(const doc of guideFiles){
    const row=node("li"),label=node("span");
    label.append(node("strong",doc.filename),node("small",documentChunkCount(doc)+" 个索引段落"));row.append(label);
    const remove=button("移除",()=>{
      const prompt=node("span",undefined,"guide-remove-confirm");
      prompt.append(node("span","从资料库移除？"),button("确认",()=>deleteGuideDocument(doc)),button("取消",()=>paintGuideDocuments()));remove.replaceWith(prompt);
    });
    remove.setAttribute("aria-label","移除 "+doc.filename);row.append(remove);list.append(row);
  }
  if(guideLibraryBusy)for(const b of list.querySelectorAll("button"))b.disabled=true;
}
function guideBusy(busy){
  guideLibraryBusy=busy;el("guide-import").disabled=busy||!el("guide-file").files.length;el("guide-file").disabled=busy;
  for(const b of el("guide-documents").querySelectorAll("button"))b.disabled=busy;
}
async function loadGuideDocuments(message=""){
  const seq=++guideRefresh;
  try{
    const data=await jsonRequest("/api/library/documents");if(seq!==guideRefresh)return;
    guideFiles=data.documents||[];paintGuideDocuments();el("guide-library-status").textContent=message;
  }catch(e){
    if(seq!==guideRefresh)return;
    el("guide-documents").replaceChildren();el("guide-library-status").replaceChildren(document.createTextNode(e.message+" "),button("重新读取资料库",()=>loadGuideDocuments()));
  }
}
async function importGuideDocument(){
  const file=el("guide-file").files[0];if(!file||guideLibraryBusy)return;
  if(!/\.(txt|md|pdf|docx)$/i.test(file.name)||file.size>8*1024*1024||!file.size){
    el("guide-library-status").textContent="请选择非空的 TXT、MD、DOCX 或文字 PDF，文件大小须在 8 MiB 以内。";return;
  }
  guideBusy(true);el("guide-library-status").textContent="正在为 "+file.name+" 建立本机索引…";
  try{
    const form=new FormData();form.append("file",file);
    const result=await jsonRequest("/api/library/documents",{method:"POST",body:form});el("guide-file").value="";
    await loadGuideDocuments(result.duplicate?"资料库内已有这份文件。":"已加入 "+file.name+"。");
  }catch(e){el("guide-library-status").textContent=e.message;}
  finally{guideBusy(false);}
}
async function deleteGuideDocument(doc){
  if(guideLibraryBusy)return;guideBusy(true);el("guide-library-status").textContent="正在移除 "+doc.filename+"…";
  try{await jsonRequest("/api/library/documents/"+encodeURIComponent(doc.id),{method:"DELETE"});await loadGuideDocuments("已移除 "+doc.filename+"。");}
  catch(e){paintGuideDocuments();el("guide-library-status").textContent=e.message;}
  finally{guideBusy(false);}
}
function openGuideSettings(){
  const classic=!el("guide").hidden;
  guideDraft={provider:guidePrefs.provider,models:{...guidePrefs.models},keys:{...guideKeys}};
  el("classic-settings").hidden=!classic;el("guide-more-settings").open=false;
  el("mode").value=mode;el("model").value=model;el("api-key").value=key;el("speak-auto").checked=autoRead;
  el("cloud-options").hidden=mode!=="cloud";
  el("guide-provider").value=guideDraft.provider;el("guide-use-library").checked=guidePrefs.useLibrary;renderProvider();
  el("settings").showModal();if(!guideLibraryBusy){el("guide-library-status").textContent="正在读取本机资料库…";loadGuideDocuments();}
}
function saveGuideSettings(){
  captureGuideDraft();
  const {provider,models,keys}=guideDraft;
  if(provider==="local"&&!el("guide-local-model").value){guideSettingsError("请先选择一个已安装的本机模型。",el("guide-local-model"));return;}
  if(provider in GUIDE_DEFAULT_MODELS&&(!models[provider]||/\s/.test(models[provider]))){guideSettingsError("请输入完整的模型名称。",el("guide-model-id"));return;}
  if(provider in guideKeys&&keys[provider]&&!/^[!-~]+$/.test(keys[provider])){guideSettingsError("请重新粘贴密钥，去掉空格或非英文字符。",el("guide-api-key"));return;}
  if(!el("classic-settings").hidden){
    const next=el("mode").value,k=el("api-key").value.trim(),m=el("model").value.trim();
    if(next==="cloud"&&((!k&&!catalog.env_key)||(k&&!/^[!-~]+$/.test(k))||!m)){el("guide-more-settings").open=true;guideSettingsError("请填写专题讲解使用的 OpenAI 密钥和模型。",el("api-key"));return;}
    if(active)active.abort();mode=next;key=mode==="cloud"?k:"";model=m;
  }
  autoRead=el("speak-auto").checked;if(!autoRead)stopSpeech();
  store(PREF,{...readStorage(PREF),mode:mode==="cloud"?(catalog.local?"local":"cards"):mode,autoRead});
  guidePrefs={provider,models:{...models},useLibrary:el("guide-use-library").checked};
  for(const name of Object.keys(guideKeys))guideKeys[name]=keys[name];
  store(GUIDE_PREF,guidePrefs);el("settings").close();paint();announce("设置已保存。");
}
function initGuideSettings(){
  guidePrefs=readGuidePrefs();
  el("settings-open").onclick=el("room-settings-open").onclick=openGuideSettings;
  el("mode").onchange=()=>el("cloud-options").hidden=el("mode").value!=="cloud";
  el("guide-provider").onchange=()=>{captureGuideDraft();guideDraft.provider=el("guide-provider").value;renderProvider();};
  el("guide-use-library").onchange=()=>{captureGuideDraft();renderProvider();};
  el("guide-model-list").onclick=listGuideModels;
  el("guide-file").onchange=()=>guideBusy(guideLibraryBusy);
  el("guide-import").onclick=importGuideDocument;guideBusy(false);
  el("settings-save").onclick=saveGuideSettings;
  const url=new URL(location.href);
  if(url.searchParams.get("settings")==="guide"){
    url.searchParams.delete("settings");history.replaceState(history.state,"",url);
    requestAnimationFrame(openGuideSettings);
  }
  el("settings").addEventListener("close",()=>{guideLists++;guideDraft=null;el("guide-api-key").value="";el("api-key").value="";});
}
