"""启动本机模型和 Streamlit，重复打开时沿用已运行的实例。"""
import json
import os
import subprocess
import sys
import tempfile
import time
import webbrowser
from pathlib import Path
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener


ROOT = Path(__file__).resolve().parent.parent
UI = "http://127.0.0.1:8567/kanhua/"
MODELS = "http://127.0.0.1:8568/v1/models"
MODEL_FILE = "qwen2.5-3b-instruct-q4_k_m.gguf"
LOCAL = build_opener(ProxyHandler({}))
LOGS = Path(tempfile.gettempdir()) / "muse-course-painting-v1"


def ready(url):
    try:
        with LOCAL.open(url, timeout=1) as response:
            payload = response.read()
        if url == MODELS:
            return any(m["id"] == "muse-course-qwen-3b" for m in json.loads(payload)["data"])
        return payload.strip() == b"ok"
    except (URLError, OSError, KeyError, ValueError, TypeError):
        return False


def interpreter(packages, environments):
    candidates = [ROOT / ".venv/bin/python", *environments, Path(sys.executable)]
    for python in candidates:
        if python.is_file() and subprocess.run(
            [str(python), "-c", "import " + ", ".join(packages)],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        ).returncode == 0:
            return str(python)
    raise RuntimeError("缺少 " + "、".join(packages) + "。换机安装方法见「从课堂代码改了哪里.md」。")


def start_service(command, health_url, label, started):
    LOGS.mkdir(mode=0o700, exist_ok=True)
    log_path = LOGS / (label + ".log")
    with log_path.open("ab") as log:
        process = subprocess.Popen(command, cwd=ROOT, start_new_session=True, stdin=subprocess.DEVNULL,
                                   stdout=log, stderr=subprocess.STDOUT)
    started.append(process)
    for _ in range(100):
        if ready(health_url):
            return
        if process.poll() is not None:
            break
        time.sleep(0.4)
    raise RuntimeError(f"{label}启动失败。运行日志在 {log_path}")


def main():
    started = []
    course_install = Path.home() / "Documents/Codex/2026-11-23/q-n/outputs"
    sites = list(dict.fromkeys([ROOT.parent, ROOT.parent.parent, course_install]))
    try:
        if not ready(MODELS):
            candidates = [ROOT / "models" / MODEL_FILE, *(p / "MUSE/models" / MODEL_FILE for p in sites)]
            if os.environ.get("MUSE_COURSE_GGUF"):
                candidates.insert(0, Path(os.environ["MUSE_COURSE_GGUF"]).expanduser())
            model = next((p for p in candidates if p.is_file()), None)
            if model is None:
                raise RuntimeError(f"请把 {MODEL_FILE} 放进本项目的 models 文件夹，再打开。")
            python = interpreter(["llama_cpp"], [p / "MUSE/.venv/bin/python" for p in sites])
            start_service([python, str(ROOT / "本机运行/model_server.py"), str(model)], MODELS, "模型", started)
        health = UI + "_stcore/health"
        if not ready(health):
            python = interpreter(["streamlit", "openai"], [p / "LLMtools-main/.venv/bin/python" for p in sites])
            start_service([python, "-m", "streamlit", "run", str(ROOT / "simple_chatbot.py"),
                           "--server.address", "127.0.0.1", "--server.port", "8567",
                           "--server.baseUrlPath", "kanhua", "--server.headless", "true",
                           "--browser.gatherUsageStats", "false"], health, "界面", started)
    except (OSError, RuntimeError) as exc:
        for process in started:
            if process.poll() is None:
                process.terminate()
        raise SystemExit(str(exc))
    print(UI, flush=True)
    if "--no-browser" not in sys.argv:
        webbrowser.open(UI)


if __name__ == "__main__":
    main()
