# 栾忻如 12250400068 物理智能创新设计LLM Agent #
# MUSE 如何把一次提问变成一次看画操作 

本说明对应随包源码。以利皮《窗边的双人肖像》（馆藏号 436896）为起点，可以跟踪同一幅画怎样进入导览、讲义检索、个人笔记和展厅。文件链接指向本包，表中的行号按提交版本标注。

## 课堂起点与网站界面

| 打开哪份代码 | 哪几行值得看 | 运行时有什么变化 |
| --- | --- | --- |
| [课堂原件](MUSE课堂演示/MUSE看画初版/课堂原件/simple_chatbot.py) | 第 7–9 行是 Azure 密钥输入，第 13 行是英文标题，第 16–20 行建立并显示消息记录 | 页面先呈现 Healthcare Chatbot 和一句问候。 |
| [单画改作](MUSE课堂演示/MUSE看画初版/simple_chatbot.py) | 第 7–12 行读入作品资料，第 14–19 行放入原画，第 26–29 行改写第一屏，第 38–55 行保留发问与消息历史，并调用本机 Qwen | 打开即可看利皮的画，读到一句可以追问的介绍。程序会把后续输入连同对话交给模型。首屏的介绍是预写文本，左栏的原画供观众观看。 |
| [逐行差异](MUSE课堂演示/MUSE看画初版/逐行改动.diff)与[界面对照](MUSE课堂演示/界面来源对照/) | 原件和单画版都有可以打开的完整文件及同尺寸首屏 | 单画版米白底色来自新增的 Streamlit 主题。可以逐项对照字体、侧栏、画和输入框。 |
| [阶段实验](MUSE课堂演示/MUSE阶段演示/) | [课堂文件工具](MUSE课堂演示/MUSE阶段演示/classroom_tools.py)与[讲义读取](MUSE课堂演示/MUSE阶段演示/lecture.py)演示先查原文再回答。[接入实验](MUSE课堂演示/MUSE阶段演示/prepare-collection.mjs)第 25 行直接调用上游 MetParser | 一份作品资料可以回答袖口上的字。要再找一幅画作比较，必须另外接入带作品编号的馆藏。 |
| [成品页面](MUSE/web/index.html)与[浏览器入口](MUSE/web/app.js) | index.html 定义馆藏、画旁对话、展墙和展厅，app.js 第 270 行初始化页面。不同页面由独立的 CSS 和 JS 负责 | 成品 UI 是另写的浏览器界面。12 月 1 日已有网站截图，12 月 3 日另从课堂脚本做了单画对照。两者能呈现方法与代码的关系，日期也说明了这次改作发生的顺序。 |

## 从观众动作读代码

| 观众动作 | 页面与请求 | 后端与数据 | 看得见的结果 |
| --- | --- | --- | --- |
| 理解整幅画 | [museum.js](MUSE/web/museum.js) 第 299 行 openLooking，请求作品详情与图像 | [museum.py](MUSE/museum.py) 第 33 行按编号合并馆藏与描述，第 159 行 translated_summary 决定开场内容 | 专题有预写开场。其他作品可以使用上游描述的本机译文、原文或资料缺失时的基本提示。 |
| 指出局部 | [museum.js](MUSE/web/museum.js) 第 102 行决定显示的局部。[frame.js](MUSE/web/frame.js) 第 111、117 行把拖框位置换成 0–100 的画面坐标 | [catalog.py](MUSE/catalog.py) 保存专题的图像区域。[museum.py](MUSE/museum.py) 第 62 行取局部标注。[framing.py](MUSE/framing.py) 第 51、58 行对有取景资料的作品比较裁切框和标注的重合程度 | 网页显示区域裁切。拖框也可以包含另一处细节。该取景回应功能只在预设范围内判读，有不同于手工标注的通用取景分支。 |
| 提问、质疑、返回 | [museum.js](MUSE/web/museum.js) 第 353 行的 askMuseum 或 [room.js](MUSE/web/room.js) 第 189 行的 askInRoom → /api/museum/turn | [museum.py](MUSE/museum.py) 第 172 行 Inquiry 定义作品、原问题、目的、焦点与对照作品，第 529 行 guide 分派问答 | 观众可以要求依据、质疑一句话，再回到原问题。专题中的“回到刚才”另有局部回退栈，见下文。 |
| 核实作品事实 | [guide-settings.js](MUSE/web/guide-settings.js) 第 129 行上传文件，第 19 行显示引用 | [rag.py](MUSE/rag.py) 第 224 行入库，第 329 行检索。[model_guide.py](MUSE/model_guide.py) 第 34 行取回摘录，第 169 行开始组织问题及来源 | 回答下方能展开文件名、所在页或段以及本轮摘录。馆方字段、上游 AI 描述、用户讲义分别标识，仍需核对内容。 |
| 寻找对照作品 | 馆藏页查“窗”，然后选另一幅作品。页面把另一幅的编号写入 compare_to | [museum.py](MUSE/museum.py) 第 94、107 行负责关键词和浏览，第 89 行是可选语义分支。按线索找对照也可调用 [exhibition.py](MUSE/exhibition.py) 的 propose | 285 条本地关键词命中里包括梅曲 437073。两件作品可以放在一起追问同一扇窗对人物起了什么作用。 |
| 保存发现、策展 | [museum.js](MUSE/web/museum.js) 第 463 行写笔记。[exhibition.js](MUSE/web/exhibition.js) 第 152 行发起找画，第 47 行换序 | [exhibition.py](MUSE/exhibition.py) 第 104、137 行找候选并可生成提案。[room.js](MUSE/web/room.js) 第 275 行读最终展墙，[room-scene.js](MUSE/web/room-scene.js) 第 7 行布置空间 | 笔记保留作品编号、观众原话和局部。展览由观众改画、改展签、调顺序，最后可带着同一个问题走进展厅。 |

