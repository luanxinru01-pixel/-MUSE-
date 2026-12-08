"""Use the installed Museum Semantic Search collection, descriptions, and search API."""
import csv
import json
from io import BytesIO
import re
import time
from functools import lru_cache
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Annotated, Literal
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, Request, build_opener, urlopen

from pydantic import BaseModel, Field, SecretStr, StringConstraints, model_validator
from agent import ROOT, WORKS, local_completion
# 下载的馆藏目录来自 https://github.com/derekphilipau/museum-semantic-search 。MUSE 用下行的相对路径读取同级项目。
DATA = ROOT.parent / "museum-semantic-search/data/met"
IMAGE_CACHE = ROOT / ".cache" / "collection"
FEATURED = ["435976","436535","437853","436519","436528","437430","35970","436244","436121","437984","436532","436896"]
TERMS = {"梵高":"van Gogh","梵·高":"van Gogh","莫奈":"Monet","莫内":"Monet","德加":"Degas","伦勃朗":"Rembrandt","维米尔":"Vermeer","科罗":"Corot","雷诺阿":"Renoir","透纳":"Turner","塞尚":"Cézanne","葛饰北斋":"Hokusai","自画像":"self portrait","肖像":"portrait","倒影":"reflection","镜":"mirror","窗":"window","读信":"letter","写信":"letter","信件":"letter","海边":"seashore","海":"sea","风景":"landscape","山":"mountain","夜":"night","烛":"candle","花":"flower","树":"tree","船":"boat","猫":"cat","雪":"snow","婚":"wedding","东方":"Asian","日本":"Japan","中国":"China","女人":"woman","女子":"woman","孩子":"child","舞":"dance","马":"horse"}
INTRO = {
 "435976":"女子坐在扶手椅上，低头望向膝上的信。她的表情和一封看不到内容的信，让人有了猜想的余地。",
 "436535":"麦田、深色柏树和卷动的云铺满了画面。试着只看一个方向的笔触，再看看它把目光带向哪里。",
 "436528":"一束鸢尾花从瓶口向四周伸展。花朵之间的空隙也参与了这幅静物的构图。",
 "436519":"一名女子站在镜前。目光可以在人物和镜中形象之间来回移动。",
}
PAGE_SIZE=12
ID = Annotated[str, StringConstraints(pattern=r"^[0-9]{1,10}$")]
Small = Annotated[str, StringConstraints(max_length=750)]
# CSV 提供馆方编号、作者和图像地址。JSONL 保存上游用 Gemini 生成并整理的描述。按编号合并后，搜索和挂墙都能指向同一件画。
@lru_cache(maxsize=1)
def collection():
    descriptions={}
    with (DATA/"descriptions/gemini_2_5_flash/edited_descriptions.jsonl").open() as stream:
        for line in stream:
            row=json.loads(line)
            descriptions[row["artwork_id"].removeprefix("met_")]=row
    out={}
    with (DATA/"MetPaintingsWithImages.csv").open(encoding="utf-8-sig") as stream:
        for row in csv.DictReader(stream):
            oid=row["Object ID"]
            if row["Is Public Domain"]!="True": continue
            d=descriptions.get(oid,{})
            out[oid]=dict(id=oid,title=row["Title"],artist=row["Artist Display Name"],date=row["Object Date"],
                          begin=row["Object Begin Date"],end=row["Object End Date"],medium=row["Medium"],department=row["Department"],bio=row["Artist Display Bio"],tags=row["Tags"].replace("|",", "),
                          alt=d.get("alt_text",""),description=d.get("long_description",""),image=row["primaryImageSmall"])
    return out

def get_work(oid):
    work=collection().get(oid)
    if work is None: raise ValueError("馆藏中找不到这件作品。")
    return work

def card(w):
    result={k:w[k] for k in ("id","title","artist","date","image")}
    if w["id"] in WORKS or (IMAGE_CACHE/(w["id"]+".jpg")).is_file():
        result["image"]="/api/museum/image?id="+w["id"]
    return result

# 只有标过局部的作品才返回这些坐标。例如利皮的袖口来自 catalog.py；其余馆藏仍可按作品编号查找。
def reading_details(oid):
    if oid=="435976":
        return [
            dict(id="letter",label="她手里的信",box=[51,53,95,83],reading="她的手指落在膝上的纸页上，信已经垂低了。信里写了什么，我们读不到。那个停住的动作把读完信之后的一刻留给了我们。",words=["信纸","手里","那封信","手指","膝上"]),
            dict(id="face",label="她低下的脸",box=[28,11,70,43],reading="她低着头，眼睛也垂下来。如果再看一眼她握信的手，你会把这个停顿理解成犹豫，还是在回味？",words=["脸","表情","低头","眼睛"])]
    if oid=="436535":
        return [
            dict(id="tree",label="麦田右边的柏树",box=[68,3,96,73],reading="麦田和云一层一层横着铺开，右边的柏树却从地面直抵天空。顺着这棵树看上去，目光走的方向也变了。",words=["柏树","树尖","树干"]),
            dict(id="field",label="麦穗倒向的地方",box=[13,65,75,91],reading="贴近看麦田，金色短笔触一簇簇朝不同方向倾斜。再退回全画，这些小的转折连成了起伏。",words=["麦田","麦穗","麦子","笔触"])]
    result=[]
    for r in WORKS.get(oid,{}).get("regions",[]):
        if r.get("crop"):
            x,y,width,height=r["crop"]
            box=[x,y,min(100,x+width),min(100,y+height)]
        else:
            x=max(0,min(66,r["x"]-17)); y=max(0,min(66,r["y"]-17))
            box=[x,y,x+34,y+34]
        result.append(dict(id=r["id"],label=r["label"],box=box,reading=r.get("observation") or r["text"],words=r["words"]))
    return result

def museum_api(path,body=None,timeout=5):
    raw=None if body is None else json.dumps(body).encode()
    req=Request("http://127.0.0.1:8530"+path,raw,{"Content-Type":"application/json"})
    with build_opener(ProxyHandler({})).open(req,timeout=timeout) as response:
        return json.load(response)

@lru_cache(maxsize=48)
def semantic_result(query, time_window):
    body=dict(query=query,options=dict(keyword=False,models={"openai_text":True},hybrid=False,includeDescriptions=True),size=60)
    return museum_api("/api/search",body,70)

