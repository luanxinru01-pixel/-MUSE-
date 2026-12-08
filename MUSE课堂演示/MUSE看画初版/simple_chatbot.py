from pathlib import Path
# 课堂原件来自 https://github.com/assemzh/COMP4461-chatbot ，对照文件在本目录的「课堂原件/simple_chatbot.py」。
import streamlit as st
from openai import APIError, OpenAI
# 为了讲这幅画，把一份馆方资料放进提示词。左栏显示原画，发给本机模型的是作品文字和对话。
st.set_page_config(page_title="看画 · 窗边的双人肖像")
art_dir = Path(__file__).resolve().parent / "作品"
work_card = (art_dir / "作品资料.txt").read_text(encoding="utf-8")
system_message = (
    "你是美术馆里的中文导览，正在和同一位观众聊天。有两种信息：作品资料，以及下面的聊天记录。"
    "关于画的事实用资料回答，关于观众先前的说法要按他们的聊天原话回答。"
    "先直接回答最新问题，再酌情补一句根据。对于馆方的推测，保留不确定性。\n\n作品资料：\n" + work_card
)
with st.sidebar:
    st.image(str(art_dir / "436896.jpg"), width="stretch")
    st.caption("弗拉·菲利波·利皮，约 1440 年。木板蛋彩。")
    st.link_button("大都会艺术博物馆作品页", "https://www.metmuseum.org/art/collection/search/436896")
    with st.expander("导览使用的作品资料"):
        st.text(work_card)

model_name = "muse-course-qwen-3b"
# 课堂原件第 13 行显示 Healthcare Chatbot，这里改成当前作品名。
st.title("窗边的双人肖像")

# 保留课堂的会话记录。第一条消息放作品资料，第二条是预先写好的整画介绍，让观众有话可接。
if "messages" not in st.session_state:
    st.session_state["messages"] = [
        {"role": "system", "content": system_message},
        {"role": "assistant", "content": "女子站在屋里，男子从左边的小窗探身。两个人离得很近，中间却隔着一道窗框。馆方推测，这幅画可能纪念了一次订婚。你想先聊他们的关系，还是刚才吸引你目光的某个细节？"},
    ]

for msg in st.session_state.messages:
    if msg["role"] == "system":
        continue
    st.chat_message(msg["role"]).write(msg["content"])

# 沿用课堂的对话循环。观众追问时，上一次的问题与回答也会交给模型。
if prompt := st.chat_input("你想问画里的什么？", max_chars=600):
    st.session_state.messages.append(
        {"role": "user", "content": prompt}
    )
    st.chat_message("user").write(prompt)

    # 原件在这里连接学校 Azure。改作使用 OpenAI 的 Python 客户端，把请求送到本机 8568 端口运行的 Qwen。
    client = OpenAI(
        base_url="http://127.0.0.1:8568/v1",
        api_key="local",
        timeout=120,
        max_retries=0,
    )
    try:
        with st.spinner("正在读画…"):
            response = client.chat.completions.create(
                model=model_name,
                messages=st.session_state.messages
            )
    except APIError:
        st.session_state.messages.pop()
        st.error("本机模型未能回答。可重新双击「启动看画初版.command」，再发送刚才的问题。")
        st.stop()

    msg = response.choices[0].message.content
    st.session_state.messages.append({"role": "assistant", "content": msg})
    st.chat_message("assistant").write(msg)
