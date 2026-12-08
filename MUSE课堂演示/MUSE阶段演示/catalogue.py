import gzip
import json
import re
from functools import lru_cache
from pathlib import Path


DATA = Path(__file__).resolve().parent / "data"


@lru_cache(maxsize=1)
def collection():
    with gzip.open(DATA / "catalogue.json.gz", "rt", encoding="utf-8") as f:
        return sorted(json.load(f), key=lambda work: (work["title"].casefold(), work["id"]))


# 接入后可以用“窗”查到梅曲。这里查询 prepare-collection.mjs 做好的本地目录，按标题或作者匹配。
def search_collection(query):
    term = query.strip().casefold()
    identifier = re.fullmatch(r"(?:met_)?(\d+)", term)
    if identifier:
        key = "met_" + identifier.group(1)
        return key, [w for w in collection() if w["id"] == key]
    if term in ("窗", "窗户", "再找一幅有窗的画"):
        term = "window"
    if not term:
        return term, []
    return term, [w for w in collection() if term in w["title"].casefold() or term in w["artist"].casefold()]
