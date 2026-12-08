import io
import wave
from functools import lru_cache
from pathlib import Path
# 中文语音在本机转写。同版量化权重下载页 https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base-q5_1.bin
SPEECH = Path(__file__).resolve().parent / "models" / "ggml-base-q5_1.bin"

@lru_cache(maxsize=1)
def speech_model():
    from pywhispercpp.model import Model  # 使用 whisper.cpp 的 Python 绑定 https://github.com/absadiki/pywhispercpp
    return Model(str(SPEECH),n_threads=4,print_realtime=False,print_progress=False,print_timestamps=False, context_params={"use_gpu":False,"flash_attn":False})


def recognize(raw):
    import numpy as np
    try:
        with wave.open(io.BytesIO(raw),"rb") as wav:
            rate,n=wav.getframerate(),wav.getnframes()
            if wav.getnchannels()!=1 or wav.getsampwidth()!=2 or not 8000<=rate<=192000 or not rate*0.25<=n<=rate*65:
                raise ValueError("请录制 1 至 60 秒的一句话。")
            samples=np.frombuffer(wav.readframes(n),dtype="<i2").astype(np.float32)/32768
    except (wave.Error,EOFError):
        raise ValueError("录音格式无效，请重试。") from None
    if samples.size != n or np.max(np.abs(samples)) < 0.003:
        raise ValueError("录音中没有听到声音，请检查所选麦克风。")
    if rate!=16000:
        samples=np.interp(np.arange(round(n*16000/rate))*rate/16000,np.arange(n),samples).astype(np.float32)
    segments=speech_model().transcribe(samples,language="zh",initial_prompt="以下是普通话简体中文的美术馆参观对话。")
    transcript="".join(s.text.strip() for s in segments).strip()
    if not transcript:
        raise ValueError("没有识别到语句，请再说一次。")
    return {"text":transcript[:1000]}


