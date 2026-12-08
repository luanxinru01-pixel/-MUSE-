from __future__ import annotations

import base64
import json
import re
from contextvars import ContextVar
from copy import deepcopy
from pathlib import Path
from threading import Lock
from typing import TypedDict
# 专题导览使用 LangGraph 编排一次对话。看画动作由本文件定义。框架源码 https://github.com/langchain-ai/langgraph
from langgraph.graph import END, START, StateGraph

from catalog import COMPARISONS, WORKS
from collection_search import SEARCHES, companion
# 本机推理优先读取 3B 权重。下载时在 https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF 选下方同名文件。
ROOT = Path(__file__).resolve().parent
FIRST = next(iter(WORKS))
LOCAL_MODEL = ROOT / "models" / "qwen2.5-3b-instruct-q4_k_m.gguf"  # 演示优先用 3B。问讲义未写的修复费时，它在课堂对照中回答“未提及”。
if not LOCAL_MODEL.is_file():
    LOCAL_MODEL = ROOT / "models" / "qwen2.5-0.5b-instruct-q4_k_m.gguf"
cloud = ContextVar("cloud_client", default=None)
local_lock = Lock()
local_model = None
loaded_local_path = None

def local_models():
    names=("qwen2.5-3b-instruct-q4_k_m.gguf","qwen2.5-0.5b-instruct-q4_k_m.gguf")
    return [n for n in names if (ROOT/"models"/n).is_file()]


def blank_work():
    return {"started": False, "seen": [], "focus": "", "offer": "", "interests": []}


def new_visit():
    return {"current": FIRST, "works": {k: blank_work() for k in WORKS}, "back": [],
            "notes": [], "questions": [], "messages": [], "quiet": False, "finished": False}


def region(work, key):
    return next((r for r in work["regions"] if r["id"] == key), None)


def next_region(work, progress):
    remaining = [r for r in work["regions"] if r["id"] not in progress["seen"]]
    # When the visitor hands back the lead, connect their latest interest to a visible detail.
    related = {
        "436896": {"identity":"shield", "medium":"sleeve", "shield":"sleeve"},
        "437073": {"identity":"apple", "background":"arch", "arch":"book"},
        "436839": {"identity":"skull", "background":"shadow", "medium":"shadow", "shadow":"mirror"},
    }
    last = next(reversed(progress.get("interests", [])), "")
    preferred = related[work["id"]].get(last)
    return next((r for r in remaining if r["id"] == preferred), next(iter(remaining), None))


def bookmark(visit):
    oid = visit["current"]
    p = visit["works"][oid]
    key = p["offer"] or p["focus"] or "overview"
    mark = [oid, key]
    if not visit["back"] or visit["back"][-1] != mark:
        visit["back"].append(mark)
        visit["back"] = visit["back"][-30:]


def add_seen(p, key):
    if key not in p["seen"]:
        p["seen"].append(key)
    p["focus"], p["offer"] = key, ""


def suggestion(w, p):
    r = next_region(w, p)
    p["offer"] = r["id"] if r else ""
    return f"下一条线索：{r['label']}。" if r else ""


class Turn(TypedDict, total=False):
    visit: dict
    action: str
    value: str
    text: str
    mode: str
    model: str
    tool: str
    target: str
    reply: str
    clue: str
    sources: list
    calls: list
    trace: list
    requested: bool
    reason: str
    museum_id: str


TOOLS = {"overview":"整体介绍", "region":"探索局部", "evidence":"查阅馆藏资料",
         "compare":"比较两件作品", "next":"选择下一条线索", "back":"返回先前线索",
         "open":"切换作品", "pause":"暂停带看", "note":"保存我的发现", "finish":"完成探索",
         "clarify":"澄清问题", "collection":"按当前线索从本机馆藏找一件对照作品", "reading":"解释当前局部支持哪些读法",
         "reconsider":"观众质疑刚才的解读，回到原画再看"}


def choices(visit):
    w = WORKS[visit["current"]]
    return {
        **({"collection": list(SEARCHES), "reading": list(SEARCHES), "reconsider": list(SEARCHES)} if w["id"] == FIRST else {}),
        "overview":[""], "region":[r["id"] for r in w["regions"]],
        "evidence":["identity","background","artist","medium"],
        "compare":[k for k in WORKS if k != w["id"]], "next":[""], "back":[""],
        "open":list(WORKS), "pause":[""], "note":[""], "finish":[""], "clarify":[""],
    }


