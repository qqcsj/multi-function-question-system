"""Run real Java/Python/browser integration with an explicitly simulated local model.

Uses isolated ports and temporary databases; never calls a paid or external model.
"""
import argparse
import base64
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import urlopen


class ModelFixture(BaseHTTPRequestHandler):
    modes = {}
    counters = {}
    lock = threading.Lock()

    def log_message(self, *_args):
        pass

    def reply(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.reply(self.counters if self.path == "/test/stats" else {"status": "local-test-model"})

    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))))
        if self.path == "/test/control":
            with self.lock:
                self.modes.update(data)
            return self.reply({"ok": True})
        if self.path != "/v1/chat/completions":
            return self.reply({"error": "not_found"}, 404)
        if isinstance(data["messages"][1]["content"], list):
            from PIL import Image
            assert self.headers.get("Authorization") == "Bearer ai-v4-fake-vision-key"
            assert data["model"] == "local-vision-test-fixture"
            image = next(x["image_url"]["url"] for x in data["messages"][1]["content"] if x["type"] == "image_url")
            assert image.startswith("data:image/jpeg;base64,")
            Image.open(io.BytesIO(base64.b64decode(image.split(",", 1)[1]))).verify()
            with self.lock:
                self.counters["vision"] = self.counters.get("vision", 0) + 1
                invalid = self.modes.pop("invalid_vision", False)
            result = {"ocr_text": "模拟视觉测试：算法甲75，算法乙50", "page_summary": "模拟图表识别结果",
                      "elements": [{"kind": "chart", "title": "模拟算法对比图", "content": "算法甲75，算法乙50",
                                    "details": {"算法甲": 75, "算法乙": 50}, "uncertain_fields": []}]}
            return self.reply({"choices": [{"message": {"content": "invalid JSON" if invalid else json.dumps(result, ensure_ascii=False)}, "finish_reason": "stop"}]})
        if self.headers.get("Authorization") != "Bearer ai-v3-fake-model-key":
            return self.reply({"error": "test_model_key_required"}, 401)
        prompt = json.loads(data["messages"][1]["content"])
        with self.lock:
            kind = "activity" if "interactions" in prompt else "qa" if "sources" in prompt else "basic"
            self.counters[kind] = self.counters.get(kind, 0) + 1
            invalid = self.modes.pop("invalid_stream", False) if data.get("stream") else False
            slow = self.modes.pop("slow_stream", False) if data.get("stream") else False
            slow_activity = self.modes.pop("slow_activity", False) if kind == "activity" else False
        if data.get("stream"):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            source = prompt.get("sources", [{}])[0].get("source_id") if prompt.get("sources") else None
            text = "模拟模型测试：版本控制帮助协作与追溯。"
            text += " [S999]" if invalid else f" [{source}]" if source else ""
            parts = ["临时片段", text] if slow else [text[:8], text[8:]]
            try:
                for index, part in enumerate(parts):
                    chunk = {"choices": [{"delta": {"content": part}, "finish_reason": None}]}
                    self.wfile.write(("data: " + json.dumps(chunk, ensure_ascii=False) + "\n\n").encode())
                    self.wfile.flush()
                    if slow and index == 0:
                        time.sleep(10)
                self.wfile.write(b"data: [DONE]\n\n")
                self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                pass
            return
        if kind == "activity":
            if slow_activity:
                time.sleep(3)
            records = prompt["interactions"]
            first = records[0]["id"]
            result = {"analysis": {"summary": "模拟模型测试：本次互动围绕版本控制与协作展开。",
                        "viewpoints": [{"content": "协作与追溯", "evidence_ids": [first]}]},
                      "phases": [{"phase": phase, "summary": "本阶段讨论协作。",
                                  "evidence_ids": [next(item["id"] for item in records if item["phase"] == phase)]}
                                 for phase in dict.fromkeys(item["phase"] for item in records)]}
        elif kind == "qa":
            ids = [source["source_id"] for source in prompt.get("sources", [])[:1]]
            result = {"answer": "模拟模型测试：版本控制帮助团队协作。", "source_ids": ids, "refused": False}
        elif "answers" in prompt:
            result = {"viewpoints": [{"content": "协作与追溯", "answer_indexes": [row["index"] for row in prompt["answers"]], "kind": "viewpoint"}]}
        elif "questions" in prompt:
            result = {"groups": [{"merged": "如何进行团队协作？", "question_indexes": [row["index"] for row in prompt["questions"]],
                                  "category": "practical", "priority": "normal", "suggested_action": "结合案例讲解。"}]}
        else:
            return self.reply({"error": "unexpected_test_prompt"}, 400)
        self.reply({"choices": [{"message": {"content": json.dumps(result, ensure_ascii=False)}, "finish_reason": "stop"}],
                    "usage": {"prompt_tokens": 10, "completion_tokens": 10}})


