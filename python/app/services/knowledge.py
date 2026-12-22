"""本地轻量知识库；不连接业务数据库，不抓取任意 URL。"""
from __future__ import annotations

import io
import json
import re
import sqlite3
import time
import uuid
import zipfile
from collections import Counter
from contextlib import contextmanager
from pathlib import Path

import jieba

from app.services.security import redact_text

MAX_TEXT = 200000
MAX_PAGES = 200


class KnowledgeError(ValueError):
    pass


def tokenize(text: str) -> str:
    return " ".join(token.casefold() for token in jieba.cut(text)
                    if re.search(r"[\w\u4e00-\u9fff]", token) and len(token) <= 50)


def parse_file(filename: str, content: bytes, *, allow_empty: bool = False) -> tuple[list[tuple[int, str]], list[str]]:
    suffix = Path(filename).suffix.lower()
    warnings = []
    if suffix == ".txt":
        try:
            pages = [(1, content.decode("utf-8-sig"))]
        except UnicodeDecodeError:
            raise KnowledgeError("TXT 文件需要 UTF-8 编码") from None
    elif suffix == ".pdf":
        from pypdf import PdfReader
        try:
            reader = PdfReader(io.BytesIO(content), strict=True)
            if reader.is_encrypted:
                raise KnowledgeError("不支持加密 PDF")
            if len(reader.pages) > MAX_PAGES:
                raise KnowledgeError("最多支持 200 页")
            pages = []
            total = 0
            for number, page in enumerate(reader.pages, 1):
                text = page.extract_text() or ""
                total += len(text)
                if total > MAX_TEXT:
                    raise KnowledgeError("文档文本超过 200000 字符")
                pages.append((number, text))
                resources = page.get("/Resources")
                if hasattr(resources, "get_object"):
                    resources = resources.get_object()
                if not text.strip() or resources and resources.get("/XObject"):
                    warnings.append(f"第 {number} 页可能包含未解析的图片或扫描内容")
        except KnowledgeError:
            raise
        except Exception:
            raise KnowledgeError("PDF 无法解析或文件损坏") from None
        warnings.append("PDF 仅提取文字；图表、布局与公式语义需人工核对")
    elif suffix == ".pptx":
        from pptx import Presentation
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                entries = archive.infolist()
                if len(entries) > 4000 or sum(item.file_size for item in entries) > 40 * 1024 * 1024:
                    raise KnowledgeError("PPTX 解压规模超出限制")
                if any(item.file_size > 10 * 1024 * 1024 for item in entries):
                    raise KnowledgeError("PPTX 内部单文件过大")
                if any(item.flag_bits & 1 for item in entries):
                    raise KnowledgeError("不支持加密 PPTX")
            presentation = Presentation(io.BytesIO(content))
            if len(presentation.slides) > MAX_PAGES:
                raise KnowledgeError("最多支持 200 页")
            pages = []
            total = 0
            for number, slide in enumerate(presentation.slides, 1):
                parts = []

                def read_shapes(shapes):
                    for shape in shapes:
                        if shape.has_text_frame:
                            parts.append(shape.text)
                        elif shape.has_table:
                            parts.extend(" | ".join(cell.text for cell in row.cells) for row in shape.table.rows)
                        elif hasattr(shape, "shapes"):
                            read_shapes(shape.shapes)
                        else:
                            warnings.append(f"第 {number} 页含未解析的视觉或媒体元素")

                read_shapes(slide.shapes)
                text = "\n".join(parts)
                total += len(text)
                if total > MAX_TEXT:
                    raise KnowledgeError("文档文本超过 200000 字符")
                pages.append((number, text))
                if not text.strip():
                    warnings.append(f"第 {number} 页未提取到文字")
        except KnowledgeError:
            raise
        except Exception:
            raise KnowledgeError("PPTX 无法解析或文件损坏") from None
        warnings.append("仅提取 PPTX 文字与表格；图表、公式、动画、音视频及讲者备注未纳入")
    else:
        raise KnowledgeError("仅支持 .txt、.pdf 和 .pptx")
    if sum(len(text) for _, text in pages) > MAX_TEXT:
        raise KnowledgeError("文档文本超过 200000 字符")
    if not allow_empty and not any(text.strip() for _, text in pages):
        raise KnowledgeError("未提取到可用文本；扫描资料需要另行 OCR")
    return pages, list(dict.fromkeys(warnings))