def shortcuts(text):
    q = re.sub(r"[\s，。！？,.!?]+", "", text).lower()
    if re.search("不知道(该|要)?(怎么问|问什么)|带我看一处|先看哪里",q):
        return "next",""
    if q in ("暂停","停止","安静","先不要说话","先别说了","别说了","停","pause","stop"):
        return "pause", ""
    if q in ("继续","下一步","继续带我看","继续带看","继续带我探索","继续讲","下一个","我不知道问什么","带我看","带我看下去","带我探索这幅画","带我探索"):
        return "next", ""
    if q in ("回到刚才的话题","返回","回到上一个话题","回到刚才","上一条","回去","back"):
        return "back", ""
    if q in ("结束","结束导览","结束参观","完成参观","生成观展记录"):
        return "finish", ""
    if q.startswith(("记下","帮我记下","请帮我记下","记录我的发现","我的发现是")):
        return "note", ""
    return None


def basic_route(v, text):
    w = WORKS[v["current"]]
    other = next((k for k, a in WORKS.items() if k != w["id"] and a["title"] in text), "")
    if any(k in text for k in ("比较","对比","相似","类似","另一幅")):
        return "compare", other or next(iter(choices(v)["compare"]))
    if other:
        return "open", other
    if re.search("谁画|谁创作|哪位画家|哪位艺术家|出自谁|谁的作品|作者|画家是",text):
        return "evidence","artist"
    if re.search("是谁|是什么人|身份|关系|结婚|夫妇|夫妻|认识吗|什么来头|(?:人|男子|女子|一位).{0,10}来历",text):
        return "evidence","identity"
    if re.search("年代|时代|背景|历史|什么时候|哪年|哪个世纪|当时|那时候",text):
        return "evidence","background"
    if re.search("材质|颜料|材料|技法",text):
        return "evidence","medium"
    scores = [(sum(len(k) for k in r["words"] if k in text),r["id"]) for r in w["regions"]]
    if max(scores)[0]:
        return "region",max(scores)[1]
    if re.search("整幅|意思|整体|概览|讲讲这幅|什么意思",text):
        return "overview",""
    return "clarify",""


def portrait_gesture(v, text):
    """Resolve explicit viewing gestures before general tool selection."""
    if v["current"] != FIRST:
        return None
    p = v["works"][FIRST]
    focus = p["focus"]
    last_detail = next((m["target"] for m in reversed(v["messages"]) if m["work"] == FIRST
                        and m.get("tool") in ("region","reading","reconsider") and m.get("target") in SEARCHES), "")
    if not last_detail:
        last_detail = next((k for k in reversed(p["seen"]) if k in SEARCHES), "")
    if re.search("回到全图|回到整幅|看全图|看整幅|拉远|缩回", text):
        return "overview", ""
    if re.search("再看一眼|再看一次|再给我看|刚才那个地方|刚才那一处", text):
        named = basic_route(v, text)
        if named[0] == "region":
            return named
        if focus in SEARCHES or last_detail:
            return "region", focus if focus in SEARCHES else last_detail
    related = re.search("找.{0,6}(另一|一幅|一张|相似|类似)|有没有.{0,5}(类似|别的|别幅)|别的.{0,12}(画像|肖像|也)|馆藏.{0,6}(对照|比较)", text)
    if related and not any(w["title"] in text for w in WORKS.values()):
        if re.search("订婚|婚约|结婚|家族", text):
            return "collection", "shield"
        named = basic_route(v, text.replace("相似", "").replace("类似", "").replace("另一幅", ""))
        return "collection", named[1] if named[0] == "region" else focus if focus in SEARCHES else "window"
    if focus in SEARCHES and re.fullmatch(r"(然后呢|怎么说|为什么这么说|这说明什么|为什么|有什么依据)[呢吗啊？?。！!]*", text):
        return "reading", focus
    known = basic_route(v, text)
    if (focus in SEARCHES and re.search("不同意|不这么觉得|不认同|我还是觉得|我倒觉得|我反而觉得",text)
            and (known[0] == "clarify" or known == ("region",focus))):
        return "reconsider", focus
    if known[0] not in ("clarify", "region"):
        return None
    for pattern, target in (
        ("局外|旁观|路过|过客|来客|串门|显得多余|被挤|格格不入|偷看|不属于|边缘人|凑热闹", "shield"),
        ("穿戴|穿着|穿的|穿得|盛装|服装|着装|打扮|华服|穿搭|礼服", "sleeve"),
        ("疏远|亲密|疏离|隔着|不熟|生分|亲近|尴尬|很近|看着对方", "window"),
    ):
        if re.search(pattern, text):
            return "region", target
    return None


