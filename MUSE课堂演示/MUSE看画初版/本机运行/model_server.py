"""在回环地址提供课堂脚本所用的 Chat Completions 接口。"""
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from llama_cpp import Llama


MODEL_ID = "muse-course-qwen-3b"
ANSWER_TOKENS = 240


def conversation_for_model(messages, model):
    if (not isinstance(messages, list) or len(messages) < 2
            or not all(isinstance(m, dict) and m.get("role") in {"system", "assistant", "user"}
                       and isinstance(m.get("content"), str) for m in messages)
            or messages[0]["role"] != "system" or messages[-1]["role"] != "user"):
        raise ValueError("对话需要包含作品资料和观众的问题。")

    def cost(message):
        return 12 + len(model.tokenize(message["content"].encode("utf-8"), add_bos=False))

    # 保留作品资料及最近的完整问答，给 ChatML 的控制符与回复留出空间。
    turns = []
    for message in messages[1:]:
        if message["role"] == "user" or not turns:
            turns.append([])
        turns[-1].append(message)
    budget = model.n_ctx() - ANSWER_TOKENS - 64 - cost(messages[0])
    kept = []
    for turn in reversed(turns):
        needed = sum(cost(message) for message in turn)
        if needed > budget:
            if not kept:
                raise ValueError("本轮问题超出本机模型的上下文长度。")
            break
        kept.append(turn)
        budget -= needed
    return [messages[0], *(message for turn in reversed(kept) for message in turn)]


class ChatHandler(BaseHTTPRequestHandler):
    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        if self.path == "/v1/models":
            self.send_json(200, {"object": "list", "data": [{"id": MODEL_ID, "object": "model"}]})
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path != "/v1/chat/completions":
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 2_000_000:
                raise ValueError("请求长度无效。")
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict) or body.get("model") != MODEL_ID:
                raise ValueError("模型名称与课堂初版不匹配。")
            with self.server.model_lock:
                messages = conversation_for_model(body.get("messages"), self.server.model)
                completion = self.server.model.create_chat_completion(
                    messages=messages, max_tokens=ANSWER_TOKENS, temperature=0,
                    repeat_penalty=1.05,
                )
            completion["model"] = MODEL_ID
            self.send_json(200, completion)
        except (ValueError, UnicodeError) as exc:
            self.send_json(400, {"error": {"message": str(exc), "type": "invalid_request_error"}})
        except (BrokenPipeError, ConnectionResetError):
            return
        except RuntimeError:
            self.send_json(500, {"error": {"message": "本机推理失败。", "type": "model_error"}})


if __name__ == "__main__":
    model = Llama(model_path=sys.argv[1], chat_format="chatml", n_ctx=4096, n_batch=96,
                  n_threads=4, n_gpu_layers=0, verbose=False)
    with ThreadingHTTPServer(("127.0.0.1", 8568), ChatHandler) as server:
        server.model = model
        server.model_lock = threading.Lock()
        server.serve_forever()
