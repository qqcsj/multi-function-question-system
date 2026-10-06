from fastapi import FastAPI , HTTPException
from pydantic import BaseModel, Field
from fastapi.middleware.cors import CORSMiddleware
import requests 
import time
import json
import logging
from typing import Optional
import httpx
import jieba

#---------模型配置-----------
try:
    from config import(
        API_KEY,
        BASE_URL,
        MODEL,
        KEYWORDS,
    )
except ImportError:
    API_KEY = "你的API_KEY填这里"
    BASE_URL = "https://api.siliconflow.cn/v1"
    MODEL = "deepseek-ai/DeepSeek-V3.1-Terminus"
    KEYWORDS = []

#---------日志-----------
logging.basicConfig(level=logging.INFO,format="%(asctime)s [%(levelname)s] %(message)s ")
logger=logging.getLogger("ai_service")

#---------禁用词---------
FORBI_WORDS=set(["怎么", "如何", "为什么", "可以", "这个", "那个",])

#---------FastAPI--------
app=FastAPI(
    title="QA互动系统 AI 服务",
    description="观点归纳 / 问题合并 / 词云提取 / 敏感词检测",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ================================================================
#  数据模型
# ================================================================

class HelloResponse(BaseModel):
    message: str
    status: str
    model: str
    timestamp: float

class SensitiveCheckRequest(BaseModel):
    """敏感词检测请求"""
    text: str = Field(..., min_length=1, description="待检测的文字")


class SensitiveCheckResponse(BaseModel):
    """敏感词检测响应"""
    is_sensitive: bool
    matched: Optional[str] = None
    replaced: str

class SummarizeRequest(BaseModel):
    """观点归纳请求"""
    question: str = Field(..., description="教师提出的问题")
    answers: list[str] = Field(..., min_length=1, description="学生回答列表")


class SummarizeResponse(BaseModel):
    """观点归纳响应"""
    viewpoints: list[dict] = Field(..., description="归纳后的观点列表 [{content, count}]")


# ================================================================
#  调用LLM
# ================================================================

async def call_llm(
    sys_prompt:str,
    user_prompt:str,
    timeout:float=30.0,
    temperature:float=0.3
)->str :
    """
    调用硅基流动 API（OpenAI 兼容格式）
    模型：DeepSeek-V3.1-Terminus
    """
    if API_KEY== "你的API_KEY填这里":
        raise HTTPException(status_code=500,detail="请先在 config.py 中填写 API_KEY")
    url = f"{BASE_URL}/chat/completions"

    headers = {
        "Authorization": f"Bearer {API_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": MODEL,
        "messages": [
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": temperature,
        "max_tokens": 2048,
    }
    async with httpx.AsyncClient(timeout=timeout) as client:
        logger.info(f"调用 LLM: {MODEL}")
        start = time.time()
        resp = await client.post(url, headers=headers, json=payload)
        elapsed = time.time() - start

        if resp.status_code != 200:
            logger.error(f"LLM 调用失败: {resp.status_code} {resp.text}")
            raise HTTPException(status_code=502, detail=f"LLM 调用失败: {resp.status_code}")

        data = resp.json()
        content = data["choices"][0]["message"]["content"]
        logger.info(f"LLM 返回成功，耗时 {elapsed:.1f}s，长度 {len(content)}")
        return content

# ================================================================
#  AI
# ================================================================

SYSTEM_SUMMARIZE = """你是一个课堂讨论分析助手。教师提问后学生给出了多条回答，
你需要将这些回答归纳为 3~5 条核心观点。

要求：
1. 去重：意思相近的回答合并为一条观点
2. 统计：每条观点标注有多少学生的回答支持它
3. 简洁：每条观点 20 字以内
4. 格式：严格返回 JSON 数组，不要任何其他文字

示例输出格式：
[{"content": "LSTM比RNN更擅长处理长序列", "count": 8}, {"content": "Transformer完全替代了RNN", "count": 3}]"""


SYSTEM_MERGE = """你是一个会议问题整理助手。观众提交了多个问题，
你需要判断哪些问题问的是同一件事，把它们合并为一个代表性提问。

要求：
1. 语义相同的问题合并为一个
2. 代表性提问保留最清晰的原始表述
3. 格式：严格返回以下 JSON，不要任何其他文字

{"merged": "合并后的代表性提问", "original_count": 3, "originals": ["问题1", "问题2", "问题3"]}

如果所有问题各不相同、无法合并，merged 返回第一个问题，original_count 返回 1。"""
# ================================================================
#  API 端点
# ================================================================
@app.get("/test/hello", response_model=HelloResponse)
async def test_hello():
    return HelloResponse(
        message="AI 服务运行正常 — 多功能问答互动系统",
        status="ok",
        model=MODEL,
        timestamp=time.time(),
    )

@app.post("/test/sensitive-check", response_model=SensitiveCheckResponse)
async def test_sensitive_check(req: SensitiveCheckRequest):
    """
    敏感词检测（关键词匹配）
    """
    matched = []
    replaced = req.text
    for kw in KEYWORDS:
        if kw and kw in replaced:
            matched.append(kw)
            replaced=replaced.replace(kw,"***")
    if matched:
        return SensitiveCheckResponse(
            is_sensitive=True,
            matched=",".join(matched),   # 多个词用逗号连起来
            replaced=replaced,
        )
    return SensitiveCheckResponse(is_sensitive=False,matched=None,replaced=req.text)

@app.post("/test/summarize-demo", response_model=SummarizeResponse)
async def test_summarize_demo(req: SummarizeRequest):
    """
    观点归纳
    输入问题 + 多条回答 → AI 归纳为核心观点
    """
    user_prompt = f"教师提问：{req.question}\n\n学生回答：\n" + "\n".join(
        f"{i+1}. {a}" for i, a in enumerate(req.answers)
    )

    raw = await call_llm(SYSTEM_SUMMARIZE, user_prompt)

    # 解析 LLM 返回的 JSON
    try:
        raw = raw.strip()
        if raw.startswith("```"):
            raw = raw.split("\n", 1)[1]
            if raw.endswith("```"):
                raw = raw[:-3]
        viewpoints = json.loads(raw)
        if not isinstance(viewpoints, list):
            raise ValueError("不是数组")
    except (json.JSONDecodeError, ValueError):
        # JSON 解析失败 → 降级返回原文
        viewpoints = [{"content": raw.strip()[:100], "count": len(req.answers)}]

    return SummarizeResponse(viewpoints=viewpoints)

# ================================================================
#  启动入口
# ================================================================

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)