def local_pick(v, text):
    w = WORKS[v["current"]]
    # A constrained tool vocabulary prevents invented artwork IDs or API calls.
    table = {"整体含义":("overview",""), "作者":("evidence","artist"), "身份与关系":("evidence","identity"),
             "时代背景":("evidence","background"), "绘画材料":("evidence","medium"),
             "继续带看":("next",""), "回到刚才":("back",""), "需要澄清":("clarify","")}
    for r in w["regions"]:
        label = r["label"] + ("（例如“" + r["prompt"] + "”）" if "prompt" in r else "")
        table[label] = ("region",r["id"])
    for oid in choices(v)["compare"]:
        table["比较"+WORKS[oid]["title"]] = ("compare",oid)
        table["切换到"+WORKS[oid]["title"]] = ("open",oid)
    if w["id"] == FIRST and is_impression(text):
        table = {label: action for label,action in table.items() if action[0] in ("region","clarify")}
    focus = v["works"][w["id"]]["focus"]
    context = (region(w,focus) or {}).get("label",focus)
    history = " / ".join(m["text"][:100] for m in v["messages"][-3:])
    prompt = ("你是中文美术馆工具调度员。从候选工具中选择最贴近用户请求的一项。"
              "对未知信息选需要澄清。说“这个”可指刚聊的线索。\n"
              f"当前作品：{w['title']}。当前线索：{context}。近期对话：{history}。\n"
              f"候选工具：{'，'.join(table)}。\n观众说：{text}\n选择一个工具：")
    return table[select_local_label(prompt,list(table))]


def is_impression(text):
    return bool(re.search("像是|好像|似乎|仿佛|我觉得|我感觉|我喜欢|让我想起|看起来|给我的感觉", text))

# llama-cpp-python 在这台电脑上加载 GGUF 权重。Python 接口来自 https://github.com/abetlen/llama-cpp-python
def local_completion(instruction, prompt, max_tokens=160, labels=None, schema=None, history=(), model_name=None):
    from llama_cpp import Llama, LlamaGrammar
    global local_model,loaded_local_path
    path=LOCAL_MODEL
    if model_name is not None:
        if model_name not in local_models():
            raise ValueError("所选本地模型未安装。")
        path=ROOT/"models"/model_name
    with local_lock:
        if local_model is not None and loaded_local_path!=path:
            local_model.close()
            local_model=None
            loaded_local_path=None
        if local_model is None:
            local_model = Llama(model_path=str(path), n_ctx=3072, n_batch=96, n_threads=4, n_gpu_layers=0, verbose=False)
            loaded_local_path=path
        options = {}
        if labels:
            options["grammar"] = LlamaGrammar.from_string("root ::= " + " | ".join(json.dumps(k,ensure_ascii=False) for k in labels), verbose=False)
        elif schema:
            options["grammar"] = LlamaGrammar.from_json_schema(json.dumps(schema), verbose=False)
        def chat_turn(role, content):
            content=content.replace("<|im_start|>", "").replace("<|im_end|>", "")
            return "<|im_start|>"+role+"\n"+content+"<|im_end|>\n"
        turns=[chat_turn(t.role,t.text[:280]) for t in history]
        head=chat_turn("system",instruction)
        tail=chat_turn("user",prompt)+"<|im_start|>assistant\n"
        available=local_model.n_ctx()-max_tokens-8
        # Preserve both the source header and the actual question on an
        # unusually long request, reserving room for its answer.
        if len(local_model.tokenize((head+tail).encode()))>available:
            tokens=local_model.tokenize(prompt.encode(),add_bos=False)
            budget=available-len(local_model.tokenize((head+chat_turn("user","")+"<|im_start|>assistant\n").encode()))-18
            first=budget//2
            prompt=local_model.detokenize(tokens[:first]).decode(errors="ignore")+"\n…\n"+local_model.detokenize(tokens[-(budget-first):]).decode(errors="ignore")
            tail=chat_turn("user",prompt)+"<|im_start|>assistant\n"
        while turns and len(local_model.tokenize((head+"".join(turns)+tail).encode()))>available:
            turns.pop(0)
            if turns and not turns[0].startswith("<|im_start|>user\n"): turns.pop(0)
        result = local_model.create_completion(
            prompt=head+"".join(turns)+tail,
            temperature=0, max_tokens=max_tokens, stop=["<|im_end|>", "<|im_start|>"], **options)
    return result["choices"][0]["text"].strip()