## 一次可以复查的状态变化

我从提交包的全新参观状态出发，直接调用网页专题使用的 [server.run_turn](MUSE/server.py)（第 154 行），选择免密钥的 cards 模式。作品始终为 436896。下表取自返回对象的实际值。

| 输入 | 返回的 tool | 返回的 visit.works["436896"].focus | visit.back 中的局部，从旧到新 |
| --- | --- | --- | --- |
| “我想看她的袖口” | region | sleeve | overview |
| “我想看窗框” | region | window | overview，sleeve |
| 点击回到刚才 | back | sleeve | overview |

[route](MUSE/agent.py) 第 308 行先识别明确指令，再按模式考虑本机或云端工具选择。所选动作和目标必须在 choices 允许范围内。[execute](MUSE/agent.py) 第 347 行更新状态，必要时用 bookmark 保留原位置。第 480 行的 compose 整理答复与对话。[app.js](MUSE/web/app.js) 第 121 行发送请求，收到返回的 visit 后保存并重绘。这个例子里的袖口文字来自专题注释，三步均能在模型离线时运行。

普通作品页和展厅共用另一个入口。作品页提交最近的对话、当前和上次的局部、观众最早的问题以及本轮目的。要求依据时 purpose 是 evidence，提出异议时是 challenge，回到原问题时是 revisit。浏览器按回答返回的局部、引用和后续问题更新画旁线程。展厅还可带上展名和正在对照的作品。[作品请求](MUSE/web/museum.js) · [问题与回看控件](MUSE/web/looking-dialogue.js) · [展厅请求](MUSE/web/room.js) · [共用后端](MUSE/museum.py)

## 把课堂代码、状态和展墙对照到具体语句

**同一个输入框。** 原件第 23 行是 `if prompt := st.chat_input():`。单画改作第 38 行变成 `if prompt := st.chat_input("你想问画里的什么？", max_chars=600):`。输入组件延用下来，提示语让观众知道可以问眼前这幅画。继续往下读，第 45–47 行的 `base_url="http://127.0.0.1:8568/v1"` 说明客户端接的是运行在本机的 Qwen。[课堂原件](MUSE课堂演示/MUSE看画初版/课堂原件/simple_chatbot.py) · [单画改作](MUSE课堂演示/MUSE看画初版/simple_chatbot.py)

**“回到刚才”要恢复一个位置。** 第一次选中袖口时，以下函数将 `sleeve` 加入已看清单，设为焦点，并清除之前的待看建议。回退分支在第 425 行用 `oid,topic=v["back"].pop()` 取出上个书签，第 435 行把取出的局部重新写回状态。这使网页能重画同一处。[agent.py 第 68、425、435 行](MUSE/agent.py)

```python
def add_seen(p, key):
    if key not in p["seen"]:
        p["seen"].append(key)
    p["focus"], p["offer"] = key, ""
```

