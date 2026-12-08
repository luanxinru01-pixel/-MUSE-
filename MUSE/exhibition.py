"""Build a small visitor-led exhibition from the installed Met collection."""
import re
import json
from functools import lru_cache
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from agent import LOCAL_MODEL, local_completion
from museum import ID, TERMS, WORKS, card, collection, get_work

Theme = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]


class Proposal(BaseModel):
    theme: Theme
    anchor: ID | None = None
    arrange: bool = True
    note: Annotated[str,StringConstraints(max_length=320)] = ""


class WallText(BaseModel):
    theme: Theme
    opening: str = Field(default="",max_length=1000)
    title: str = Field(default="",max_length=100)
    works: list[ID] = Field(min_length=1, max_length=5)
    notes: dict[ID, Annotated[str,StringConstraints(max_length=320)]] = Field(default_factory=dict,max_length=5)


# Alternatives for one visual idea stay together. Two different ideas must
# both match before a work outranks one that matches only a single idea.
MOTIFS = [
    ("月|夜|入夜|天黑", "月色与夜景", "moon moonlight moonlit night nocturne nocturnal"),
    ("船|航行|夜航|帆|港口", "船与航行", "boat ship vessel sailboat harbor port schooner"),
    ("等待|等候|盼|思念|来信|信件|读信|一封|封信", "等候与来信", "letter correspondence waiting reading"),
    ("窗|室内外", "窗与室内外", "window casement windowsill"),
    ("独处|孤独|一个人|独自", "独处", "solitary alone lone single"),
    ("手势|双手|递|拥抱", "人的动作", "hand gesture holding embrace"),
    ("海边|海岸|海浪|海上|大海", "海与岸", "sea seascape coast shore wave"),
    ("风(?!景|格|俗)|麦田|麦穗", "风中的景物", "wind windy windswept wheat cypress"),
    ("镜|倒影", "镜面与倒影", "mirror reflection reflected"),
    ("雨|下雨|暴雨", "雨", "rain rainy downpour storm"),
    ("雪|寒冬|冬日|冬天", "冬景", "snow snowy winter"),
    ("灯|烛|火光", "灯火", "lamp lantern candle candlelight flame"),
    ("街|城市|都市", "城市", "street city urban town"),
    ("家庭|亲情|母亲|母子", "家庭", "family mother child"),
    ("花园|鲜花|花束", "花与园圃", "flower bouquet garden floral"),
]
ALIASES = {"435976":"信","436535":"有柏树的麦田","436528":"鸢尾花","436532":"戴草帽的自画像"}
# Chinese readings of the installed visual records for the entry themes.
VISUAL_NOTES = {
    "439343":("月光下的哥本哈根港","月光穿过云层，照见港里的船、岸上的房屋和人影。"),
    "437979":("月光下的船","战舰在有浪的水面上，几个人影留在暗处的沙滩上。"),
    "437631":("伏尔加河夜景","暗云下有几条船，远处城镇的教堂尖顶从岸边升起。"),
    "438952":("从哥本哈根城堡壁垒眺望月景","三个人站在暗处的码头，望着云月之下的船。"),
    "441379":("月光下的北角","悬崖旁有小船和人影，月色落在暗暗的海面上。"),
    "437686":("莫雷的欧仁·穆苏瓦街，冬景","积雪的街道两旁是房屋和光秃的树，路上仍有人走过。"),
    "437310":("冬日清晨的蒙马特大道","宽阔的街上有马车和行人，成排的光秃树枝伸向阴天。"),
    "437227":("情书","白衣女子低头读信，另一个人正在替她梳头。"),
    "671034":("读信的游女","一名穿和服的女子在烛光下读手里的长卷。"),
}
ARTISTS={"梵高","梵·高","莫奈","莫内","德加","伦勃朗","维米尔","科罗","雷诺阿","透纳","塞尚","葛饰北斋"}
STOP = set("a an the of in on at by to is are for with and or as i want exhibition theme art painting paintings image images show about this from".split())


def tokens(text):
    words=re.findall(r"[a-zà-ž]{2,}",text.casefold())
    return frozenset(word.removesuffix("s") if len(word)>3 and not word.endswith(("ss","us")) else word for word in words if word not in STOP)