def select_local_label(prompt, labels):
    selected = local_completion("从候选项中选择一项，只输出该项名称。", prompt, 36, labels)
    if selected not in labels:
        raise ValueError("本地模型未选出可用线索，请再试一次。")
    return selected


# 专题讲解选 OpenAI 时，Responses API 接收原画和本轮可用工具。返回的动作与作品编号会在执行前核对。
def openai_pick(t):
    v = t["visit"]
    w = WORKS[v["current"]]
    spec = choices(v)
    defs = []
    for name, targets in spec.items():
        args = {} if targets == [""] else {"target":{"type":"string","enum":targets}}
        defs.append({"type":"function","name":name,"description":TOOLS[name],
                     "parameters":{"type":"object","properties":args,"required":list(args),"additionalProperties":False},
                     "strict":True})
    image = base64.b64encode((ROOT/"web"/w["image"].lstrip("/")).read_bytes()).decode()
    context = {"当前作品":w["title"],"局部":{r["id"]:r["label"] for r in w["regions"]},
               "展览":{k:a["title"] for k,a in WORKS.items()},"进度":v["works"][w["id"]],
               "最近对话":[m["text"][:220] for m in v["messages"][-5:]], "用户输入":t["text"]}
    inputs = [{"role":"user","content":[{"type":"input_text","text":json.dumps(context,ensure_ascii=False)},
                                       {"type":"input_image","image_url":"data:image/jpeg;base64,"+image}]}]
    response = cloud.get().responses.create(model=t["model"],store=False,tools=defs,tool_choice="required",
        parallel_tool_calls=False,instructions="为中文美术馆观众选择一个工具。追问优先，只有明确要求才记笔记、切换作品或结束。对当前细节的追问选择 region。",input=inputs)
    call = next((item for item in response.output if item.type=="function_call"),None)
    if call is None:
        raise ValueError("模型没有返回工具调用。")
    target = json.loads(call.arguments or "{}").get("target","")
    if target not in spec.get(call.name,[]):
        raise ValueError("模型选出的作品或工具不在本展览内。")
    # Keep only this turn's minimal tool exchange for the grounded answer.
    return call.name,target,[call.model_dump(exclude_none=True)]

# “带我看袖口”先匹配当前作品的标记。明确的指令由规则处理，自由表达可交给所选模型判断。
def route(t: Turn):
    v = t["visit"]
    name, target = t["action"], t["value"]
    mode, calls, reason = t["mode"], [], ""
    if name == "ask":
        query = t["text"].translate(str.maketrans("暫繼續剛才帶這個畫麼誰體關係時說話問記錄較點", "暂继续刚才带这个画么谁体关系时说话问记录较点"))
        if re.search("我想知道|我更想|我想问|我想看",query):
            query=re.split("我想知道|我更想|我想问|我想看",query)[-1] or query
        shortcut = shortcuts(query)
        gesture = portrait_gesture(v,query)
        if shortcut:
            name,target = shortcut
            if (name == "next" and v["current"] == FIRST and not v["works"][FIRST]["started"]
                    and re.search("不知道|看一处|先看哪里",query)):
                name,target="region","window"
        elif gesture:
            name,target = gesture
        elif re.fullmatch(r"(我想)?(了解|听听|听|探索|看看)?(刚才说的|这个|那个)(细节|线索)[。？?！!]*",query):
            p=v["works"][v["current"]]
            key=p["offer"] or p["focus"]
            name,target=("region",key) if region(WORKS[v["current"]],key) else ("next","")
        elif re.search("拍卖|价格|多少钱|天气|食谱|股价|门票",query):
            name,target="clarify",""
        elif mode == "cloud":
            name,target,calls = openai_pick(t)
        elif mode == "local":
            name,target = basic_route(v,query)
            if name == "clarify":
                name,target = local_pick(v,query)
                reason="本地 Qwen 选择工具"
        else:
            name,target = basic_route(v,query)
    if name=="compare" and not target:
        target=next(iter(choices(v)["compare"]))
    if name not in TOOLS or target not in choices(v).get(name,[]):
        raise ValueError("所选操作或作品已失效，请重新选择。")
    return {"tool":name,"target":target,"calls":calls,"reason":reason,"trace":[TOOLS[name]]}

