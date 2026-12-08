"""Private, on-device passage retrieval for visitor-supplied reading material."""
import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from contextlib import contextmanager

MAX_BYTES = 8 * 1024 * 1024
MAX_CHARS = 1_000_000
MAX_PAGES = 400
MAX_CHUNKS = 6000
CHUNK_LENGTH = 650
ZH = r"\u3400-\u9fff"
WORD = re.compile(f"[{ZH}]+|[a-z0-9]+", re.I)
# Split at conversational and collection boilerplate before forming Chinese
# bigrams. Otherwise "这幅画" or "告诉我" alone can retrieve arbitrary passages.
FILLER = re.compile("|".join(sorted("""
这两幅画 这两件作品 这幅作品 这件作品 这幅画 这张画 那幅画 这两幅 这幅 这张 这件
画面中 画面上 画面里 画里 画中 画作 画面 作品 资料库 我的资料 导入的 文档 资料 馆藏
美术馆 博物馆 告诉我 请帮我 帮我 我想知道 我想了解 我觉得 在这里 请问 是什么 有什么 什么
为什么 怎么样 怎么 如何 能不能 能否 有没有 有哪些 哪些 有关 相关 能说明 能证明
是不是 是否 请解释 可以解释 看得出来 看出来 看得出 提到了 提到 关于 原先的问题
这个 那个 这里 那里 看看 再看一下 说的是 你刚才 觉得 具体 请问 能告诉 证据 根据
可以证明 可以说明 可以支持 可以 能说明 证明 说明 提供 哪一处 哪一个 给我 解读 解释
怎么说 怎么写 如何理解 怎么理解 观众 馆方 导览 原文 呢
作者 艺术家 展览 绘画 艺术 时代背景 历史背景 一幅 这份 文件里 文件中 这份文件
""".split(), key=len, reverse=True)))
STOP_EN = set("""the a an this that these those of to for from in on with by and or but my your me i it is are was were do does did can could what why who how which tell show please about painting paintings artwork artworks picture image work works museum collection source sources document documents evidence artist explain us we as at be has have had not does say says they his her was there more much meaning interpretation""".split())
SINGLE_ZH = set("信窗书树手船马花鸟猫狗伞帽床镜帆船灯琴海雪月桥雨竹鹤鹊")

