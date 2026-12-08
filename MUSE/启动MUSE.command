#!/bin/zsh
cd -- "${0:A:h}" || exit 1
port=8520
url="http://127.0.0.1:$port"
if /usr/bin/curl --noproxy '*' -fsS --max-time 2 "$url/api/health" 2>/dev/null | /usr/bin/grep -q '"app": "MUSE"'; then
  open "$url"
  exit 0
fi
if [[ ! -x .venv/bin/python ]]; then
  print '找不到项目的 Python 环境，请将启动文件与 .venv、server.py 放在同一个 MUSE 文件夹内。'
  read -k 1
  exit 1
fi
muse_pid=$(.venv/bin/python - "$port" <<'PYTHON'
import subprocess
import sys

with open("muse-server.log", "ab") as log:
    child = subprocess.Popen([sys.executable, "server.py", "--port", sys.argv[1]],
                             stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                             start_new_session=True)
print(child.pid)
PYTHON
) || exit 1
for i in {1..80}; do
  if ! kill -0 "$muse_pid" 2>/dev/null; then
    print '服务未启动，请查看项目内的 muse-server.log。'
    read -k 1
    exit 1
  fi
  if /usr/bin/curl --noproxy '*' -fsS --max-time 1 "$url/api/health" 2>/dev/null | /usr/bin/grep -q '"app": "MUSE"'; then
    open "$url"
    print "MUSE 已打开：$url"
    print '服务已在后台运行，可以关闭这个窗口。'
    exit 0
  fi
  sleep 0.25
done
print '启动超时，请查看上方提示。'
exit 1
