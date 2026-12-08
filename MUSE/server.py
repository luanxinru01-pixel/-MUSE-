"""MUSE local HTTP entry point. Run with the project's Python environment."""
import argparse
import json
import os
import re
import secrets
import sqlite3
from email import policy
from email.parser import BytesParser
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.util import find_spec
from urllib.parse import parse_qs, urlsplit
from typing import Annotated, Literal
# 从网页追一轮请求可从这里开始。作品页与展厅走 /api/museum/turn，专题导览走 /api/turn，小展拟案走 /api/studio/proposal。
from pydantic import BaseModel, Field, StringConstraints, ValidationError

from agent import GRAPH, LOCAL_MODEL, ROOT, TOOLS, WORKS, choices, cloud, new_visit
from curation import ANCHOR, READINGS, SIZES, audio_for, suggestion
from museum import Inquiry, browse, card, collection, get_work, guide, painting_image, reading_details, translated_summary
from framing import FRAMING, FramedWork, frame_reply
from exhibition import Proposal, WallText, exhibit_card, propose, write_wall
import rag
from model_guide import local_models, ollama_models

WEB = ROOT / "web"
from voice import SPEECH, recognize
STATIC = {"/": ("index.html","text/html; charset=utf-8"), "/style.css": ("style.css","text/css"),
          "/app.js": ("app.js","text/javascript"), "/studio.js": ("studio.js","text/javascript"),
          "/studio.css": ("studio.css","text/css"), "/recorder.js": ("recorder.js","text/javascript")}
for work in WORKS.values():
    STATIC[work["image"]] = (work["image"].lstrip("/"), "image/jpeg")
STATIC["/looking-dialogue.js"] = ("looking-dialogue.js", "text/javascript")
STATIC["/guide-settings.js"] = ("guide-settings.js", "text/javascript")
STATIC["/guide-settings.css"] = ("guide-settings.css", "text/css")
STATIC["/museum.js"] = ("museum.js", "text/javascript")
STATIC["/exhibition.js"] = ("exhibition.js", "text/javascript")
STATIC["/exhibition.css"] = ("exhibition.css", "text/css")
STATIC["/museum.css"] = ("museum.css", "text/css")
STATIC["/frame.js"] = ("frame.js", "text/javascript")
STATIC["/frame.css"] = ("frame.css", "text/css")
for path, mime in {"/room.js":"text/javascript", "/room-scene.js":"text/javascript", "/room.css":"text/css",
                   "/art/room-cover.jpg":"image/jpeg", "/vendor/three.module.min.js":"text/javascript",
                   "/vendor/three-LICENSE.txt":"text/plain"}.items():
    STATIC[path] = (path.lstrip("/"), mime)
for surface in ("color", "normal", "roughness"):
    asset = f"art/oak-{surface}.jpg"
    STATIC["/" + asset] = (asset, "image/jpeg")
speech_worker = ProcessPoolExecutor(max_workers=1, mp_context=get_context('spawn'))
Short = Annotated[str, StringConstraints(max_length=100)]
Text = Annotated[str, StringConstraints(max_length=6000)]


class Progress(BaseModel):
    started: bool
    interests: list[Short] = Field(default_factory=list, max_length=30)
    seen: list[Short] = Field(max_length=30)
    focus: Short
    offer: Short


class Note(BaseModel):
    work: Short
    text: Text


class SavedNote(Note):
    before: Text = ""
    detail: Short = ""


class Message(Note):
    role: Literal["user","assistant"]
    sources: list[Short] = Field(default_factory=list, max_length=3)
    clue: Text = ""
    tool: Short = ""
    target: Short = ""
    museum_id: Annotated[str, StringConstraints(pattern=r"^[0-9]{0,12}$")] = ""


class LookPoint(BaseModel):
    x: int = Field(ge=0,le=100)
    y: int = Field(ge=0,le=100)