@lru_cache(maxsize=1)
def index():
    return [(w, tokens(w["title"]+" "+w["artist"]), tokens(w["tags"]),tokens(w["alt"]),tokens(w["description"])) for w in collection().values()]


@lru_cache(maxsize=256)
def concepts(theme):
    found=[(label,tokens(words)) for pattern,label,words in MOTIFS if re.search(pattern,theme)]
    for name,translation in TERMS.items():
        translated=tokens(translation)
        if name in theme and not any(translated & terms for _,terms in found):
            found.append((name,translated))
    # Free-form subjects outside the bilingual vocabulary can still reach the index.
    words=tokens(theme)
    if words:
        found.extend((w,{w}) for w in sorted(words)[:5] if not any(w in terms for _,terms in found))
    if not found and LOCAL_MODEL.is_file():
        raw=local_completion("Extract up to four concrete searchable English words for a museum image collection. "
                             "Translate the Chinese subject. Return only comma-separated English nouns or adjectives.",
                             theme,40)
        found.extend((w,{w}) for w in sorted(tokens(raw))[:5])
    return found[:7]


def exhibit_card(w, matches=()):
    item=card(w)
    item.update(name=WORKS.get(w["id"],{}).get("title") or ALIASES.get(w["id"]) or w["title"].split("|")[-1].strip(),
                clue=w["alt"] or w["tags"] or w["title"], matches=list(matches), source="https://www.metmuseum.org/art/collection/search/"+w["id"])
    if w["id"] in VISUAL_NOTES:
        item["name"],item["clue"]=VISUAL_NOTES[w["id"]]
    return item

# MUSE 先用主题在真实馆藏中找候选。例如“窗”匹配题名、标签和画面描述，原来选好的作品保留作起点。
def propose(theme, anchor=None, arrange=True, note=""):
    groups=concepts(theme)
    artist_names=[TERMS[name].casefold() for name in ARTISTS if name in theme]
    explicit={label for pattern,label,_ in MOTIFS if re.search(pattern,theme)}
    rows=[]
    for w,title,tags,alt,description in index():
        if w["id"]==anchor or (artist_names and not any(name in w["artist"].casefold() for name in artist_names)):
            continue
        hits=[]
        for label,terms in groups:
            weight=8*bool(title & terms)+5*bool(tags & terms)+4*bool(alt & terms)+bool(description & terms)
            if weight:
                hits.append((label,weight))
        if hits:
            score=18*len(hits)+sum(weight for _,weight in hits)
            rows.append((score,w,[label for label,_ in hits]))
    rows.sort(key=lambda item:-item[0])
    full=[row for row in rows if explicit.issubset(row[2])]
    partial=bool(rows and not full)
    # Among similarly strong results, show more than one painter's approach.
    candidates=[]
    used={}
    pool=(full or rows)[:80]
    while pool and len(candidates)<9:
        pos=max(range(len(pool)),key=lambda n:pool[n][0]-min(8,used.get(pool[n][1]["artist"],0)*3))
        _,w,labels=pool.pop(pos)
        candidates.append(exhibit_card(w,labels))
        used[w["artist"]]=used.get(w["artist"],0)+1
    first=exhibit_card(get_work(anchor)) if anchor else None
    plan=arrange_wall(theme,candidates,first,note) if arrange and candidates and not partial else {}
    return dict(candidates=candidates,anchor=first,plan=plan,partial=partial,terms=[label for label,_ in groups])

