import hashlib

import streamlit as st

from catalogue import DATA, collection, search_collection
from classroom_original import next_state as original_next
from classroom_revision import next_state as revision_next
from classroom_tools import read_uploaded_file
from lecture import BROOCH, DEFAULT_LECTURE, FIND_WINDOW, MUSE, answer_from_lecture


st.set_page_config(page_title="MUSE · 从课堂到馆藏", page_icon="🖼️", layout="centered")
STAGES = {"course": "课堂原作业", "lecture": "讲义问答", "catalogue": "接入馆藏"}
initial = st.query_params.get("stage", "course")
initial = initial if initial in STAGES else "course"
stage = st.radio("切换课堂实验", list(STAGES), index=list(STAGES).index(initial),
                 format_func=STAGES.get, horizontal=True, key="stage_choice")
if stage != initial:
    st.query_params["stage"] = stage


def course_demo():
    st.title("给完建议，对话怎么继续？")
    st.caption("状态转移实验  /  体重管理机器人")
    st.write("课堂程序会依次收集信息，再给出建议。下面用两个版本各自保存的状态表和函数，运行同一次转移。")
    st.code('next_state("ProvideAdvice")', language="python")
    if st.button("运行两个版本", type="primary"):
        st.session_state.course_ran = True
    if st.session_state.get("course_ran"):
        a, b = st.columns(2)
        a.subheader("课程示例")
        a.code(original_next("ProvideAdvice"), language=None)
        a.write("进入通用兜底状态。")
        b.subheader("体重管理练习")
        b.code(revision_next("ProvideAdvice"), language=None)
        b.write("进入专门处理追问的状态。")
        st.caption("两份源码均保留了 CollectGoalWeight → ProvideAdvice。")


def lecture_demo():
    st.title("从一份讲义开始")
    st.caption("课堂复现  /  利皮《窗边的双人肖像》")
    with st.expander("讲义与检索设置"):
        uploaded = st.file_uploader("换一份讲义", type=["txt", "md", "pdf"])
        keywords = st.text_input("指定检索词（可选）", placeholder="例如 胸针")
    try:
        if uploaded is None:
            filename, content = DEFAULT_LECTURE.name, DEFAULT_LECTURE.read_text(encoding="utf-8")
        else:
            uploaded.seek(0)
            filename, content = uploaded.name, read_uploaded_file(uploaded)
    except Exception as exc:
        st.error(f"这份文件读取失败。可以换一份有文字的 PDF 或 UTF-8 文本。错误类型 {type(exc).__name__}")
        return
    signature = (filename, hashlib.sha256(content.encode("utf-8")).hexdigest())
    if st.session_state.get("lecture_signature") != signature:
        st.session_state.update(lecture_signature=signature, lecture_messages=[])
    st.session_state.update(file_name=filename, file_text=content)
    if not content.strip():
        st.info("这份文件没有可检索的文字。请上传文本或带文字层的 PDF。")
        return
    st.write(f"当前资料为《{filename.rsplit('.', 1)[0]}》。")
    a, b = st.columns(2)
    example = a.button(BROOCH, use_container_width=True)
    next_work = b.button(FIND_WINDOW, use_container_width=True)
    typed = st.chat_input("你想问这份讲义什么？")
    question = BROOCH if example else FIND_WINDOW if next_work else typed
    if question and question.strip():
        with st.spinner("正在查找讲义原文…"):
            reply = answer_from_lecture(question.strip(), keywords)
        st.session_state.lecture_messages.append((question.strip(), reply))
    for ask, answer in st.session_state.lecture_messages:
        with st.chat_message("user"):
            st.write(ask)
        with st.chat_message("assistant"):
            st.write(answer["text"])
            st.caption(answer["mode"])
            if "raw" in answer:
                with st.expander("查看课堂函数的返回值"):
                    st.code(f"search_my_file({answer['terms']!r})", language="python")
                    st.text(answer["raw"])


def catalogue_demo():
    st.title("给导览接上馆藏")
    st.caption(f"课堂复现  /  Museum Semantic Search  /  {len(collection()):,} 件公开绘画")
    if st.button(FIND_WINDOW, type="primary"):
        st.session_state.catalogue_input = FIND_WINDOW
        st.session_state.catalogue_query = FIND_WINDOW
    with st.form("catalogue_search"):
        query = st.text_input("搜题名、作者或作品编号", key="catalogue_input", placeholder="例如 window、Metsu 或 437073")
        submit = st.form_submit_button("查找作品")
    if submit:
        st.session_state.catalogue_query = query.strip()
    active = st.session_state.get("catalogue_query", "")
    if not active:
        return
    term, hits = search_collection(active)
    if not hits:
        st.info(f"没有与「{term}」匹配的作品。可以换英文题名、作者姓氏或数字编号。")
        return
    st.subheader(f"「{term}」找到 {len(hits)} 件作品")
    per_page = 25
    if len(hits) > per_page:
        pages = (len(hits) + per_page - 1) // per_page
        current = st.selectbox("结果页", range(1, pages + 1), key=f"page_{term}")
        hits = hits[(current - 1) * per_page : current * per_page]
    chosen = st.selectbox("选择一件作品", hits, format_func=lambda w: w["title"], key=f"work_{term}")
    oid = chosen["id"].removeprefix("met_")
    photo = DATA / f"{oid}.jpg"
    text_col, image_col = st.columns([1.5, 1])
    with text_col:
        st.markdown(f"**{chosen['title']}**")
        st.write(" · ".join(x for x in (chosen["artist"], chosen["date"]) if x))
        st.write(chosen["medium"])
        st.caption(f"馆藏编号　{chosen['id']}")
        st.link_button("打开大都会博物馆原始记录", chosen["source"])
    with image_col:
        if photo.is_file():
            st.image(str(photo), width="stretch")
    if chosen.get("description"):
        with st.expander("查看仓库附带的 AI 图像描述（英文）"):
            st.write(chosen["description"])
    if (MUSE / "启动MUSE.command").is_file():
        st.link_button("在本机 MUSE 里继续看这幅画", f"http://127.0.0.1:8520/#look/{oid}")
        st.caption("这个入口使用单独运行的 MUSE 完整版。")


if stage == "course":
    course_demo()
elif stage == "lecture":
    lecture_demo()
else:
    catalogue_demo()