# 真正改变参观状态的地方。例如 region 记录当前局部，back 恢复先前的线索，网页据此更新画面。
def execute(t: Turn):
    v=deepcopy(t["visit"])
    name,target=t["tool"],t["target"]
    oid=v["current"]
    w,p=WORKS[oid],v["works"][oid]
    clue,sources="",[oid]
    museum_id=""
    if name in ("overview","next","open"):
        v["quiet"]=False
    if name not in ("finish","pause","note"):
        v["finished"]=False
    if name=="open":
        if target!=oid:
            bookmark(v)
        v["current"]=target
        oid=target
        w,p=WORKS[oid],v["works"][oid]
        sources=[oid]
        if p["started"]:
            last=region(w,p["focus"])
            answer="回到《"+w["title"]+"》。"+("上次探索了"+last["label"]+"。" if last else w["overview"])
        else:
            answer=w["overview"]
        p["started"]=True
        clue=suggestion(w,p)
    elif name=="overview" or (name=="next" and not p["started"]):
        answer=w["overview"]
        p["started"]=True
        if name=="overview" and region(w,p["focus"]):
            bookmark(v)
        p["focus"]="overview"
        clue=suggestion(w,p)
    elif name=="next":
        r=region(w,p["offer"]) or next_region(w,p)
        if r:
            add_seen(p,r["id"]); answer=r.get("observation") or r["position"]+"。"+r["text"]
            clue=suggestion(w,p)
        else:
            answer="这件作品的三个局部都探索过了。你可以听时代背景、和另一件作品比较，或把自己的发现记下来。"
    elif name in ("region","evidence"):
        if target not in (p["focus"],p["offer"]):
            bookmark(v)
        p["started"]=True
        if name=="region":
            r=region(w,target)
            answer=r.get("observation") or r["position"]+"。"+r["text"]
        else:
            answer={"artist":f"作者是{w['artist']}（{w['artist_en']}），创作年代为{w['date']}。",
                    "background":w["background"],"identity":w["identity"],
                    "medium":f"《{w['title']}》的媒材是{w['medium']}，创作于{w['date']}。"}[target]
        add_seen(p,target)
        interests=p.setdefault("interests",[])
        if target in interests:
            interests.remove(target)
        interests.append(target)
    elif name=="reconsider":
        other,answer=region(w,target)["alternative"]
        bookmark(v)
        add_seen(p,other)
        target=other
        p["started"]=True
    elif name=="reading":
        add_seen(p,target)
        p["started"]=True
        answer=region(w,target)["followup"]
    elif name=="collection":
        answer, museum_id = companion(target)
        sources=[]
    elif name=="compare":
        bookmark(v)
        p["started"]=True
        sources=[oid,target]
        answer=f"《{w['title']}》和《{WORKS[target]['title']}》。"+COMPARISONS[frozenset(sources)]
        add_seen(p,"compare:"+target)
    elif name=="back":
        if not v["back"]:
            answer="已经在最初的探索位置了。"+w["overview"]
        else:
            oid,topic=v["back"].pop()
            v["current"]=oid; w,p=WORKS[oid],v["works"][oid]; sources=[oid]
            r=region(w,topic)
            if r:
                answer=f"回到《{w['title']}》的“{r['label']}”。"+r["text"]
            elif topic.startswith("compare:") and topic[8:] in WORKS:
                other=topic[8:]; sources.append(other); answer=COMPARISONS[frozenset(sources)]
            else:
                answer=f"回到《{w['title']}》。"+{"identity":w["identity"],"background":w["background"],
                      "artist":w["artist"],"medium":w["medium"]}.get(topic,w["overview"])
            add_seen(p,topic); p["started"]=True
    elif name=="pause":
        v["quiet"]=True
        answer="已暂停。你可以安静探索，想继续时再点“继续带看”。"; sources=[]
    elif name=="note":
        note=re.sub(r"^(请帮我记下|帮我记下|记下|记录我的发现|我的发现是)[：:，,\s]*","",t["text"]).strip()
        if note:
            saved={"work":oid,"text":note[:700]}
            if oid == FIRST and p["focus"] in SEARCHES:
                saved["detail"]=p["focus"]
                for i in range(len(v["messages"])-1, 0, -1):
                    reply, prior = v["messages"][i], v["messages"][i-1]
                    if reply["work"] != oid or reply.get("tool") not in ("region","reconsider") or reply.get("target") != p["focus"]:
                        continue
                    if prior["role"] != "user" or prior["work"] != oid:
                        continue
                    if re.search("再看|再给我看|刚才那个|刚才那一处|不知道.{0,3}问|先看哪里", prior["text"]):
                        continue
                    if prior["text"] != note:
                        saved["before"]=prior["text"]
                    break
            v["notes"].append(saved)
            v["notes"]=v["notes"][-80:]
            answer="已记下你的原话："+note[:700]
        else:
            answer="写下或说出想保留的那句话，再点“记下发现”。"
        sources=[]
    elif name=="finish":
        v["finished"]=True
        count=sum(1 for a in v["works"].values() if a["started"])
        answer=f"本次探索已整理：你看过 {count} 件作品，留下 {len(v['notes'])} 条个人发现。可以打开观展记录，重听或导出。"
        sources=[]
    else:
        answer="现有导览资料还不足以确定这个问题。你可以指定一个画面细节，或问作者、人物身份和时代背景。"
        sources=[]
        question={"work":oid,"text":t["text"][:1000]}
        questions=v.setdefault("questions",[])
        if oid == FIRST and is_impression(t["text"]):
            answer="这个感觉来自画里的哪一处？你可以点两张脸之间的窗框、她的袖口，或男子手下的小盾，我们放大看。"
        elif question["text"] and question not in questions:
            questions.append(question)
            v["questions"]=questions[-40:]
    return {"visit":v,"reply":answer,"clue":clue,"sources":sources,"museum_id":museum_id,"target":target}


