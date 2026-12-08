"""Compose a second crop from what the visitor included and a catalogue detail."""
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, model_validator

from agent import select_local_label
from catalog import WORKS

Percent = Annotated[int, Field(ge=0, le=100)]
Box = tuple[Percent, Percent, Percent, Percent]


class FramedWork(BaseModel):
    work: Annotated[str, StringConstraints(pattern=r"^[0-9]{1,10}$")]
    original: Annotated[str, StringConstraints(max_length=300)] = ""
    crop: Box  # left, top, right, bottom in percentages of the original
    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=65)] = ""

    @model_validator(mode="after")
    def usable_rectangle(self):
        left, top, right, bottom = self.crop
        if right-left < 10 or bottom-top < 10:
            raise ValueError("请扩大取景范围。")
        return self


# Positions refer to these three specific Met photographs. Each small box encloses
# the actual subject. The larger one shows it in context at a readable scale.
FRAMING = {
    "436896": dict(question="只留下她，这还是一幅订婚肖像吗？",
        presets=[("只留女子", [33, 3, 96, 97]), ("两张侧脸", [4, 12, 73, 46]), ("只看双手", [5, 59, 65, 96])],
        details=[
            ("男子的纹章", [12,70,25,80], [3,57,48,91], "低头看男子的手。盾上的纹章让馆方联想到斯科拉里家族。把它放回来，这个故事里多了谁？"),
            ("女子的袖口", [29,86,38,96], [10,70,67,100], "袖口绣着意为“忠诚”的字母。只看手和衣袖，还能读出两个人之间的关系吗？"),
            ("隔窗的两张脸", [9,25,54,37], [3,10,75,47], "两张脸之间隔着一道窄窗框。只看这个距离，你觉得他们亲近，还是生分？")]),
    "437073": dict(question="拿掉窗台，她还像在向你递苹果吗？",
        presets=[("只看她的手", [58,44,87,70]), ("留住窗台", [8,66,96,99]), ("人物与苹果", [19,19,84,72])],
        details=[
            ("越出窗台的书带", [23,81,28,92], [10,69,64,99], "红色书带垂过了石台边缘。它让你的目光越过窗台，还是停在了窗外？"),
            ("指间的苹果", [70,50,77,56], [58,42,90,70], "她用指尖托着苹果。看不到她的脸时，这个姿势更像展示，还是递给谁？"),
            ("拱窗里的脸", [38,27,51,41], [12,8,73,56], "石拱从她头顶绕过。只留下人物和窗洞，你觉得自己站在她的哪一边？")]),
    "436839": dict(question="只留下烛火，这幅画还在讲谁？",
        presets=[("烛火与镜面", [55,22,89,51]), ("合拢的双手", [28,37,64,57]), ("转过去的脸", [17,6,50,36])],
        details=[
            ("膝上的头骨", [49,45,62,51], [32,35,67,58], "烛光也落在她膝上的头骨上。馆方把它读作生命有限的象征。它回到画里，安静的气氛有变化吗？"),
            ("镜中的火焰", [63,28,73,40], [52,20,89,53], "桌上只有一支蜡烛，镜子让火焰出现两次。并排看这两点光，你还会先注意女子吗？"),
            ("转开的侧脸", [38,13,44,24], [15,5,52,35], "她把脸转向镜子，观众只看见一道窄窄的侧影。当烛火离开画框，你还知道她在看什么吗？")]),
}


def coverage(crop, detail):
    left, top, right, bottom = detail
    width = max(0, min(crop[2], right) - max(crop[0], left))
    height = max(0, min(crop[3], bottom) - max(crop[1], top))
    return width * height / ((right-left) * (bottom-top))


def frame_reply(frame, use_model):
    details = FRAMING[frame.work]["details"]
    missing = [item for item in details if coverage(frame.crop, item[1]) < .35]
    candidates = missing or [item for item in details if tuple(item[2]) != frame.crop]
    selected = candidates[0]
    if frame.title and use_model and len(candidates) > 1:
        labels = [item[0] for item in candidates]
        prompt = (f"画作《{WORKS[frame.work]['title']}》。观众为自己的取景起名“{frame.title}”。"
                  "选择一处能补充或质疑这个标题的画面细节。候选：" + "、".join(labels))
        try:
            selected = candidates[labels.index(select_local_label(prompt, labels))]
        except (RuntimeError, ValueError):
            pass
    label, bounds, context, reading = selected
    extent = coverage(frame.crop, bounds)
    if extent == 0:
        lead = f"你的画框把{label}留在了外面。"
    elif extent < .98:
        lead = f"你的画框切过了{label}。"
    else:
        lead = f"你留下了{label}。我们可以把它单独框出来。"
    return dict(label=label, crop=context, reading=lead + reading)
