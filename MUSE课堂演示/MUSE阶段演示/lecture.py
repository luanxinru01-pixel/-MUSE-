import json
import re
import subprocess
from pathlib import Path

import streamlit as st

from classroom_tools import search_my_file


ROOT = Path(__file__).resolve().parent
MUSE = ROOT.parent / "MUSE"
if not (MUSE / "server.py").is_file():
    MUSE = ROOT.parent.parent / "MUSE"
DEFAULT_LECTURE = ROOT / "data" / "窗边肖像讲义.txt"
BROOCH = "两枚胸针分别戴在哪里？"
FIND_WINDOW = "再找一幅有窗的画"
TOPICS = ("胸针", "袖口", "忠诚", "婚约", "头饰", "肩头", "窗边", "策展人")


def looks_for_another_work(question):
    return any(word in question for word in ("再找", "另找", "另一幅", "再来一幅", "其他作品", "别的画"))


def answer_from_lecture(question, keywords):
    if looks_for_another_work(question):
        return {"text": "目前只能查这份讲义。要再找一幅有窗的画，还需要一份包含其他作品的馆藏清单。", "mode": "当前资料范围"}
    terms = keywords.strip() or " ".join(word for word in TOPICS if word in question)
    terms = terms or question.strip(" ？?。！!")
    raw = search_my_file(terms)
    if not raw.startswith(f"文件 {st.session_state.file_name} 里找到的段落：\n"):
        return {"text": "讲义里找不到这个关键词。可以试试讲义中的原词，或上传另一份资料。",
                "mode": "课堂文件检索", "raw": raw, "terms": terms}
    passage = raw.split("\n", 1)[1]
    sentences = [p.strip() for p in re.split(r"(?<=[。！？])|\n", passage) if p.strip()][:48]
    model = MUSE / "models/qwen2.5-3b-instruct-q4_k_m.gguf"
    python = MUSE / ".venv/bin/python"
    if model.is_file() and python.is_file():
        try:
            reply = subprocess.run(
                [str(python), str(ROOT / "select_passage.py"), str(model)],
                input=json.dumps({"question": question, "sentences": sentences}, ensure_ascii=False),
                capture_output=True, text=True, check=True, timeout=65,
            )
            indices = json.loads(reply.stdout)
            if (isinstance(indices, list) and 1 <= len(indices) <= 3
                    and all(type(i) is int and 1 <= i <= len(sentences) for i in indices)):
                selected = " ".join(sentences[i - 1] for i in sorted(set(indices)))
                return {"text": selected, "mode": "本机 Qwen 从命中段落中选出的原句", "terms": terms, "raw": raw}
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
    return {"text": passage, "mode": "课堂文件检索 · 原文摘录", "terms": terms, "raw": raw}