@lru_cache(maxsize=128)
def keyword_ids(query):
    all_works=collection()
    translation=" ".join(dict.fromkeys(v for k,v in TERMS.items() if k in query))
    terms=re.findall(r"[\w'-]+", (translation or query).casefold())
    def score(w):
        title=w["title"].casefold(); artist=w["artist"].casefold()
        words=(w["tags"]+" "+w["alt"]+" "+w["description"]).casefold()
        if w["id"]==query:return 10000
        return sum(7*(t in title)+6*(t in artist)+int(t in words) for t in terms)
    ranked=[(value,w["id"]) for w in all_works.values() if (value:=score(w))]
    ranked.sort(key=lambda x:-x[0])
    return (translation or query),[oid for _,oid in ranked]
# 普通找画可在本机按关键词查找。勾选“OpenAI 语义搜索”时才向配套馆藏服务请求其 OpenAI 向量索引。
def browse(query,page,semantic=False):
    works=collection()
    engine="本地馆藏"
    if not query:
        ids=list(dict.fromkeys([i for i in FEATURED if i in works]+list(works)))
    else:
        translated,local_ids=keyword_ids(query)
        ids=list(local_ids)
        try:
            body=dict(query=query if semantic else translated,
                      options=dict(keyword=not semantic,models={"openai_text":semantic}, hybrid=False,includeDescriptions=True),size=60)
            result=semantic_result(query,int(time.monotonic()//300)) if semantic else museum_api("/api/search",body)
            bucket=(result["semantic"].get("openai_text") if semantic else result["keyword"]) or {}
            hits=[r["_id"].removeprefix("met_") for r in bucket.get("hits",[])]
            ids=list(dict.fromkeys(i for i in (hits if semantic else hits+ids) if i in works))
            engine="OpenAI 语义匹配 · 最多 60 幅" if semantic else "Museum Semantic Search · 关键词"
        except (OSError,KeyError,ValueError) as exc:
            if semantic:
                raise ValueError("语义检索未就绪。请检查本机馆藏的 OpenAI 设置和索引，关键词检索可以继续使用。") from exc
    page=min(max(0,page),max(0,(len(ids)-1)//PAGE_SIZE))
    return dict(works=[card(works[i]) for i in ids[page*PAGE_SIZE:(page+1)*PAGE_SIZE]],total=len(ids),
                collection=len(works),page=page,page_size=PAGE_SIZE,engine=engine)

def fetch_image(url):
    if urlsplit(url).hostname!="images.metmuseum.org" or urlsplit(url).scheme!="https":
        raise ValueError("馆方图像地址不可用。")
    with urlopen(Request(url,headers={"User-Agent":"MUSE local museum viewer"}),timeout=15) as response:
        data=response.read(12_000_001)
    if not data.startswith(b"\xff\xd8") or len(data)>12_000_000:
        raise ValueError("馆方图像暂未载入。")
    return data

def painting_image(oid):
    work=get_work(oid)
    if oid in WORKS:return (ROOT/"web/art"/(oid+".jpg")).read_bytes()
    cached=IMAGE_CACHE/(oid+".jpg")
    if cached.is_file():return cached.read_bytes()
    try:
        data=fetch_image(work["image"])
    except (HTTPError,ValueError):
        with urlopen("https://collectionapi.metmuseum.org/public/collection/v1/objects/"+oid,timeout=12) as response:
            fresh=json.load(response)
        if fresh.get("objectID")!=int(oid) or fresh.get("isPublicDomain") is not True:
            raise ValueError("馆方当前未提供可用图像。")
        data=fetch_image(fresh.get("primaryImageSmall",""))
    IMAGE_CACHE.mkdir(parents=True,exist_ok=True)
    with NamedTemporaryFile(dir=IMAGE_CACHE,delete=False) as f:
        f.write(data)
    Path(f.name).replace(cached)
    return data

@lru_cache(maxsize=128)
def translated_summary(oid):
    work=get_work(oid)
    if oid in WORKS:return WORKS[oid]["overview"]
    if oid in INTRO:return INTRO[oid]
    source=work["alt"]
    if not source:return "馆藏记录了这幅作品的作者、年代和媒材。可以点一下画面，比较两个位置。"
    text=local_completion("将英文画面描述翻译为简洁、自然的中文。只给译文，保留不确定性。",source[:430],90)
    return text or source

class Exchange(BaseModel):
    role: Literal["user","assistant"]
    text: Small

class Inquiry(BaseModel):
    work: ID
    compare_to: ID | None=None
    exhibit_theme: Annotated[str,StringConstraints(max_length=180)]=""
    question: Small
    anchor_question: Small=""
    purpose: Literal["explore","evidence","challenge","revisit"]="explore"
    focus: Annotated[str,StringConstraints(max_length=60)]=""
    last_focus: Annotated[str,StringConstraints(max_length=60)]=""
    mode: Literal["local","cloud"]="local"
    provider: Literal["default","local","openai","deepseek","ollama"]="default"
    model: Annotated[str,StringConstraints(max_length=160)] | None=None
    api_key: SecretStr | None=Field(default=None,exclude=True,repr=False)
    use_library: bool=False
    prior: list[Exchange]=Field(default_factory=list,max_length=8)
    observation: Annotated[str,StringConstraints(max_length=450)]=""
    image: Annotated[str,StringConstraints(max_length=1_600_000)]=""
    crop_image: Annotated[str,StringConstraints(max_length=800_000)]=""

    @model_validator(mode="after")
    def question_present(self):
        if not self.question.strip():raise ValueError("请输入想聊的问题。")
        return self

def detail_evidence(work, detail):
    oid=work["id"]
    section=next((r for r in WORKS.get(oid,{}).get("regions",[]) if r["id"]==detail["id"]),{})
    # These two inferences are made explicitly in the Met's object record.
    if oid=="436896" and detail["id"] in ("sleeve","shield"):
        text={
            "sleeve":"看红色袖口上的金线。馆方把绣出的 lealtà 读作“忠诚”，以此推测窗边的男子可能是她的订婚对象。这个字可以支持婚约的读法，两个人是否相爱仍无从确定。",
            "shield":"看男子手下那块有条纹的小盾。馆方把纹章辨认为斯科拉里家族的标志，由此提出了两位人物的可能姓名。家族标记可以缩小范围，无法单独确认他们是谁。"
        }[detail["id"]]
        return dict(reply=text,inspect_focus=detail["id"],evidence="馆方解读 · "+detail["label"],museum_source=True,
                    followup="另一个细节给出的线索和它一致吗？" if detail["id"]=="shield" else "为什么忠诚两个字也可能跟人物身份有关？")
    text=section.get("followup") or section.get("text") or detail["reading"]
    return dict(reply=text,inspect_focus=detail["id"],evidence="对照原画 · "+detail["label"],museum_source=True)


# The local collection includes extended visual descriptions that are separate
# from the Met's catalogue metadata. Keep their provenance visible in replies.
VISUAL_TOPICS=[
    (r"光|影|亮|暗|夜|反射|月", r"light|shadow|glow|reflect|moon|illuminat"),
    (r"构图|窗|空间|距离|远|近|边界|位置|挡|框", r"window|frame|foreground|behind|space|ledge|background|edge"),
    (r"表情|眼|脸|情绪|孤独|姿态|看谁",r"eyes|gaze|posture|face|head|figure"),
    (r"手|信|拿|握|动作|书",r"hand|finger|letter|book|hold|grasp"),
    (r"笔触|风|动|线条|纹理",r"stroke|impasto|sweep|curve|dynamic|texture|rhythm"),
    (r"色|冷暖|对比",r"colou?r|palette|warm|cool|contrast|tone"),
    (r"船|海|岸|水|航",r"ship|boat|water|shore|harbo[u]?r|sea|vessel")
]

def detail_score(d, question):
    # Prefer an explicit noun near the end of a correction over an earlier aside.
    aliases={"sleeve":["袖口","金线"],"shield":["小盾"],"window":["窄窗"],"letter":["信里","信中","信上"]}
    mentions=[(len(word)+1,question.rfind(word)) for word in [d["label"],*d["words"],*aliases.get(d["id"],())] if word in question]
    return max(mentions, default=(0,-1))

def evidence_passages(w, question):
    known=WORKS.get(w["id"],{})
    record=" · ".join(filter(None,[known.get("artist") or w["artist"],known.get("date") or w["date"],known.get("medium") or w["medium"]]))
    snippets=[{"kind":"馆藏档案","text":record}]
    details=reading_details(w["id"])
    ranked=sorted(details,key=lambda d:detail_score(d,question),reverse=True)
    if known.get("identity") and re.search("身份|姓[名氏]|是谁|哪些人物|什么关系|认出|谁家的",question):
        snippets.append({"kind":"馆方身份考证","text":known["identity"]})
    for d in ranked[:3]:
        section=next((r for r in known.get("regions",[]) if r["id"]==d["id"]),{})
        passage=section.get("followup") if section.get("followup") and re.search("推测|确定|依据|证据|证明|愿意",question) else d["reading"]
        snippets.append({"kind":"局部导览 · "+d["label"],"text":passage,"region":d["id"]})
    if known:
        if re.search("时代|历史|影响|哪年|流派|背景|最早",question) and known.get("background"):
            snippets.append({"kind":"馆方资料摘要","text":known["background"]})
        snippets.append({"kind":"MUSE 画面观察","text":known["alt"]})
    else:
        sentences=[v.strip() for v in re.split(r"(?<=[.!?])\s+",w["description"]) if v.strip()]
        patterns=[en for cn,en in VISUAL_TOPICS if re.search(cn,question)]
        def relevance(sentence):
            return sum(len(re.findall(pattern,sentence,re.I)) for pattern in patterns)
        ranked=sorted(sentences,key=relevance,reverse=True)
        for line in dict.fromkeys(filter(None,[w["alt"],*ranked[:2]])):
            snippets.append({"kind":"馆藏项目的 AI 画面描述","text":line[:450]})
    return snippets

@lru_cache(maxsize=120)
def light_reading(oid):
    from PIL import Image, ImageOps, ImageStat
    with Image.open(BytesIO(painting_image(oid))) as original:
        grey=ImageOps.grayscale(original)
        grey.thumbnail((300,300))
        # Comparing area means avoids mistaking a single white pixel for a lit area.
        grid=list(grey.resize((3,3), Image.Resampling.BOX).getdata())
        histogram=grey.histogram()
        zones=["左上","上方中央","右上","左侧中央","画心","右侧中央","左下","下方中央","右下"]
        return (round(ImageStat.Stat(grey).mean[0]),round(100*sum(histogram[:64])/sum(histogram)),
                zones[grid.index(max(grid))],zones[grid.index(min(grid))])

def light_line(oid):
    mean,dark,brightest,darkest=light_reading(oid)
    return f"平均灰度 {mean}/255，深暗区域约占 {dark}%，九宫格中{brightest}平均最亮，{darkest}最暗。"

def asks_light(q):
    if re.search("因为|所以|为何|为什么|更孤独|更压抑|象征|意味着|能证明|心情",q) and not re.search("实测|测量|量出来",q):
        return False
    return re.search("更暗|更亮|最亮|最暗|哪.{0,4}亮|哪.{0,4}暗|暗部.{0,3}(占|多少)|测.{0,5}明暗|明暗.{0,5}(比|测)|亮度",q)

def inquiry_context(i):
    # The new question wins over historical context when deciding which details to retrieve.
    last=" ".join(t.text.split(" [")[0][:140] for t in i.prior[-2:])
    return " ".join((last,i.anchor_question,i.exhibit_theme,i.question))

def date_comparison(works,views):
    labels=[WORKS.get(w["id"],{}).get("date") or w["date"] or "年代未详" for w in works]
    dates="；".join("《"+v["title"]+"》作于"+label for v,label in zip(views,labels))+"。"
    try:
        spans=[(int(w["begin"]),int(w["end"])) for w in works]
    except (TypeError,ValueError):
        return dates
    first,second=sorted(range(2),key=lambda n:spans[n][0])
    if spans[first][1]<spans[second][0]:
        gap=(sum(spans[second])-sum(spans[first]))/2
        approx=(round(gap/10)*10 if gap>=30 else round(gap))
        return "《"+views[first]["title"]+"》更早，两幅的定年相隔约 "+str(approx)+" 年。"+dates
    return dates+"两件作品在馆藏所列的定年范围有重叠。"

def question_purpose(i):
    if i.purpose!="explore":return i.purpose
    if re.search("回到.{0,5}(原来|原先|最初|最早|开头|刚才的问)|回到原问题",i.question):
        return "revisit"
    if re.search("不认同|不同意|我倒觉得|我不觉得|未必|你.{0,2}说反|反过来理解|可是|可我觉得|能证明.{1,}|足以证明",i.question):
        return "challenge"
    return "explore"

def reading_basis(w,context):
    return dict(id=w["id"],title=WORKS.get(w["id"],{}).get("title") or INTRO_TITLES.get(w["id"]) or w["title"],
                passages=evidence_passages(w,context))

def bounded_reading(i,work):
    # Private states and unread text cannot be established from painted gestures.
    # Surface the strongest verified observation and tell the visitor exactly
    # which extra source would be needed. These rules do not infer emotions.
    q=(i.anchor_question+" "+i.question) if i.purpose=="revisit" else i.question
    if (re.search("信(里|上|中|件中|的内容)|信写的|信.{0,4}哪句",q)
            and re.search("写|读出|原[句文]|内容|哪.{0,2}句",q)
            and re.search(r"letter|correspondence",work["title"]+" "+work["alt"],re.I)):
        provenance=reading_basis(work,q)
        known=next((d for d in reading_details(work["id"]) if "信里写了什么，我们读不到" in d["reading"]),None)
        if known:
            return dict(reply="信里的原句读不出来。她的手指还落在膝上的纸页上，眼睛已经垂下；这个停顿可以让人想到回味或犹豫，两种读法都不能替她写出信的内容。",
                        evidence="画面观察 · 信件文字无法辨认",sources=[provenance],inspect_focus=known["id"],
                        followup="如果只看她握信的手，哪一种读法更说得通？")
        return dict(reply="这件作品的画面记录提到了信件，现有资料没有信件的逐字转录。我无法据此给出信里的原句。",
                    evidence="馆藏资料范围",sources=[provenance])
    consent=re.search("自愿|愿不愿意|愿意|同意|情愿|被迫|逼婚|婚事.{0,8}安排",q)
    private=(consent and re.search("她|婚|双方|本人|袖口",q)) or re.search("真.{0,3}爱|相爱|爱不爱|只(是|能是)家族安排",q)
    clothing=next((r for r in WORKS.get(work["id"],{}).get("regions",[]) if "lealtà" in r.get("followup","")) ,None)
    if clothing and i.purpose=="revisit" and re.search("什么关系|夫妻|婚约|订婚",i.anchor_question):
        trail=" ".join(t.text for t in i.prior)+" "+i.observation
        if re.search("自愿|愿意|同意|被迫|相爱|爱情|感情",trail):
            conclusion="你刚才追问她是否自愿，这个字回答不了。它说明画里呈现了怎样的承诺，无法代替她本人对这段关系的说法。"
        elif "盾" in trail or "纹章" in trail:
            conclusion="再看男子手下的纹章，它帮助馆方推测了家族归属。两条线索合起来仍然不能确认两人的私人感情。"
        else:
            conclusion="这是馆方把两人联系起来的一条线索，尚不足以确定他们的身份和感情。"
        view=reading_basis(work,"婚约 袖口 纹章")
        return dict(reply="回到两人的关系，较有依据的读法仍是纪念婚约：女子袖口的 lealtà 意为“忠诚”。"+conclusion,
                    inspect_focus=clothing["id"],sources=[view],evidence="会合刚才的观察与馆方考证",
                    followup="画里有什么能帮助我们判断这幅肖像是给谁看的？")
    if private and clothing:
        provenance=reading_basis(work,q)
        if consent or "安排" in q:
            reply="袖口的字不能证明她本人同意这桩婚事。女子红袖上绣着 lealtà（忠诚），馆方据此提出婚约的读法；要了解她是否自愿，还需要她的书信或其他记录。"
        else:
            reply="我们无法从这幅画确定两人是否相爱。女子袖口绣着 lealtà（忠诚），给了馆方推测婚约的理由；婚约与两个人私下的感情是两个不同的问题。"
        return dict(reply=reply,inspect_focus=clothing["id"],evidence="馆方的婚约推测 · 私人感情无从确认",
                    sources=[dict(provenance,passages=[dict(kind="馆方线索 · "+clothing["label"],text=clothing["followup"])])],
                    followup="除了袖口，画里还有什么能帮助判断两人的关系？")
    if clothing:
        social_terms=r"无足轻重|没(有)?分量|谁说了算|权[力势]|地位|决定权|主导|支配|卑微|弱势|从属|只是.{0,4}配角"
        claim=q
        if question_purpose(i) in {"challenge","evidence","revisit"}:
            claim+=" "+i.anchor_question+" "+" ".join(t.text for t in i.prior[-2:])
        if re.search(social_terms,claim):
            shield=next(r for r in WORKS[work["id"]]["regions"] if r["id"]=="shield")
            window=next(r for r in WORKS[work["id"]]["regions"] if r["id"]=="window")
            if i.purpose=="challenge" or re.search("可是|但是|不同意|反而|不觉得",i.question):
                answer="你指出的纹章让我们有理由修正刚才的说法。男子虽然被窗框遮去大半身体，他手里的家族标志却是辨认人物的重要线索。馆方用它推测家族归属，两人之间谁有决定权仍缺少证据。"
            else:
                answer="画边的位置不足以判断他在这段关系里有多大分量。窗框遮住了他身体的大部分，手下的小盾却给馆方留下了辨认家族的线索。纹章能帮助推测他是谁，无法说明他在家族里有多大权力。"
            view=reading_basis(work,claim)
            view["passages"]=[dict(kind="画面观察 · "+window["label"],text=window["observation"]),
                              dict(kind="馆方身份线索 · "+shield["label"],text=shield["observation"])]
            return dict(reply=answer,inspect_focus="shield",sources=[view],evidence="画面位置与馆方身份考证",
                        followup="如果把盾牌遮住，男子在构图里的作用会怎么变？")
    return None

def reading_followup(candidate,details,i,inspected):
    if (5<len(candidate)<=65 and candidate.endswith(("？","?")) and
          not re.search("你觉得|你认为|你愿意|你会|你对|你还想|你的看法|您|观众|我们还能|其他.{0,4}看法|还有什么问题|进一步探讨",candidate)
          and candidate not in i.question and not any(candidate in t.text for t in i.prior)):
        return candidate
    # A concrete alternative gives the visitor a reversible next step when the
    # small model generates a question aimed at the visitor or a generic offer.
    visited=" ".join(t.text for t in i.prior if t.role=="user")+" "+i.question
    other=next((d for d in details if d["id"] not in (i.focus,inspected) and not detail_score(d,visited)[0]),None)
    return "如果再看“"+other["label"]+"”，刚才的解释还成立吗？" if other else None

def public_answer(text,source_keys):
    # Evidence IDs are only a transport format; citations are presented as real passages in the drawer.
    labels="(?:"+"|".join(sorted(map(re.escape,source_keys),key=len,reverse=True))+")(?![A-Za-z0-9])"
    group=labels+r"(?:(?:、|，|,|和|与|以及|\s)+\s*"+labels+r")*"
    text=re.sub(r"[（(\[【]\s*"+group+r"\s*[）)\]】]", "", text)
    text=re.sub(r"(?:根据|据|依据|参见|对照|在)?\s*(?:资料|材料|证据|编号|段落)?\s*"+group+
                r"\s*(?:中|里|的)?\s*(?:(?:提到|指出|显示|记载|说明|描述|可见|可知|所述|所说)(?:的)?[，,:：]?|[，,:：])?","",text)
    pieces=re.split(r"(?<=[。！？])",text.strip())
    return "".join(dict.fromkeys(p.strip() for p in pieces if p.strip())).lstrip("，。；：、 ")

def respond_from_records(i,works):
    context=inquiry_context(i)
    views=[reading_basis(w,context) for w in works]
    passages={}
    entries=[]
    for index,v in enumerate(views):
        entries.append(("先前" if index==0 and len(views)==2 else "当前")+"作品《"+v["title"]+"》。")
        for j,passage in enumerate(v["passages"]):
            key=f"{'AB'[index]}{j+1}"
            passages[key]=(index,passage)
            entries.append(key+" "+passage["kind"]+"："+passage["text"][:350])
    purpose=question_purpose(i)
    directions={
        "explore":"先回答最后一句；有两种合理读法时，以具体物件说明为什么。",
        "challenge":"认真检验观众提出的替代解释。指出它能解释的一个细节、还有哪一点无法从资料推出；必要时纠正上一回答。",
        "evidence":"用户追问的是上一个判断。指出该判断具体依赖什么，同时说明证据能支持到哪一步。",
        "revisit":"以原问题为这轮要回答的问题。开头给观众一个判断，再用刚看到的细节解释你的判断。只有问题确实问身份时才报人物姓名。不要重复整个对话。"
    }
    anchor=i.anchor_question
    if not anchor and purpose=="revisit":
        anchor=next((t.text.split(" [")[0] for t in i.prior if t.role=="user"),"")
    instructions=("你用普通中文陪人看画。把画里可见的细节、馆方推测、个人感受分清。"
                  "只根据提供的作品资料与对话作答。纹章可以提示家族归属，构图可以突出人物；谁掌权要有另外的史料。两句话左右，开头就答问。无法知道内心、信中文字或作者动机时，明确说资料到哪里为止。"
                  "用观众的具体问题决定援引哪条证据，不虚构故事。source_ids 只选支撑回答的资料编号，reply 中不写编号。"
                  "followup 是观众可以问的另一个具体问题，站在观众的口吻写；如果没有值得再问的内容，写空字符串。")
    if len(views)>1:
        instructions+="把两件作品分清，各用一处不同的细节来比较；不要把相似当成影响。"
    schema={"type":"object","properties":{"source_ids":{"type":"array","minItems":1,"maxItems":3,
            "items":{"type":"string","enum":list(passages)}},"reply":{"type":"string"},"followup":{"type":"string"}},
            "required":["source_ids","reply","followup"]}
    prompt="\n".join(entries)+"\n现在要做的事："+directions[purpose]
    if anchor:prompt+="\n观众此前的原问题："+anchor
    if i.exhibit_theme:prompt+="\n展览主题："+i.exhibit_theme
    if i.focus:prompt+="\n当前局部："+next((d["label"] for d in reading_details(i.work) if d["id"]==i.focus),"")
    if i.observation:prompt+="\n本次取景或观众留下的观察（区别于馆方记录）："+i.observation[:350]
    prompt+="\n观众最新一句："+i.question
    if purpose=="revisit" and anchor:prompt+="\n现在直接回答这个问题，先说你的判断："+anchor
    raw=local_completion(instructions,prompt,300,schema=schema,history=i.prior[-6:])
    # A free follow-up can fill the generation budget after the actual reply
    # has already closed. Recover complete JSON fields independently in that case.
    try:
        data=json.loads(raw)
    except ValueError:
        data={}
        for field in ("source_ids","reply","followup"):
            start=re.search(r'"'+field+r'"\s*:\s*',raw)
            if start:
                try:data[field]=json.JSONDecoder().raw_decode(raw[start.end():])[0]
                except ValueError:pass
    reply=public_answer(data.get("reply",""),passages)
    keys=[k for k in dict.fromkeys(data.get("source_ids",[])) if k in passages]
    candidate=public_answer(data.get("followup",""),passages)
    if not re.search(r"[一-鿿]{2}",reply) or reply.strip("？。！? ")==i.question.strip("？。！? "):
        keys=[]
        for j,w in enumerate(works):
            candidates=[(k,p) for k,(n,p) in passages.items() if n==j and p.get("region")]
            if candidates:
                key,_=next(((k,p) for k,p in candidates if p["region"]==i.focus),candidates[0])
                keys.append(key)
        if keys:
            reply=" ".join(("《"+views[passages[k][0]]["title"]+"》里，" if len(works)>1 else "")+passages[k][1]["text"] for k in keys)
        else:
            reply=" ".join("《"+v["title"]+"》："+translated_summary(w["id"]) for w,v in zip(works,views))
    source_views=[]
    for j,view in enumerate(views):
        selected=[passages[k][1] for k in keys if passages[k][0]==j]
        # Keep both works accessible in a comparison even if the model selected only one.
        source_views.append(dict(view,passages=selected or view["passages"][:2]))
    result=dict(reply=reply,sources=source_views,evidence="本地 AI · 两件作品对读" if len(views)>1 else "本地 AI · 结合这幅画与上文")
    region=next((passages[k][1].get("region") for k in keys if passages[k][0]==len(views)-1 and passages[k][1].get("region")),None)
    if region:result["inspect_focus"]=region
    followup=reading_followup(candidate,reading_details(i.work),i,region)
    if followup:result["followup"]=followup
    return result

def compare_letters(i,works,views):
    context=i.question
    if i.purpose in {"revisit","evidence","challenge"}:
        context=i.anchor_question+" "+context
    asks_text=re.search("信(里|上|中|件中|的内容)|信.{0,5}(原文|正文|写了|写的|写什么|哪句话)|读出.{0,5}(字|内容)",context)
    relevant=[bool(re.search(r"\bletters?\b|correspondence",w["title"]+" "+w["alt"],re.I)) for w in works]
    if not asks_text or not any(relevant):return None
    # Only an explicit transcription provides textual evidence. A figure reading
    # a letter, or a title identifying it as a love letter, cannot supply its words.
    if any(re.search(r"(?:the letter reads|the text of the letter reads|the letter is inscribed)\s*[:‘“\"]",w["description"],re.I) for w in works):
        return None
    from exhibition import VISUAL_NOTES
    lines=[]
    for w,v,shows_letter in zip(works,views,relevant):
        if w["id"] in VISUAL_NOTES:v["title"],clue=VISUAL_NOTES[w["id"]]
        elif w["id"] in INTRO:clue=INTRO[w["id"]].split("。")[0]+"。"
        elif shows_letter:
            clue="画面记录描述了人物读信的动作。" if re.search(r"\bread(?:s|ing)?\b",w["alt"],re.I) else "画面记录提到了信件。"
        else:clue="这里的作品记录没有提供信件文字。"
        lines.append("《"+v["title"]+"》里，"+clue)
        v["passages"]=[{"kind":"馆藏项目的画面记录","text":w["alt"]}]
    return dict(reply="两份作品资料都没有收录信件正文。"+"".join(lines)+"我们可以比较人物拿信的动作和周围发生的事，无法据此还原写信人的原话。",
                evidence="两件作品的画面记录 · 无信件转录",sources=views,followup="同样是读信，两幅画中人物身边还有谁？")

def comparison(i,w):
    other=get_work(i.compare_to)
    if other["id"]==w["id"]:raise ValueError("请选择两幅不同的作品。")
    works=[other,w];views=[reading_basis(work,inquiry_context(i)) for work in works]
    question=i.question.strip()
    correspondence=compare_letters(i,works,views)
    if correspondence:return correspondence
    if asks_light(question) and question_purpose(i)=="explore":
        try:
            left,right=[light_reading(work["id"])[0] for work in works]
            for work,view in zip(works,views):
                view["passages"]=[{"kind":"数字图像实测","text":light_line(work["id"])}]
            direction="两幅的平均灰度接近" if abs(left-right)<=4 else "整体更暗的是《"+views[0 if left<right else 1]["title"]+"》"
            reply=direction+"。"+ " ".join("《"+v["title"]+"》"+v["passages"][0]["text"] for v in views)
            return dict(reply=reply,evidence="两幅数字图像 · 灰度 0 为黑、255 为白，低于 64 计入深暗区",sources=views,
                        followup="两幅画最亮的地方分别把目光引向了什么？")
        except (OSError,ValueError):pass
    if {other["id"],w["id"]}=={"436896","437073"} and question=="把这两幅放在一起看，哪一处差别最能解释这个展名？" and i.exhibit_theme=="窗的两边" and i.purpose=="explore":
        steps={"436896":"利皮让男子的脸探到窄窗边，但竖直窗框仍横在两张侧脸之间。","437073":"梅曲把合上的书留在窗台上，却让红书带越过石沿，垂向看画的人。"}
        reply=steps[other["id"]]+steps[w["id"]]+("顺着这个次序看，你先旁观画里的两个人，随后发现自己也站在了另一扇窗前。" if w["id"]=="437073" else "倒过来看，你先被书带引到窗前，随后却只能旁观窗框两侧的两个人。")
        return dict(reply=reply,evidence="本展策展解读 · 对照两幅原画",sources=views,followup="窗台也会把观众挡在外面吗？")
    if question_purpose(i)=="explore" and not re.search("为什么|所以|因为|难道|影响|原因|象征",question) and re.search(r"同一个?(时代|年代|时期)|哪[幅张件].{0,6}(更早|在先)|相隔多久|相差.{0,3}年|各是什.{0,2}年代",question):
        return dict(reply=date_comparison(works,views),evidence="馆藏定年",sources=[dict(v,passages=v["passages"][:1]) for v in views])
    return respond_from_records(i,works)

INTRO_TITLES={"435976":"信","436535":"有柏树的麦田","436528":"鸢尾花","436532":"戴草帽的自画像"}

def cloud_reading(i):
    request=i.model_dump(exclude={"focus","last_focus","compare_to","exhibit_theme","anchor_question","purpose","provider","model","api_key","use_library"})
    if i.anchor_question:
        request["observation"]=(request["observation"]+" 原问题："+i.anchor_question[:200])[:450]
    if i.purpose!="explore":
        task={"revisit":"根据刚才的发现重新回答原问题。","challenge":"请检验我的异议。","evidence":"请核对上一个判断的证据。"}[i.purpose]
        request["question"]=(task+i.question)[:750]
    try:return museum_api("/api/openai/guide",request,75)
    except HTTPError as exc:
        try: detail=json.load(exc).get("error")
        except (ValueError,UnicodeError):detail=None
        raise ValueError(detail or "馆藏的 OpenAI 接口暂未就绪。") from exc
    except (OSError, ValueError) as exc:
        raise ValueError("未能连接馆藏的 OpenAI 服务。可以切回本地导览。") from exc
# 作品页与展厅共用这个问答入口。作品编号、对照作品与观众的原问题一起传入。上传的讲义由 model_guide.retrieve 按需检索。
def guide(i):
    from model_guide import answer, document_question, retrieve
    if i.provider=="default" and i.mode=="cloud":
        result=_default_guide(i)
        result.update(provider="default",model="默认导览（看图设置）",rag_sources=[],
                      library_status="unavailable_in_vision" if i.use_library else "off")
        return result
    docs=retrieve(i)
    if i.provider=="default" and not docs:
        if i.use_library and document_question(i.question):
            result=dict(reply="本次在资料库中没有检索到能回答这个问题的段落。可以在资料库确认文件是否已导入，或试试文件中的原词。",evidence="本地资料检索")
        else:
            result=_default_guide(i)
        result.update(provider="default",model="默认导览",rag_sources=[],library_status="no_match" if i.use_library else "off")
        return result
    works=[get_work(i.work)]
    if i.compare_to:
        if i.compare_to==i.work:raise ValueError("请选择两幅不同的作品。")
        works.insert(0,get_work(i.compare_to))
    q=i.question.strip()
    tool=None
    if i.purpose=="explore":
        navigation=(not i.compare_to and (re.search(r"^沿着刚才的线索.{0,8}找一幅|^回到全画[。？? ]*$",q) or
                    (re.match(r"^(?:我想|请|帮我)?(?:看|放大)",q) and any(d["label"] in q for d in reading_details(i.work))
                     and not re.search(r"[？?]|为什么|怎么|为何|是否|意味着",q))))
        if navigation or asks_light(q):
            tool=_default_guide(i.model_copy(update={"mode":"local"}))
    return answer(i,works,docs,tool)

def _default_guide(i):
    w=get_work(i.work)
    q=i.question.strip()
    if i.compare_to:
        return comparison(i,w)
    purpose=question_purpose(i)
    if i.mode=="local":
        limit=bounded_reading(i,w)
        if limit:return limit
    if purpose in {"evidence","challenge","revisit"}:
        return respond_from_records(i,[w]) if i.mode=="local" else cloud_reading(i)
    if i.work=="436535" and re.search(r"梵高.*(怎么说|怎么写|怎样看柏树|怎么看柏树)|为什么.{0,5}画.{0,4}柏树|方尖碑|写.{0,7}信|信里|书信",q):
        return dict(reply="1889 年 6 月 25 日，梵高写给弟弟提奥，说柏树的线条和比例让他想到埃及方尖碑，也提到这种树在阳光下的深色很难画准。带着这个比喻看回树尖，你会选一个什么词？",
                    evidence="梵高致提奥 · 1889 年 6 月 25 日", source_id="vangogh-783")
    if re.search("找.{0,8}(一幅|一张|一件|类似|相似)|有没有.{0,8}(别的|类似|相似)|另一幅.{0,5}(对照|比较)",q):
        from_history=" ".join(t.text for t in reversed(i.prior) if t.role=="user")
        from exhibition import propose
        topic_text=q
        if "刚才的线索" in q or re.fullmatch(r"(能|可以)?(帮我)?找一幅(类似|相似|对照)(的作品|的画|的)?吗?[？?。]?",q):
            last_personal=next((t.text.split(" [")[0] for t in reversed(i.prior) if t.role=="user"
                               and not re.search("证据|依据|什么意思|什么关系|画家与时代|类似|对照",t.text)),"")
            detail=next((d["label"] for d in reading_details(i.work) if d["id"]==i.focus),"")
            topic_text=" ".join(filter(None,[detail,last_personal])) or w["title"]
        picks=propose(topic_text,arrange=False)["candidates"]
        companion=next((entry for entry in picks if entry["id"]!=i.work),None)
        if companion:
            return dict(reply="可以把《"+companion["name"]+"》放在旁边看。它的馆藏记录也能找到“"+
                        "、".join(companion["matches"])+"”这条线索。",evidence="本地馆藏检索",related=companion)
        topic=next((v for k,v in TERMS.items() if k in q),None)
        topic=topic or next((v for k,v in TERMS.items() if k in from_history),None)
        topic=topic or re.sub(r"^(The|A|An)\s+","",w["title"].split("|")[-1],flags=re.I)[:90]
        result=browse(topic,0)
        match=next((item for item in result["works"] if item["id"]!=i.work),None)
        if not match and w["tags"]:
            topic=w["tags"].split(",")[0];result=browse(topic,0)
            match=next((item for item in result["works"] if item["id"]!=i.work),None)
        if match:
            return dict(reply=f"沿着“{topic}”在馆藏里找，我选了《{match['title']}》。两幅画放在一起时，你刚才注意的那条线索还能找到吗？",
                        evidence=result["engine"],related=match)
        return dict(reply="这个线索暂时没有找到其他作品。你可以指明另一种题材或画家，再让我找。",evidence="馆藏检索")
    known=WORKS.get(i.work,{})
    if q=="画家与时代" or re.fullmatch(r"(?:(?:我想|请|能)?(?:了解|知道|介绍|讲讲|说说|看看)?(?:一下|这幅画的|画家的)?){0,3}(时代背景|当时的背景|生平)(?:是什么|吗)?[？?。 ]*",q):
        label=w["artist"] or "作者未详"
        info=known.get("background") or "，".join(v for v in [label,w["bio"],w["date"],w["medium"]] if v)+"。"
        return dict(reply=info,evidence="大都会艺术博物馆 · 作品资料")
    if asks_light(q) and not i.observation and not re.search("为什么|为何|情绪|象征",q):
        try:
            measured=light_line(i.work)
            return dict(reply=measured+"这里比较各区域的平均明暗。",evidence="数字图像实测 · 灰度 0 为黑、255 为白，低于 64 计入深暗区",
                        sources=[dict(id=i.work,title=known.get("title") or w["title"],passages=[dict(kind="原图灰度取样",text=measured)])])
        except (OSError,ValueError):
            pass
    details=reading_details(i.work)
    by_id={d["id"]:d for d in details}
    subject=re.split(r"其实|更想|想看的是|我想看|而是|改看",q)[-1]
    matches=[(detail_score(d,subject),d) for d in details]
    score,named=max(matches,key=lambda item:item[0],default=((0,-1),None))
    if not score[0] or re.search("别看|不看|不想看",subject):
        named=None
    focused=by_id.get(i.focus)
    previous=by_id.get(i.last_focus) if not i.observation else None
    topic=named or focused or previous
    if re.search("回到全画|看回全画|退回全画|回到整幅|放回整幅",q):
        return dict(reply=known.get("overview") or translated_summary(i.work),view="whole",evidence="整幅画")
    broad_question=re.fullmatch(r".{0,8}(不知道怎么问|没(想好|想到)问什么|不知道.{0,6}(在说什么|想说什么|什么意[思义]|从哪儿?看)|"
                                r"(这幅画|整幅画|这件作品)(到底|主要|究竟|整体|是|在|想|要)*(什么意思|表达什么|说什么|讲什么)|"
                                r"(先|请)(说说|讲讲|介绍)(一下)?(全画|整幅画|整件作品))[呢啊吗？?。 ]*",q)
    if broad_question:
        overview=translated_summary(i.work)
        result=dict(reply=overview,evidence="整幅画 · 导览解读",sources=[reading_basis(w,q)])
        if details:
            result.update(inspect_focus=details[0]["id"],followup="“"+details[0]["label"]+"”怎样支持这个理解？")
        return result
    source_request=re.search("证据|依据|从哪里看|哪里看出|凭什么|凭哪|怎么知道|怎么确定|能证明|足以证明|出处|谁说的|原文",q)
    if topic and re.fullmatch(r"(那|这个|这里|请问|这个说法)?(有(什么|哪些)?(证据|依据)|依据是什么|从哪里看出来的|凭什么这么说|怎么知道的)[吗呢呀？?。 ]*",q):
        return detail_evidence(w,topic)
    if i.work=="436896" and re.fullmatch(r".{0,14}(什么关系|是夫妻吗|是恋人吗|是未婚夫妻吗|订婚了吗)[呢吗呀？?。 ]*",q):
        return dict(reply="馆方推测，这幅双人肖像可能纪念两人的婚约。女子袖口绣着意为“忠诚”的字母，男子手里的盾牌则为辨认家族提供了线索。仅凭这幅画，还不能坐实两人的身份。",
                    evidence="馆方解读 · 婚约与人物关系",museum_source=True,inspect_focus="sleeve",
                    followup="袖口可以支持婚约的推测，它能证明两人相爱吗？")
    if known.get("identity") and re.fullmatch(r".{0,12}(什么关系|他们是谁|他是谁|她是谁|两人是谁|人物身份|两人的身份)(呢|是什么|是怎样的)?[？?。 ]*",q) and not source_request:
        return dict(reply=known["identity"],evidence="大都会艺术博物馆 · 人物身份",museum_source=True)
    wants_zoom=re.search("想看|改看|放大|看看|看一下|看一看|我指的|我说的是|先看|更想|我在意",q)
    # For “别看 X，我想看 Y”, only the last positive instruction controls the camera.
    # A later veto (“看看衣袖，但不要放大”) still prevents automatic movement.
    command=q
    clauses=[part for part in re.split(r"[，,；;。]|而是|不过|但是",q) if part.strip()]
    if len(clauses)>1 and re.search("想看|改看|放大|看看|先看|别|不看|不要",clauses[-1]):
        command=clauses[-1]
        wants_zoom=re.search("想看|改看|放大|看看|先看",command)
    only_name=named and q.strip("。？！? ") in [named["label"],*named["words"]]
    direct_zoom=(wants_zoom and not re.search("为什么|是不是|是否|怎么理解|意味着|难道|说明|不想|别|不要|为何|有什么|怎么会|是什么|吗.{0,3}[，,]|愿意|既然|可能",command))
    if named and (direct_zoom or only_name):
        return dict(reply=named["reading"],focus=named["id"],evidence="原画细节 · "+named["label"])
    if topic and re.search("什么意思|意味着什么|这个字|纹章是谁家的",q):
        region=next((r for r in known.get("regions",[]) if r["id"]==topic["id"]),{})
        if region.get("followup"):
            return dict(reply=region["followup"],focus=topic["id"],evidence=topic["label"],museum_source=topic["id"] in ("sleeve","shield"))
    if details and re.search("怎么问|从哪.{0,2}看|不知道.{0,5}看什么|带我看",q):
        start=topic or details[0]
        return dict(reply=start["reading"],focus=start["id"],evidence="原画细节 · "+start["label"])
    if re.search(r"比较|对照|为什么选.?B",q,re.I) and i.observation:
        brightness=re.findall(r"亮度 (\d+)/255",i.observation)
        if len(brightness)==2:
            difference=int(brightness[1])-int(brightness[0])
            contrast="明暗接近" if abs(difference)<15 else "B 比 A 亮" if difference>0 else "B 比 A 暗"
            start="这次比较的是你重新指定的 B。" if "观众修正 B" in i.observation else "我在离 A 较远的位置中，挑出了平均颜色差异最大的一块作 B。"
            return dict(reply=f"{start}两处实测{contrast}（A {brightness[0]}，B {brightness[1]}，满值 255）。再看这两块，先吸引你的是亮暗，还是里面的人或物？",
                        evidence="原画局部取样 · A/B 明暗与色彩")
    if len(q)<=44 and not re.search("为什么|影响|如何|是不是因为|怎样改变",q):
        fields=[("作者","artist",r"作者是谁|是谁画|谁画的|画家是谁|哪位画家"),
                ("年代","date",r"哪一年|什么年代|什么时候画|何时画|几几年"),
                ("媒材","medium",r"什么材质|什么材料|什么媒材|什么颜料")]
        facts=[key+"是"+(known.get(field) or w[field] or "未注明") for key,field,pattern in fields if re.search(pattern,q)]
        if facts:
            return dict(reply="，".join(facts)+"。",evidence="馆藏作品档案",museum_source=True)
    if source_request and not topic:
        if known.get("identity") and re.search("婚|关系|身份",q+" ".join(t.text for t in i.prior[-2:])) and i.work=="436896":
            return detail_evidence(w,by_id["sleeve" if "婚" in q+" ".join(t.text for t in i.prior[-2:]) else "shield"])
    if i.mode=="cloud":return cloud_reading(i)
    return respond_from_records(i,[w])