class SavedLook(BaseModel):
    id: Annotated[str,StringConstraints(pattern=r"^[0-9]{1,10}$")]
    title: Text
    a: LookPoint | None = None
    b: LookPoint | None = None
    edited: bool = False
    remark: Text = ""
    answer: Text | None = None
    topic_key: Short | None = None
    anchor: Text | None = None
    lens: FramedWork | None = None


class Visit(BaseModel):
    current: Short
    works: dict[Short,Progress] = Field(max_length=3)
    back: list[tuple[Short,Short]] = Field(max_length=30)
    notes: list[SavedNote] = Field(max_length=80)
    looks: list[SavedLook] = Field(default_factory=list, max_length=80)
    frames: list[FramedWork] = Field(default_factory=list, max_length=60)
    questions: list[Note] = Field(default_factory=list, max_length=40)
    messages: list[Message] = Field(max_length=70)
    quiet: bool
    finished: bool


class Request(BaseModel):
    visit: Visit
    action: Short
    text: Annotated[str,StringConstraints(max_length=1000)] = ""
    value: Short = ""
    mode: Literal["local","cards","cloud"] = "local"
    model: Short = "gpt-4o-mini"
    key: str = Field(default="",max_length=800)


class CuratorIdea(BaseModel):
    intent: Annotated[str,StringConstraints(strip_whitespace=True,min_length=1,max_length=180)]


class ExhibitionVoice(BaseModel):
    scale: bool = False
    reading: Literal["threshold","hands","gaze","time"]
    ending: Annotated[str,StringConstraints(max_length=180)] = ""


def local_available():
    return LOCAL_MODEL.is_file() and find_spec("llama_cpp") is not None


def uploaded_file(content_type, raw):
    if not content_type.lower().startswith("multipart/form-data;") or any(c in content_type for c in "\r\n"):
        raise ValueError("请从上传入口选择本地文件。")
    header = content_type.encode("ascii")
    message = BytesParser(policy=policy.default).parsebytes(b"Content-Type: " + header + b"\r\n\r\n" + raw)
    if message.defects or not message.is_multipart():
        raise ValueError("文件上传不完整，请重新选择。")
    parts = list(message.iter_parts())
    if len(parts) != 1 or parts[0].get_param("name", header="content-disposition") != "file" or parts[0].is_multipart():
        raise ValueError("每次请求需包含一个文件。")
    part = parts[0]
    filename = part.get_filename()
    if not filename or part.get_content_disposition() != "form-data":
        raise ValueError("无法读取文件名，请重新选择。")
    return filename, part.get_payload(decode=True) or b""


def run_turn(data):
    req = Request.model_validate(data)
    v = req.visit.model_dump(mode="json")
    if v["current"] not in WORKS or v["works"].keys() != WORKS.keys():
        raise ValueError("观展记录中的作品无效。")
    for oid, topic in v["back"]:
        if oid not in WORKS or (topic.startswith("compare:") and topic[8:] not in choices(dict(current=oid))["compare"]):
            raise ValueError("记录中的线索无效。")
    if req.action not in {*TOOLS,"ask"} or (req.action=="ask" and not req.text.strip()):
        raise ValueError("请输入一个问题，或选择一条线索。")
    if req.mode=="local" and not local_available():
        raise ValueError("本地语言模型未安装，请在设置中选择馆藏导览。")
    token = None
    if req.mode=="cloud" and req.action=="ask":
        from openai import OpenAI
        key = req.key.strip() or os.getenv("OPENAI_API_KEY","").strip()
        if not key or not key.isascii() or any(c.isspace() for c in key):
            raise ValueError("请在设置中输入有效的 OpenAI Platform API Key。")
        if not re.fullmatch(r"[A-Za-z0-9._:-]{1,100}",req.model):
            raise ValueError("请输入有效的模型名称。")
        token = cloud.set(OpenAI(api_key=key,base_url="https://api.openai.com/v1",timeout=40,max_retries=0))
    try:
        result = GRAPH.invoke(dict(visit=v,action=req.action,text=req.text.strip(),value=req.value,
                                   mode=req.mode,model=req.model))
        return {key:result[key] for key in ("visit","reply","tool","clue","sources")}
    finally:
        if token is not None:
            cloud.get().close()
            cloud.reset(token)