class KnowledgeStore:
    def __init__(self, path: Path):
        self.path = path

    @contextmanager
    def connect(self):
        connection = sqlite3.connect(self.path, timeout=5)
        connection.row_factory = sqlite3.Row
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def initialize(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript("""
                CREATE TABLE IF NOT EXISTS documents (
                    id TEXT PRIMARY KEY, scope_id TEXT NOT NULL, title TEXT NOT NULL,
                    pages INTEGER NOT NULL, chars INTEGER NOT NULL,
                    warnings TEXT NOT NULL, updated_at REAL NOT NULL
                );
                CREATE INDEX IF NOT EXISTS document_scope ON documents(scope_id);
                CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(
                    title, body, scope_id UNINDEXED, document_id UNINDEXED,
                    page UNINDEXED, text UNINDEXED
                );
                CREATE TABLE IF NOT EXISTS visual_elements (
                    id TEXT PRIMARY KEY, scope_id TEXT NOT NULL, document_id TEXT NOT NULL,
                    page INTEGER NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
                    content TEXT NOT NULL, details TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS chunk_sources (
                    chunk_rowid INTEGER PRIMARY KEY, content_type TEXT NOT NULL,
                    visual_element_id TEXT
                );
                CREATE TABLE IF NOT EXISTS audit (
                    id INTEGER PRIMARY KEY, scope_id TEXT NOT NULL,
                    action TEXT NOT NULL, target TEXT NOT NULL, created_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS jobs (
                    id TEXT PRIMARY KEY, scope_id TEXT NOT NULL, kind TEXT NOT NULL,
                    status TEXT NOT NULL, result TEXT, error TEXT,
                    created_at REAL NOT NULL, updated_at REAL NOT NULL
                );
                CREATE INDEX IF NOT EXISTS job_scope ON jobs(scope_id, created_at);
            """)

    @staticmethod
    def _audit(db, scope_id, action, target):
        db.execute("INSERT INTO audit(scope_id,action,target,created_at) VALUES(?,?,?,?)",
                   (scope_id, action, target, time.time()))
        # 审计仅记录动作与编号，保留近 30 天，避免无限增长。
        db.execute("DELETE FROM audit WHERE created_at < ?", (time.time() - 30 * 86400,))

    def put(self, scope_id: str, title: str, pages: list[tuple[int, str]],
            warnings: list[str] | None = None, document_id: str | None = None,
            visual_elements: list[dict] | None = None):
        visual_elements = visual_elements or []
        chars = sum(len(text) for _, text in pages) + sum(len(e["title"]) + len(e["content"]) for e in visual_elements)
        if not 0 < chars <= MAX_TEXT or not (any(text.strip() for _, text in pages) or visual_elements):
            raise KnowledgeError("资料需要 1 至 200000 字符的非空文本")
        if len(pages) > MAX_PAGES:
            raise KnowledgeError("最多支持 200 页")
        doc_id = document_id or uuid.uuid4().hex
        title = redact_text(title)
        if len(visual_elements) > 1000 or any(e["page"] not in {p for p, _ in pages} for e in visual_elements):
            raise KnowledgeError("视觉元素数量或页码不合法")
        chunks = []
        for page, text in pages:
            text = redact_text(text).strip()
            for start in range(0, len(text), 700):
                chunk = text[start:start + 900]
                if chunk.strip():
                    chunks.append((tokenize(title), tokenize(chunk), scope_id, doc_id, page, chunk, "paragraph", None))
        for element in visual_elements:
            body = redact_text(" ".join((element["title"], element["content"])))
            for start in range(0, len(body), 700):
                part = body[start:start + 900]
                if part.strip():
                    chunks.append((tokenize(title), tokenize(part), scope_id, doc_id,
                                   element["page"], part, element["kind"], element["id"]))
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            if document_id and not db.execute("SELECT 1 FROM documents WHERE id=? AND scope_id=?",
                                               (doc_id, scope_id)).fetchone():
                raise KeyError("document_not_found")
            count, used = db.execute("SELECT count(*),coalesce(sum(chars),0) FROM documents WHERE scope_id=? AND id!=?",
                                     (scope_id, doc_id)).fetchone()
            if count >= 100 or used + chars > 2000000:
                raise KnowledgeError("当前范围的资料配额已满（100 份 / 200 万字符）")
            db.execute("DELETE FROM chunk_sources WHERE chunk_rowid IN (SELECT rowid FROM chunks WHERE document_id=? AND scope_id=?)", (doc_id, scope_id))
            db.execute("DELETE FROM chunks WHERE document_id=? AND scope_id=?", (doc_id, scope_id))
            db.execute("DELETE FROM visual_elements WHERE document_id=? AND scope_id=?", (doc_id, scope_id))
            db.execute("INSERT OR REPLACE INTO documents VALUES(?,?,?,?,?,?,?)",
                       (doc_id, scope_id, title, len(pages), chars,
                        json.dumps(warnings or [], ensure_ascii=False), time.time()))
            for indexed_title, body, scope, doc, page, excerpt, kind, element_id in chunks:
                cursor = db.execute("INSERT INTO chunks(title,body,scope_id,document_id,page,text) VALUES(?,?,?,?,?,?)",
                                    (indexed_title, body, scope, doc, page, excerpt))
                db.execute("INSERT INTO chunk_sources VALUES(?,?,?)", (cursor.lastrowid, kind, element_id))
            for element in visual_elements:
                db.execute("INSERT INTO visual_elements VALUES(?,?,?,?,?,?,?,?)",
                           (element["id"], scope_id, doc_id, element["page"], element["kind"],
                            redact_text(element["title"]), redact_text(element["content"]),
                            json.dumps(element["details"], ensure_ascii=False)))
            self._audit(db, scope_id, "update" if document_id else "import", doc_id)
        return self.get(scope_id, doc_id)

    @staticmethod
    def _document(row):
        data = dict(row)
        data.pop("scope_id", None)
        data["warnings"] = json.loads(data["warnings"])
        return data

    def get(self, scope_id, doc_id):
        with self.connect() as db:
            row = db.execute("SELECT * FROM documents WHERE scope_id=? AND id=?", (scope_id, doc_id)).fetchone()
            return self._document(row) if row else None

    def list(self, scope_id):
        with self.connect() as db:
            return [self._document(row) for row in db.execute(
                "SELECT * FROM documents WHERE scope_id=? ORDER BY updated_at DESC", (scope_id,))]

    def visuals(self, scope_id, doc_id):
        with self.connect() as db:
            rows = db.execute("SELECT id,page,kind,title,content,details FROM visual_elements "
                              "WHERE scope_id=? AND document_id=? ORDER BY page,id", (scope_id, doc_id))
            return [{**dict(row), "details": json.loads(row["details"])} for row in rows]

    def delete(self, scope_id, doc_id):
        with self.connect() as db:
            cursor = db.execute("DELETE FROM documents WHERE scope_id=? AND id=?", (scope_id, doc_id))
            if not cursor.rowcount:
                return False
            db.execute("DELETE FROM chunk_sources WHERE chunk_rowid IN (SELECT rowid FROM chunks WHERE document_id=? AND scope_id=?)", (doc_id, scope_id))
            db.execute("DELETE FROM chunks WHERE scope_id=? AND document_id=?", (scope_id, doc_id))
            db.execute("DELETE FROM visual_elements WHERE scope_id=? AND document_id=?", (scope_id, doc_id))
            self._audit(db, scope_id, "delete", doc_id)
            return True

    def search(self, scope_id, query, top_k=5, document_ids=None):
        tokens = [token for token, _ in Counter(tokenize(query).split()).most_common(24)]
        if not tokens or document_ids == []:
            return []
        match = " OR ".join('"' + token.replace('"', '""') + '"' for token in tokens)
        sql = """SELECT chunks.document_id,chunks.page,chunks.text,documents.title,
                        chunk_sources.content_type,chunk_sources.visual_element_id
                 FROM chunks JOIN documents ON documents.id=chunks.document_id
                 LEFT JOIN chunk_sources ON chunk_sources.chunk_rowid=chunks.rowid
                 WHERE chunks MATCH ? AND chunks.scope_id=? AND documents.scope_id=?"""
        args = [match, scope_id, scope_id]
        if document_ids:
            sql += " AND chunks.document_id IN (" + ",".join("?" for _ in document_ids) + ")"
            args.extend(document_ids)
        sql += " ORDER BY bm25(chunks,3.0,1.0) LIMIT ?"
        args.append(top_k)
        with self.connect() as db:
            rows = db.execute(sql, args).fetchall()
            self._audit(db, scope_id, "search", "knowledge")
        return [{"document_id": row["document_id"], "title": row["title"],
                 "page": int(row["page"]), "excerpt": row["text"],
                 "content_type": row["content_type"], "visual_element_id": row["visual_element_id"]} for row in rows]

    def audit(self, scope_id):
        with self.connect() as db:
            return [dict(row) for row in db.execute(
                "SELECT action,target,created_at FROM audit WHERE scope_id=? ORDER BY id DESC LIMIT 100", (scope_id,))]