# 策展草案由本机 Qwen 从候选编号中挑选并写展签。看画页选的 OpenAI 只管相应的问答，这里调用 local_completion。
def arrange_wall(theme, candidates, first, note):
    count=min(2 if first else 3,len(candidates))
    if not LOCAL_MODEL.is_file():
        return {}
    ids=[w["id"] for w in candidates]
    schema={"type":"object","properties":{"title":{"type":"string"},"picks":{"type":"array",
        "minItems":count,"maxItems":count,"items":{"type":"object","properties":{
            "id":{"type":"string","enum":ids},"name_zh":{"type":"string"},"caption":{"type":"string"}},"required":["id","name_zh","caption"]}}},
        "required":["title","picks"]}
    menu="\n".join(f"{w['id']} | {w['name']} | {w['clue'][:230]}" for w in candidates)
    anchor=f"第一幅已由观众选定：{first['name']}。画面：{first['clue']}。观众笔记：{note}。" if first else ""
    prompt=f"主题：{theme}\n{anchor}\n候选作品：\n{menu}\n挑选{count}幅不同作品，按参观顺序返回。"
    try:
        raw=local_completion("你是美术馆策展搭档。用中文为展览起简短的展名，并给选中作品的英文原题直译一个中文标题。挑选彼此有联系又有变化的画。"
                             "每幅展签直接跟参观者说一句话，邀请注意某处。示例口吻：先沿着码头找一找，谁还留在岸上？"
                             "下一幅换个视角，最后一幅留一个停顿。每幅都要有不同的具体物件，避免以“画面中出现”开头。"
                             "不要编故事或猜作者意图。id只能取自候选，互不重复。",prompt,360,schema=schema)
        plan=json.loads(raw)
        unique={p["id"] for p in plan["picks"]}
        if len(unique)==count and unique.issubset(ids) and all(re.search(r"[\u4e00-\u9fff]",p["caption"]) for p in plan["picks"]):
            if len(theme)<=18 or not re.search(r"[\u4e00-\u9fff]",plan["title"]):
                plan["title"]=theme[:50]
            return plan
    except (ValueError,KeyError,RuntimeError):
        pass
    return {}


def chinese_line(text):
    return isinstance(text,str) and len(re.findall(r"[\u4e00-\u9fff]",text))>=5 and "|" not in text


@lru_cache(maxsize=256)
def chinese_clue(oid):
    if oid in WORKS:
        return WORKS[oid]["alt"]
    if oid in VISUAL_NOTES:
        return VISUAL_NOTES[oid][1]
    work=get_work(oid)
    text=local_completion("把这条作品画面记录译成一句流畅、具体的中文，只输出中文译文。",work["alt"] or work["title"],90)
    return text.strip() if chinese_line(text) else "可以从《"+work["title"]+"》的画面开始观察。"


def write_wall(theme, ids, notes=None, opening="", title=""):
    if len(set(ids))!=len(ids):
        raise ValueError("展墙上有重复的作品。")
    items=[exhibit_card(get_work(oid)) for oid in ids]
    notes=notes or {}
    if not LOCAL_MODEL.is_file():
        raise ValueError("本机语言模型尚未安装，可以直接写下你自己的展览导语。")
    clues=[chinese_clue(w["id"]) for w in items]
    context="\n".join(f"第{i+1}幅的画面：{clue[:190]}。策展人留下的话：{notes.get(w['id'],'')[:120]}" for i,(w,clue) in enumerate(zip(items,clues)))
    keys=[f"work_{i+1}" for i in range(len(items))]
    schema={"type":"object","properties":{key:{"type":"string"} for key in keys},"required":keys}
    # Keep the visitor's first sentence in their own words when developing their idea.
    lead=re.split(r"(?<=[。！？!?])|\n",opening.strip(),maxsplit=1)[0].strip()
    raw=local_completion("你正陪一个朋友看展，接着策展人自己的话写。每个字段写一句面对观众的话。"
                         "第一句从眼前的一处具体细节说起；中间点出前后两画的变化；末句提出一个要看最后一幅画才能回答的问题。"
                         "直接写物件、人和变化，省略作品编号，别用‘第几幅’或‘画面中’。不重复开场，不虚构故事。"
                         "例如上一幅窗开着、下一幅窗关着，可以说：刚才能看见街上的人，到这里，你的目光还能穿过窗子吗？",
                         f"展名：{title or theme}\n主题：{theme}\n策展人自己的开场：{lead[:250]}\n参观次序和作品依据：\n{context}",85*len(items)+48,schema=schema)
    body=" ".join(f"{clue.rstrip('。！？')}。" for clue in clues)
    try:
        parts=json.loads(raw)
        lines=[parts[key].strip() for key in keys]
        if all(chinese_line(line) for line in lines) and len(set(lines))==len(lines):
            body="".join(line if line.endswith(("。","？","！")) else line+"。" for line in lines)
    except (ValueError, KeyError):
        pass
    if lead and not body.startswith(lead):
        return (lead+"\n"+body)[:1000].rstrip()
    return body[:1000]
