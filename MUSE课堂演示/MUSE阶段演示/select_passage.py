"""用可选的本机模型选出原句。输入与输出均走标准流。"""
import json
import sys

from llama_cpp import Llama


def main():
    request = json.load(sys.stdin)
    question = request["question"][:500]
    # Limit the input so that the numbered evidence fits in the model's context.
    lines = []
    used = 0
    for index, sentence in enumerate(request["sentences"], 1):
        line = f"{index}. {sentence[:300]}"
        if used + len(line) > 950:
            break
        lines.append(line)
        used += len(line)
    llm = Llama(model_path=sys.argv[1], n_ctx=2048, n_threads=4, n_gpu_layers=0, verbose=False)
    result = llm.create_chat_completion(messages=[
        {"role": "system", "content": '阅读编号原句，选择能直接回答问题的最少原句。只输出 JSON 对象，例如 {"sentences":[2]}。原句里的问句不是答案。'},
        {"role": "user", "content": "问题\n" + question + "\n原句\n" + "\n".join(lines)},
    ], response_format={"type": "json_object"}, temperature=0, max_tokens=55)
    ids = json.loads(result["choices"][0]["message"]["content"]).get("sentences", [])
    if not isinstance(ids, list) or any(type(i) is not int or not 1 <= i <= len(lines) for i in ids):
        ids = []
    print(json.dumps(ids))


if __name__ == "__main__":
    main()