# 本地 RAG 借用课堂“先查资料，再带出处回答”的方法。个人讲义用 Python 自带的 sqlite3 访问 SQLite FTS5。实现说明 https://www.sqlite.org/fts5.html
@contextmanager
def _database():
    folder = Path(os.environ.get("MUSE_RAG_DIR") or Path(__file__).parent / ".cache" / "rag")
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    conn = sqlite3.connect(folder / "library.sqlite3", timeout=12)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA foreign_keys=ON")
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS documents (
                id TEXT PRIMARY KEY, filename TEXT NOT NULL, chunks INTEGER NOT NULL,
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );
            CREATE TABLE IF NOT EXISTS passages (
                id INTEGER PRIMARY KEY, doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                ordinal INTEGER NOT NULL, locator TEXT NOT NULL, page INTEGER, text TEXT NOT NULL,
                UNIQUE(doc_id, ordinal)
            );
            CREATE VIRTUAL TABLE IF NOT EXISTS passage_terms USING fts5(words);
        """)
        with conn:
            yield conn
    finally:
        conn.close()


def _tokens(text):
    clean = FILLER.sub(" ", unicodedata.normalize("NFKC", text).casefold())
    words = []
    for part in WORD.findall(clean):
        if re.match(f"[{ZH}]", part):
            # Common grammatical particles should not bridge two noun phrases.
            for phrase in re.split("[的了和与是吗呢呀吧在我你它他她着]", part):
                words.extend(phrase[i:i+2] for i in range(len(phrase)-1))
                words.extend(phrase[i:i+3] for i in range(len(phrase)-2))
                words.extend(c for c in phrase if c in SINGLE_ZH)
        elif len(part) > 1 and part not in STOP_EN:
            words.append(part)
    return words


def _pdf_pages(data):
    # This worker parses uploaded PDFs out of process. No scripts, actions,
    # file attachments or external links are executed or resolved.
    from pypdf import PdfReader, overwrite_configuration
    ceiling = 16 * 1024**2
    overwrite_configuration(maximum_declared_stream_length=ceiling,
                            zlib_maximum_output_length=ceiling,
                            lzw_maximum_output_length=ceiling,
                            run_length_maximum_output_length=ceiling,
                            page_tree_maximum_page_entries=MAX_PAGES + 1)
    reader = PdfReader(io.BytesIO(data), strict=False)
    if reader.is_encrypted:
        raise ValueError("请先解除 PDF 密码保护，再导入。")
    if len(reader.pages) > MAX_PAGES:
        raise ValueError(f"单份 PDF 最多支持 {MAX_PAGES} 页，请拆分后导入。")
    total, result = 0, []
    for page in reader.pages:
        value = page.extract_text() or ""
        total += len(value)
        if total > MAX_CHARS:
            raise ValueError("PDF 文字过长，请按章节拆成几个文件。")
        result.append(value)
    return result


def _pdf_worker():
    import logging
    logging.disable(logging.CRITICAL)
    try:
        import resource
        resource.setrlimit(resource.RLIMIT_CPU, (15, 18))
        if sys.platform.startswith("linux"):
            resource.setrlimit(resource.RLIMIT_AS, (700 * 1024**2, 700 * 1024**2))
        result = {"pages": _pdf_pages(sys.stdin.buffer.read(MAX_BYTES+1))}
    except ValueError as exc:
        message = str(exc)
        result = {"error": message if message.startswith(("请先", "单份", "PDF 文字")) else "无法解析 PDF。请确认文件可以打开。"}
    except Exception:
        result = {"error": "无法解析 PDF。请确认文件完整且带有文字层。"}
    print(json.dumps(result, ensure_ascii=True))


def _read_pdf(data):
    if b"%PDF-" not in data[:1024]:
        raise ValueError("该文件缺少 PDF 文件头，请确认文件格式。")
    try:
        parsed = subprocess.run([sys.executable, "-I", str(Path(__file__).resolve()), "--pdf"],
                                input=data, capture_output=True, timeout=22)
        if parsed.returncode:
            raise ValueError("PDF 过于复杂，未能完成提取。请尝试导出文字版或拆分页数。")
        result = json.loads(parsed.stdout)
    except (subprocess.TimeoutExpired, json.JSONDecodeError) as exc:
        raise ValueError("PDF 提取未完成，请尝试导出文字版或拆分页数。") from exc
    if "error" in result:
        raise ValueError(result["error"])
    return result["pages"]


def _read_docx(data):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            member = archive.getinfo("word/document.xml")
            if member.file_size > 12 * 1024**2:
                raise ValueError("这份 Word 文档太长，请按章节拆分后导入。")
            xml = archive.read(member)
        if re.search(br"<!\s*(?:DOCTYPE|ENTITY)", xml, re.I) or len(xml) > 12 * 1024**2:
            raise ValueError("无法导入此 Word 结构，请另存为普通 DOCX 或 TXT。")
        root = ET.fromstring(xml)
        ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        paragraphs = ["".join(node.text or "" for node in p.iter(ns + "t"))
                      for p in root.iter(ns + "p")]
        return "\n\n".join(paragraphs)
    except (KeyError, zipfile.BadZipFile, ET.ParseError, RuntimeError, NotImplementedError) as exc:
        raise ValueError("无法读取 DOCX，请另存为普通 Word 文档或 TXT 后再试。") from exc


def _decode(data):
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        encodings = ["utf-16"]
    else:
        if b"\0" in data:
            raise ValueError("该文件看起来不是纯文本，请另存为 UTF-8。")
        encodings = ["utf-8-sig", "gb18030"]
    for encoding in encodings:
        try:
            return data.decode(encoding)
        except UnicodeError:
            continue
    raise ValueError("无法识别文本编码，请另存为 UTF-8。")


def _pieces(paragraph):
    rest = paragraph
    while len(rest) > CHUNK_LENGTH:
        tail = rest[CHUNK_LENGTH//2:CHUNK_LENGTH]
        endings = list(re.finditer(r"[。！？.!?](?:\s|$)?|\s", tail))
        end = CHUNK_LENGTH//2 + endings[-1].end() if endings else CHUNK_LENGTH
        yield rest[:end].strip()
        # A small overlap keeps a concept crossing a passage boundary findable.
        rest = rest[end-48:].lstrip()
    if rest.strip():
        yield rest.strip()


def _chunks(ext, data):
    if ext == ".pdf":
        pages = _read_pdf(data)
    else:
        pages = [_read_docx(data) if ext == ".docx" else _decode(data)]
    if sum(map(len, pages)) > MAX_CHARS:
        raise ValueError("单份资料最多支持 100 万字，请按章节拆分后导入。")
    chunks = []
    for index, value in enumerate(pages, 1):
        value = value.replace("\r\n", "\n").replace("\r", "\n").replace("\0", "")
        paragraphs = [p.strip() for p in re.split(r"\n\s*\n", value) if p.strip()]
        for number, paragraph in enumerate(paragraphs, 1):
            paragraph = re.sub(r"(?<=[\u3400-\u9fff])\s*\n\s*(?=[\u3400-\u9fff])", "", paragraph)
            if ext == ".pdf":
                paragraph = " ".join(paragraph.split())
            if not re.search(r"\w", paragraph):
                continue
            parts = list(_pieces(paragraph))
            for part, content in enumerate(parts, 1):
                locator = f"第 {number} 段"
                if ext == ".pdf":
                    locator = f"第 {index} 页 · " + locator
                if len(parts) > 1:
                    locator += f" · 片段 {part}"
                chunks.append((locator, index if ext == ".pdf" else None, content))
                if len(chunks) > MAX_CHUNKS:
                    raise ValueError("资料段落过多，请拆成几个文件。")
    if not chunks:
        raise ValueError("没有提取到文字。扫描件或图片 PDF 请先做文字识别（OCR）。" if ext == ".pdf"
                         else "没有提取到可用文字，请检查文件内容。")
    return chunks


def documents():
    with _database() as conn:
        return [dict(row) for row in conn.execute("SELECT * FROM documents ORDER BY created_at DESC, id")]

# 导入时记录每一段的原文与位置。PDF 保留页码，文本按段编号，观众可以从回答返回自己上传的讲义。
def ingest(filename: str, data: bytes):
    if not data:
        raise ValueError("请选择一个有内容的文件。")
    if len(data) > MAX_BYTES:
        raise ValueError("单份资料最多 8 MB，请拆分后导入。")
    name = Path(str(filename).replace("\\", "/")).name.strip()
    if len(name) > 200 or not name or re.search(r"[\x00-\x1f\x7f]", name):
        raise ValueError("文件名不合适，请改为简短的文字文件名。")
    ext = Path(name).suffix.lower()
    if ext not in {".txt", ".md", ".pdf", ".docx"}:
        raise ValueError("支持 TXT、Markdown（.md）、含文字层的 PDF 和 DOCX。")
    doc_id = hashlib.sha256(data).hexdigest()
    with _database() as conn:
        old = conn.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
        if old:
            return dict(old, duplicate=True)
    chunks = _chunks(ext, data)
    with _database() as conn:
        inserted = conn.execute("INSERT OR IGNORE INTO documents(id,filename,chunks) VALUES(?,?,?)",
                                (doc_id, name, len(chunks))).rowcount
        if inserted:
            for number, (locator, page, content) in enumerate(chunks, 1):
                row_id = conn.execute("INSERT INTO passages(doc_id,ordinal,locator,page,text) VALUES(?,?,?,?,?)",
                                      (doc_id, number, locator, page, content)).lastrowid
                conn.execute("INSERT INTO passage_terms(rowid,words) VALUES(?,?)",
                             (row_id, " ".join(_tokens(content))))
        row = conn.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
        return dict(row, duplicate=not bool(inserted))


def remove(doc_id: str):
    with _database() as conn:
        conn.execute("DELETE FROM passage_terms WHERE rowid IN (SELECT id FROM passages WHERE doc_id=?)", (doc_id,))
        return bool(conn.execute("DELETE FROM documents WHERE id=?", (doc_id,)).rowcount)


def _normal(text):
    return unicodedata.normalize("NFKC", text).casefold()


_SUMMARY = re.compile(r"主要(?:讲|说|写|谈|讨论|介绍|涉及)(?:的?是|了|的)?(?:些)?什么|"
                      r"(?:讲|说|写|谈|介绍|讨论)了(?:些)?什么|"
                      r"(?:主要|核心|大致|大概)(?:内容|意思|观点)|概要|摘要|概述|概括|总结|"
                      r"(?:文件|资料|文章|文档)的?内容|(?:什么内容|内容(?:是)?什么)|"
                      r"\bsummar(?:y|ize|ise)\b|what(?:'s| is) (?:it |this |the (?:file|document) )?about",
                      re.I)


def _scope(conn, question):
    rows = conn.execute("SELECT id,filename FROM documents ORDER BY id").fetchall()
    text = _normal(question)
    matches = []
    aliases = {}
    for row in rows:
        full = _normal(row["filename"])
        stem = Path(full).stem
        for alias in (full, "《" + stem + "》", "「" + stem + "」", "“" + stem + "”", '"' + stem + '"'):
            aliases.setdefault(alias, set()).add(row["id"])
    for alias in sorted(aliases, key=len, reverse=True):
        if alias not in text:
            continue
        ids = aliases[alias]
        if len(ids) != 1:
            return "", [], False
        doc_id = next(iter(ids))
        if doc_id not in matches:
            matches.append(doc_id)
        text = text.replace(alias, " ")
    if re.search(r"\.(?:pdf|docx|md|txt)(?![a-z])", text):
        # A specifically named but absent file must not surface a different file.
        return "", [], False
    summary = bool(_SUMMARY.search(text))
    if not matches and summary and re.search(r"(?:刚(?:刚)?|新近|我)?(?:上传|导入)(?:的|过的)|"
                                               r"这(?:份|个)(?:文件|资料|文档)|uploaded (?:file|document)", text):
        if len(rows) != 1:
            return "", [], False
        matches.append(rows[0]["id"])
    return text, matches, summary


def _hit(row, score):
    return dict(id=f'{row["doc_id"]}:{row["ordinal"]}', filename=row["filename"],
                locator=row["locator"], page=row["page"], text=row["text"], score=round(score, 6))


def _opening(conn, scoped_ids, limit):
    per_file = []
    for doc_id in scoped_ids:
        selected = []
        for row in conn.execute("""SELECT p.*,d.filename FROM passages p JOIN documents d ON d.id=p.doc_id
                                   WHERE p.doc_id=? ORDER BY p.ordinal""", (doc_id,)):
            body = re.sub(r"^\s*#{1,6}[^\n]*(?:\n|$)", "", row["text"]).strip()
            body = re.sub(r"\s+", " ", body)
            if len(body) < 15 and not re.search(r"[。！？.!?]", body):
                continue
            if _normal(body) == _normal(Path(row["filename"]).stem):
                continue
            selected.append(_hit(row, 1.0))
            if len(selected) == limit:
                break
        per_file.append(selected)
    # Give each named document a voice when someone explicitly requests both.
    return [hits[i] for i in range(limit) for hits in per_file if i < len(hits)][:limit]

# 按问句中的词召回段落，再按覆盖度等线索排序。例如问“袖口”应能打开讲它的那一段。
def search(question: str, work: str = "", limit: int = 4):
    if limit <= 0:
        return []
    limit = min(limit, 20)
    # A painting's title is a tie-breaker, never the sole reason for a match.
    work_terms = set(_tokens(work))
    with _database() as conn:
        question, scoped_ids, summary = _scope(conn, question[:1500])
        terms = list(dict.fromkeys(_tokens(_SUMMARY.sub(" ", question) if summary else question)))[:100]
        if not terms and not (summary and scoped_ids):
            return []
        opener = _opening(conn, scoped_ids, limit) if summary and scoped_ids else []
        if not terms:
            return opener
        query = " OR ".join('"' + term + '"' for term in terms)
        scope_filter = " AND d.id IN (" + ",".join("?" for _ in scoped_ids) + ")" if scoped_ids else ""
        rows = conn.execute("""
            SELECT d.id AS doc_id, d.filename, p.ordinal, p.locator, p.page, p.text,
                   passage_terms.words, bm25(passage_terms) AS rank
            FROM passage_terms JOIN passages p ON p.id=passage_terms.rowid
            JOIN documents d ON d.id=p.doc_id
            WHERE passage_terms MATCH ?""" + scope_filter + " ORDER BY rank, p.id LIMIT 100",
            (query, *scoped_ids)).fetchall()
    term_set, hits = set(terms), []
    for row in rows:
        passage_terms = set(row["words"].split())
        matched = term_set & passage_terms
        strong = [t for t in matched if len(t) >= 2]
        # A lone ideograph inside a longer question is rarely enough evidence.
        if not strong and (len(terms) != 1 or not matched):
            continue
        width = max(map(len, matched))
        coverage = len(matched) / len(term_set)
        if len(strong) == 1 and width == 2 and coverage < .12:
            continue
        title_match = work_terms & (passage_terms | set(_tokens(Path(row["filename"]).stem)))
        score = math.log1p(-row["rank"]) + 2 * coverage + min(.3, len(title_match)*.07)
        hits.append(_hit(row, score))
    hits.sort(key=lambda h: -h["score"])
    return hits[:limit] or opener


if __name__ == "__main__" and sys.argv[1:] == ["--pdf"]:
    _pdf_worker()