def compose(t: Turn):
    v=t["visit"]
    answer=t["reply"]
    if t.get("calls") and t["tool"] in ("evidence","region","overview","compare"):
        call=t["calls"][0]
        evidence=json.dumps({"工具内容":answer,"作品出处":[WORKS[k]["url"] for k in t["sources"]]},ensure_ascii=False)
        response=cloud.get().responses.create(model=t["model"],store=False,
            instructions="作为中文美术馆搭档，直接回答观众。以工具中的资料为事实依据；需要更多信息就说明不足，区分视觉观察、馆方资料和你的解读。保留身份及象征的限定词。用两至四句适合朗读的中文，不用Markdown。只回答问题，不再提出下一条线索。",
            input=[{"role":"user","content":t["text"]},call,{"type":"function_call_output","call_id":call["call_id"],"output":evidence}])
        if response.output_text.strip():
            answer=response.output_text.strip()
    if t["text"] and t["action"] in ("ask","note"):
        v["messages"].append({"role":"user","text":t["text"],"work":v["current"]})
    v["messages"].append({"role":"assistant","text":answer,"work":v["current"],
                          "sources":t["sources"],"clue":t["clue"],"tool":t["tool"],"target":t["target"],
                          "museum_id":t.get("museum_id","")})
    v["messages"]=v["messages"][-70:]
    return {"visit":v,"reply":answer}

# MUSE 把一轮专题导览拆成选动作、执行动作、组织答复三个节点，由上方导入的 LangGraph 按顺序调用。
builder=StateGraph(Turn)
for fn in (route,execute,compose):
    builder.add_node(fn.__name__,fn)
builder.add_edge(START,"route")
builder.add_edge("route","execute")
builder.add_edge("execute","compose")
builder.add_edge("compose",END)
GRAPH=builder.compile()