class Handler(BaseHTTPRequestHandler):
    def send_body(self, status, content, mime):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length",str(len(content)))
        self.send_header("Cache-Control","no-store" if mime in {"audio/mp4","application/json; charset=utf-8"} else "no-cache")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Content-Security-Policy","default-src 'self'; img-src 'self' https://images.metmuseum.org; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(content)

    def output(self, data, status=200):
        self.send_body(status,json.dumps(data,ensure_ascii=False).encode(),"application/json; charset=utf-8")

    def allowed(self):
        port=self.server.server_port
        hosts={f"127.0.0.1:{port}",f"localhost:{port}"}
        host=self.headers.get("Host","")
        origin=self.headers.get("Origin")
        return host in hosts and (not origin or origin=="http://"+host)

    def do_GET(self):
        if not self.allowed():
            return self.output({"error":"仅限本机访问。"},403)
        path=urlsplit(self.path).path
        if path=="/api/library/documents":
            try:
                return self.output({"documents":rag.documents()})
            except (OSError, RuntimeError, sqlite3.Error):
                return self.output({"error":"未能读取本机资料库。请检查资料目录是否可访问。"},503)
        if path=="/api/guide/models":
            provider=parse_qs(urlsplit(self.path).query).get("provider",["local"])[0]
            if provider=="ollama":
                return self.output({"models":ollama_models()})
            if provider=="local":
                return self.output({"models":local_models() if find_spec("llama_cpp") else []})
            return self.output({"error":"此服务使用手动填写的模型名称。"},400)
        if path.startswith("/api/museum/"):
            args=parse_qs(urlsplit(self.path).query)
            def arg(name,default=""):
                return args.get(name,[default])[0]
            try:
                if path=="/api/museum/browse":
                    return self.output(browse(arg("q")[:250],int(arg("page","0")),arg("semantic")=="1"))
                if path=="/api/museum/random":
                    return self.output(card(get_work(secrets.choice(list(collection())))))
                w=get_work(arg("id"))
                if path=="/api/museum/card":
                    return self.output(exhibit_card(w))
                if path=="/api/museum/image":
                    return self.send_body(200,painting_image(w["id"]),"image/jpeg")
                if path=="/api/museum/work":
                    return self.output({**w,"intro":translated_summary(w["id"]),"details":reading_details(w["id"])})
            except (BrokenPipeError,ConnectionResetError):
                return
            except (ValueError,OSError,RuntimeError):
                return self.output({"error":"未能读取所选馆藏内容。请检查网络、索引或改用关键词检索。"},503)
        if path=="/api/health":
            return self.output({"app":"MUSE","local":local_available(),"voice":SPEECH.is_file()})
        if path=="/api/catalog":
            return self.output(dict(works=list(WORKS.values()),visit=new_visit(),local=local_available(),
                                    studio={"anchor":ANCHOR, "readings":READINGS, "sizes":SIZES},
                                    framing={oid: {"question": item["question"], "presets": item["presets"]} for oid,item in FRAMING.items()},
                                    speech=SPEECH.is_file(),env_key=bool(os.getenv("OPENAI_API_KEY"))))
        if path in STATIC:
            filename,mime=STATIC[path]
            return self.send_body(200,(WEB/filename).read_bytes(),mime)
        return self.output({"error":"找不到页面。"},404)

    def do_POST(self):
        if not self.allowed():
            return self.output({"error":"仅限本机发起请求。"},403)
        try:
            path=urlsplit(self.path).path
            if path=="/api/library/documents":
                size=int(self.headers.get("Content-Length","0"))
                if not 0<size<=rag.MAX_BYTES+16384:
                    return self.output({"error":"每份文件上限为 8 MB。"},413)
                filename,payload=uploaded_file(self.headers.get("Content-Type",""),self.rfile.read(size))
                document=rag.ingest(filename,payload)
                return self.output(document,200 if document.get("duplicate") else 201)
            if path not in {"/api/turn","/api/transcribe","/api/studio/suggest","/api/studio/audio","/api/studio/proposal","/api/studio/statement","/api/frame","/api/museum/turn"}:
                return self.output({"error":"找不到接口。"},404)
            size=int(self.headers.get("Content-Length","0"))
            if not 0<size<=(26000000 if path=="/api/transcribe" else 2500000):
                return self.output({"error":"请求过长或为空。"},413)
            raw=self.rfile.read(size)
            if path=="/api/studio/proposal":
                req=Proposal.model_validate_json(raw)
                return self.output(propose(req.theme,req.anchor,req.arrange,req.note))
            if path=="/api/studio/statement":
                req=WallText.model_validate_json(raw)
                return self.output({"text":write_wall(req.theme,req.works,req.notes,req.opening,req.title)})
            if path=="/api/museum/turn":
                return self.output(guide(Inquiry.model_validate_json(raw)))
            if path=="/api/frame":
                frame=FramedWork.model_validate_json(raw)
                if frame.work not in FRAMING: raise ValueError("这件作品可直接比较两处实际取景。")
                return self.output(frame_reply(frame, local_available()))
            if path=="/api/studio/suggest":
                if not local_available():
                    return self.output({"error":"本地模型未就绪，你仍可自行试挂。"},503)
                idea=CuratorIdea.model_validate_json(raw)
                return self.output({"reading":suggestion(idea.intent)})
            if path=="/api/studio/audio":
                exhibit=ExhibitionVoice.model_validate_json(raw)
                return self.send_body(200,audio_for(READINGS[exhibit.reading],exhibit.ending,exhibit.scale),"audio/mp4")
            data=speech_worker.submit(recognize, raw).result(timeout=90) if path=="/api/transcribe" else run_turn(json.loads(raw))
            return self.output(data)
        except ValidationError:
            return self.output({"error":"输入或记录格式有误，请检查输入长度。"},400)
        except (ValueError,UnicodeError) as exc:
            return self.output({"error":str(exc)[:250]},400)
        except (ConnectionResetError,BrokenPipeError):
            return
        except Exception as exc:
            code=getattr(exc,"status_code",None)
            msg={401:"OpenAI 未接受这个密钥，请检查 Platform API Key。",
                 429:"OpenAI 当前额度或速率受限，请检查平台账单或稍后再试。",
                 403:"当前账号无权访问所选模型。",404:"OpenAI 找不到所选模型。"}
            print("MUSE request failed:",type(exc).__name__, code, flush=True)
            return self.output({"error":msg.get(code,"当前处理失败。请重试，或在设置中切换为馆藏导览。")},502)

    def do_DELETE(self):
        if not self.allowed():
            return self.output({"error":"仅限本机发起请求。"},403)
        match=re.fullmatch(r"/api/library/documents/([a-zA-Z0-9_-]{1,128})",urlsplit(self.path).path)
        if not match:
            return self.output({"error":"找不到这份资料。"},404)
        try:
            deleted=rag.remove(match.group(1))
            return self.output({"deleted":True} if deleted else {"error":"资料已经移除。"},200 if deleted else 404)
        except (OSError, RuntimeError, sqlite3.Error):
            return self.output({"error":"未能从本机资料库移除文件。"},503)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--port",type=int,default=8520)
    args=parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1",args.port),Handler) as http:
        print(f"MUSE  http://127.0.0.1:{args.port}",flush=True)
        http.serve_forever()