def wait(url, process):
    until = time.monotonic() + 60
    while time.monotonic() < until:
        if process.poll() is not None:
            raise RuntimeError("service exited; inspect logs")
        try:
            with urlopen(url, timeout=2) as result:
                if result.status == 200:
                    return
        except Exception:
            time.sleep(0.2)
    raise RuntimeError("service did not start: " + url)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--java", default=shutil.which("java"))
    parser.add_argument("--node", default=shutil.which("node"))
    parser.add_argument("--chrome", default=os.getenv("CHROME_PATH"))
    parser.add_argument("--playwright-module", default=os.getenv("PLAYWRIGHT_MODULE", "playwright"))
    parser.add_argument("--java-port", type=int, default=18081)
    parser.add_argument("--python-port", type=int, default=18000)
    parser.add_argument("--model-port", type=int, default=18002)
    parser.add_argument("--multimodal", action="store_true", help="Also test image transport with a local simulated vision model")
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    output = Path(tempfile.mkdtemp(prefix="ai-v3-integration-"))
    env = dict(os.environ, APP_ENV="test", SERVICE_API_KEY="ai-v3-browser-test-service-key-only-12345",
               AI_DATABASE_FILE=str(output / "ai.sqlite3"), LLM_API_KEY="ai-v3-fake-model-key",
               LLM_BASE_URL=f"http://127.0.0.1:{args.model_port}/v1", LLM_MODEL="local-test-fixture",
               RATE_LIMIT_PER_MINUTE="10000", LLM_MAX_RETRIES="0", LLM_CACHE_TTL_SECONDS="1")
    if args.multimodal:
        env.update(VISION_API_KEY="ai-v4-fake-vision-key", VISION_BASE_URL=f"http://127.0.0.1:{args.model_port}/v1",
                   VISION_MODEL="local-vision-test-fixture")
    server = ThreadingHTTPServer(("127.0.0.1", args.model_port), ModelFixture)
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    processes, logs = [], []
    try:
        py_log = open(output / "python.log", "w")
        java_log = open(output / "java.log", "w")
        logs.extend([py_log, java_log])
        python = subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1",
                                   "--port", str(args.python_port), "--no-access-log"],
                                  cwd=root / "python", env=env, stdout=py_log, stderr=subprocess.STDOUT)
        processes.append(python)
        wait(f"http://127.0.0.1:{args.python_port}/api/v1/health", python)
        java_env = dict(os.environ, AI_SERVICE_BASE_URL=f"http://127.0.0.1:{args.python_port}",
                        AI_SERVICE_API_KEY=env["SERVICE_API_KEY"])
        java = subprocess.Popen([args.java, "-jar", str(root / "backend-java/build/libs/backend-0.0.1-SNAPSHOT.jar"),
                                 "--server.address=127.0.0.1", f"--server.port={args.java_port}",
                                 "--spring.datasource.url=jdbc:h2:mem:aiv3_e2e;DB_CLOSE_DELAY=-1"],
                                cwd=root, env=java_env, stdout=java_log, stderr=subprocess.STDOUT)
        processes.append(java)
        wait(f"http://127.0.0.1:{args.java_port}/", java)
        browser_env = dict(os.environ, CLASSROOM_URL=f"http://127.0.0.1:{args.java_port}",
                           AI_V3_MODEL_FIXTURE=f"http://127.0.0.1:{args.model_port}", AI_V3_TEST_OUTPUT=str(output),
                           PLAYWRIGHT_MODULE=args.playwright_module)
        if args.chrome:
            browser_env["CHROME_PATH"] = args.chrome
        print("Using simulated local model; no external model requests.", flush=True)
        subprocess.run([args.node, str(root / "tests/ai-v3-browser.cjs")], cwd=root, env=browser_env, check=True)
        if args.multimodal:
            subprocess.run([args.node, str(root / "tests/ai-v4-browser.cjs")], cwd=root, env=browser_env, check=True)
    finally:
        for process in reversed(processes):
            process.terminate()
            try:
                process.wait(timeout=8)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
        server.shutdown()
        server.server_close()
        for log in logs:
            log.close()
        print("AI v3 integration logs:", output, flush=True)


if __name__ == "__main__":
    main()
