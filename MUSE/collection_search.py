"""Find one comparable work in the visitor's local Met catalogue."""
import json
import re
from urllib.error import URLError
from urllib.request import ProxyHandler, Request, build_opener


SEARCHES = {
    "window": ("figures at a window", (r"window|casement", r"girl|woman|women|man|boy|figure"), "先看窗框。这一次，它隔开的是哪两边？"),
    "sleeve": ("embroidered sleeve portrait", (r"sleeve|cuff", r"embroider|brocade|ornament|pattern"), "先看衣袖。你最先注意到的是衣服的纹样，还是穿衣服的人？"),
    "shield": ("betrothal portrait", (r"betroth|engagement|fianc",), "同样从订婚这条线索出发。两个人在这幅画里各占了什么位置？也可以留意谁没有出现。"),
}

# 专题里的“沿这条线索找另一幅”调用本机 Museum Semantic Search 的关键词接口。返回的馆方编号可以打开对应作品。
def companion(lens):
    query, required, invitation = SEARCHES[lens]
    body = {"query": query, "options": {"keyword": True, "models": {}, "hybrid": False, "includeDescriptions": True},
            "filters": {"isPublicDomain": True}, "size": 20}
    request = Request("http://127.0.0.1:8530/api/search", json.dumps(body).encode(),
                      {"Content-Type": "application/json"})
    try:
        with build_opener(ProxyHandler({})).open(request, timeout=5) as response:
            hits = json.load(response)["keyword"]["hits"]
    except (OSError, URLError, ValueError, KeyError, TypeError):
        return "本机馆藏检索暂时连不上。你可以打开馆藏检索的启动器再试，或点“比较作品”看本展厅的另一幅画。", ""
    for hit in hits:
        work = hit["_source"]
        oid = str(work.get("collectionId", ""))
        if oid == "436896" or not re.fullmatch(r"[0-9]+", oid):
            continue
        evidence = work["title"] + " " + (work.get("visual_description") or {}).get("alt_text", "")
        if all(re.search(pattern, evidence, re.I) for pattern in required):
            return f"我在馆藏里找到了《{work['title']}》。{invitation}", oid
    return "这次找到的作品资料里缺少这条线索。你可以换一个局部，再找一幅对照。", ""
