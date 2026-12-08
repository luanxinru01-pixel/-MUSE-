"""课堂原例 LLMtools-main/tool_chatbot.py 中的两个函数，保留原函数体。"""
import unicodedata
# 课堂下载源 https://github.com/PearlLHF/LLMtools 。下面两段函数取自该项目的 tool_chatbot.py，演示入口在本目录 lecture.py。
import streamlit as st


def read_uploaded_file(uploaded_file):
    if uploaded_file.name.lower().endswith(".pdf"):
        from pypdf import PdfReader
        text = "\n".join(page.extract_text() or "" for page in PdfReader(uploaded_file).pages)
    else:
        text = uploaded_file.getvalue().decode("utf-8", errors="ignore")
    # PDF 里的"用""工"等字有时会读成长得一样的偏旁符号（⽤⼯），换回普通汉字，关键词才搜得到
    return unicodedata.normalize("NFKC", text)


def search_my_file(keywords):
    name = st.session_state.get("file_name", "")
    text = st.session_state.get("file_text", "")
    paragraphs = [line.strip() for line in text.split("\n") if line.strip()]
    found = [p for p in paragraphs if any(word in p for word in keywords.split())]
    if found:
        return f"文件 {name} 里找到的段落：\n" + "\n".join(found[:20])
    return f"文件 {name} 里没有找到这些关键词。文件开头的内容：\n" + text[:3000]
