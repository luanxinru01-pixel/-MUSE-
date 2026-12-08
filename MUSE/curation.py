"""Exhibition scores. Each pairing can be listened to from two different points of view."""
import json
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from threading import BoundedSemaphore

from agent import select_local_label

ANCHOR = "436896"
# These readings belong to the prototype, independent of the museum's interpretation.
READINGS = {
    "threshold": dict(work="437073", lens="窗外的位置", title="谁站在窗外？",
        pitch="换上石拱窗。先前隔开两个人的窗框，现在隔在女子和观众之间。",
        passage="第一幅，女子朝左侧过脸。男子的脸从窄窗里探出来，两张脸之间竖着一道窗框。再往右，是另一扇窗。里面的女子举着苹果，窗台上一本书的红带子垂到外面。刚才你看着两个人隔窗相望，现在，你自己站到了窗外。",
        ending="窗里的人没动，换位置的是我。", match="空间、窗框、界线、观众的位置、内外"),
    "hands": dict(work="437073", lens="沿着手臂", title="手会替人说话吗？",
        pitch="把两张脸暂时放下，顺着手臂走。一边留下了衣袖上的字，一边举起了苹果。",
        passage="先沿着双人肖像里女子宽大的衣袖，往手腕走。袖上的字母拼成了忠诚。换到右边那幅，同样沿着女子的手臂，这次会遇见一只举起的苹果。暂停在这里。只看这两双手，你会怎样想象她们没有说出口的那句话？",
        ending="我想先看看她的手，再猜她想说什么。", match="手势、衣袖、苹果、物件、传递、忠诚"),
    "gaze": dict(work="436839", lens="目光的去处", title="谁会回应她？",
        pitch="把烛火挂到窗边。左边的侧脸前还有另一张脸，右边的女子面前是一面镜子。",
        passage="从左边女子的鼻尖向前。短短一段距离，就碰到窗边男子的侧脸。现在换到右边，同样从一个女子的侧脸向前。这一次，暗处亮起一支蜡烛。镜子把火焰映了回来。两个人都转过了头，你在等谁回应？",
        ending="一边有人探出脸，一边只有烛火亮了两次。", match="目光、沉默、回应、独处、镜子、孤独、被看见"),
    "time": dict(work="436839", lens="手边的时间", title="什么留得住？",
        pitch="从衣袖上代表忠诚的字，走到另一幅画里膝上的头骨。两只手边，时间有了不同的分量。",
        passage="双人肖像的女子把手放在身前，袖上绣着忠诚的字样。把目光从她的手腕移到右边那幅画。烛光下，另一位女子的双手靠在膝上的头骨旁。馆方把头骨解作生命有限的象征。把它们挂在一起，你愿意怎样读那个关于忠诚的字？",
        ending="有些东西想留一辈子，所以我把这两幅挂在一起。", match="时间、承诺、生命、死亡、记忆、留下、永恒"),
}
SIZES = json.loads(Path(__file__).with_name("work_sizes.json").read_text())

audio_slots = BoundedSemaphore(2)


def suggestion(intent):
    candidates = {r["lens"]: key for key, r in READINGS.items()}
    menu = "\n".join(r["lens"] + "：" + r["match"] for r in READINGS.values())
    prompt = "观众为两幅画选策展角度。按其表达的兴趣选择一个最贴近的候选角度。\n" + menu + "\n观众的想法：" + intent
    label = select_local_label(prompt, list(candidates))
    return candidates[label]


def audio_for(reading, ending, scale):
    # Use plain text on stdin so personal captions cannot be interpreted as CLI options.
    script = reading["passage"]
    if scale:
        height=SIZES[reading["work"]]["height"]
        script += f" 左边的原作高六十四点一厘米。右边的原作高{height}厘米。"
    if ending.strip():
        script += "\n策展人给你留了一句话。\n" + ending.strip().replace("[[","").replace("]]","")
    with audio_slots, TemporaryDirectory(prefix="muse-voice-") as temp:
        raw, dest = Path(temp)/"voice.aiff", Path(temp)/"voice.m4a"
        run(["/usr/bin/say","-v","Tingting","-r","185","-o",str(raw)], input=script,
            text=True, capture_output=True, check=True, timeout=30)
        run(["/usr/bin/afconvert","-f","m4af","-d","aac","-b","64000",str(raw),str(dest)],
            check=True, capture_output=True,timeout=25)
        return dest.read_bytes()