**上游作品怎样在页面上认出自己。** 下面两行分别位于读 JSONL 和读 CSV 的循环中。第一行去掉上游编号前缀，第二行按馆方编号取得同一幅画的描述。没有匹配描述的画仍保留标题、作者和年代。[museum.py 第 38、44 行](MUSE/museum.py)

```python
descriptions[row["artwork_id"].removeprefix("met_")]=row
d=descriptions.get(oid,{})
```

**展厅怎样按观众的顺序挂画。** 自建展厅取的是 `wall.items.map(w=>({...w}))`，每一项同时带着作品编号和当前展签。样例展取的是 `windowExhibit`。在展墙调换顺序后再次进入自建展厅，处理的仍是同一份展墙名单。[换序与保存](MUSE/web/exhibition.js) · [room.js 第 275–280 行](MUSE/web/room.js)

## 查馆藏与查自己的讲义

**馆藏。** 本包读取开放绘画清单的 5,279 个公有领域作品编号，其中 5,237 个能与上游编辑后的画面描述配对，五件作品有可直接选择的局部标注。阶段实验使用外部仓库的 MetParser。成品的 museum.collection 自行读取同一份 CSV 与 JSONL。例如关键词“窗”在本地被转成 window，标题、作者、标签和描述参与评分。运行 keyword_ids("窗") 返回 285 个编号。这个数字专指本包本地关键词函数，配套服务还可提供另一组结果。[接入代码](MUSE课堂演示/MUSE阶段演示/prepare-collection.mjs) · [馆藏函数](MUSE/museum.py) · [上游仓库](https://github.com/derekphilipau/museum-semantic-search)

**配套服务。** 主站在 8520 提供本地 HTTP 接口。需要扩大检索时，museum_api 或专题里的 companion 请求 8530 上的 /api/search。该 Next.js 服务可查询 9220 上的 Elasticsearch。普通浏览可直接用随包清单，语义选项需另建对应的 OpenAI 向量索引。查询的模型是 text-embedding-3-small，适配器要求 768 维。上游工程也提供 MCP 服务端，MUSE 此处使用 REST。[专题对照检索](MUSE/collection_search.py) · [配套 API](museum-semantic-search/app/api/search/route.ts) · [OpenAI 向量适配](museum-semantic-search/lib/embeddings/openai-server.ts)

**自己的讲义。** 用户在设置中打开资料库、上传文件。入库会按文本段或 PDF 页保留位置，把原文、文件名和索引写入本机 .cache/rag/library.sqlite3。FTS5 使用 BM25 排序，MUSE 再综合词项覆盖。导览最终取最多四个不同摘录，给它们编号 D1、D2 等，并把摘录与馆藏字段分开提供给文字模型。查看引文时，前端展示本轮提供给模型的原文片段。切换到馆藏读图模式会显示该模式未检索个人资料。[上传与引用](MUSE/web/guide-settings.js) · [入库与检索](MUSE/rag.py) · [回答依据](MUSE/model_guide.py)

**读一次结果。** 随包的《窗边肖像讲义》导入后有四段。问“两枚胸针分别戴在哪里？”会命中第 2 段，里面直接写到“一枚别在头饰上，另一枚别在肩头”。问修复费用会误命中谈袖口的第 3 段。把“袖口”改说“胳膊末端”，当前检索有时完全没有结果。报告第 12 页保留了七次提问的实际排名，以及两种本机 Qwen 对费用问题的回答差异。[讲义原文](MUSE课堂演示/窗边肖像讲义.txt) · [完整结果和来源](MUSE/源码与下载地址.md)

## 外部模型与展厅的分工

| 模块 | 外部资源 | MUSE 接了哪一段，决定权在哪里 |
| --- | --- | --- |
| 单画与作品问答 | 单画使用 OpenAI Python SDK 调用本机 Qwen。成品文字问答可选 Qwen、Ollama、OpenAI、DeepSeek。 | 作品页和展厅共用导览设置。本机服务须有已安装的模型，云端须配置该服务的有效密钥。普通文字问答读作品记录，馆藏读图另有入口。本次提交未复测云端问答或馆藏向量检索成功。 |
| 候选与展墙 | 馆藏作品来自 Museum Semantic Search 的数据。本机 Qwen 可给展墙拟顺序和展签。 | propose 按标题、标签和描述找候选。arrange_wall 仅接受候选内、互不重复的编号。无模型草案时前端可根据候选形成可编辑草案。只匹配部分线索时列出候选，交给观众逐件挑选。观众也可直接加入正在看的画。 |
| 展厅与展签 | Three.js r160 绘制三维空间，Poly Haven 的 Wood Floor 提供材质。Museo.Chat 是参观方式的设计参考。 | 自建展厅读取 wall.items 的最终顺序。示例展《窗的两边》有独立预设名单。作品列表与空间中的画使用同一编号，点画后可打开同一个导览接口。预设双画模块另有四种读法和 macOS 语音展签。 |
| 语音、笔记与导出 | 普通话语音由本地 Whisper 转写。网站亦可调用浏览器朗读，预设展签音频另用 macOS 系统语音。 | 浏览器录音后把 WAV 发到 /api/transcribe，文字可在发送提问前修改。个人笔记和展墙在 localStorage，展厅对话在当前标签的 sessionStorage。导出 HTML 按最终顺序保存作品、说明和可用图像。 |

[导览设置](MUSE/web/guide-settings.js) · [模型选择与调用](MUSE/model_guide.py) · [草案和展签](MUSE/exhibition.py) · [展墙编辑与导出](MUSE/web/exhibition.js) · [展厅对话](MUSE/web/room.js) · [资源下载与许可](MUSE/源码与下载地址.md)

## 源文件导航

| 位置 | 从哪里开始读 |
| --- | --- |
| [server.py](MUSE/server.py)、[agent.py](MUSE/agent.py)、[catalog.py](MUSE/catalog.py) | HTTP 请求校验与分派、专题状态图、三件专题作品的手工资料与局部坐标。 |
| [museum.py](MUSE/museum.py)、[collection_search.py](MUSE/collection_search.py) | 全部馆藏的读取、找画、作品问答、双画对照，以及专题调用配套检索服务的入口。 |
| [rag.py](MUSE/rag.py)、[model_guide.py](MUSE/model_guide.py) | 用户文件解析和全文索引、模型选择、提示词、证据编号与可回显的摘录。 |
| [framing.py](MUSE/framing.py)、[exhibition.py](MUSE/exhibition.py)、[curation.py](MUSE/curation.py)、[voice.py](MUSE/voice.py) | 取景框覆盖计算、动态展墙、预设双画试挂与语音展签、录音转文字。 |
| [index.html](MUSE/web/index.html)、[app.js](MUSE/web/app.js)、[museum.js](MUSE/web/museum.js)、[looking-dialogue.js](MUSE/web/looking-dialogue.js) | 浏览器页面结构、专题入口与状态保存、馆藏和看画页、原问题及回看控件。 |
| [guide-settings.js](MUSE/web/guide-settings.js)、[frame.js](MUSE/web/frame.js)、[recorder.js](MUSE/web/recorder.js) | 模型与资料设置、画面取景、浏览器录音采样。 |
| [exhibition.js](MUSE/web/exhibition.js)、[room.js](MUSE/web/room.js)、[room-scene.js](MUSE/web/room-scene.js)、[studio.js](MUSE/web/studio.js) | 展墙与导出、画旁问答和展览会话、三维相机与挂画、预设双画工作区。 |
| [样式与图像](MUSE/web/)、[项目依赖](MUSE/requirements.txt)、[模型与许可证](MUSE/models/)、[运行说明](MUSE/使用说明.txt) | 页面样式和静态素材、依赖、模型及来源、安装与启动。 |
| [阶段演示](MUSE课堂演示/MUSE阶段演示/)、[配套馆藏工程](museum-semantic-search/)、[来源清单](MUSE/源码与下载地址.md) | 阶段实验可独立阅读。配套工程保留上游代码与数据，以及本地 OpenAI 适配。目录名参与主网站的相对路径解析。 |

**在新电脑上复查时。** 源码包不含大模型权重。从纯源码运行，专题的袖口、窗框和回退三步能完成，讲义也能入库和检索。普通作品页在默认导览追问“馆方有什么依据？”时会调用本机 Qwen，没有安装权重会返回缺少模型文件的错误。普通作品介绍需要翻译时也会经过同一加载函数。在同一份源码中加载已有的 Qwen2.5-3B 权重后，用同一问题重试，程序回答了馆方关于婚约的推测，并返回一组作品依据。需要做开放式本机问答时，按运行说明把 Qwen 权重放入 MUSE/models 后再启动。

本项目在 AI 编程工具辅助下实现和调试。本次复核覆盖本地数据、免密钥专题状态与讲义检索。实体触觉定位和面向视障观众的可用性评价仍是后续研究。
