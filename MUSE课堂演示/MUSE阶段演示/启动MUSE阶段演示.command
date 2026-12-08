#!/bin/zsh
set -eu
demo_dir="$(cd -- "$(dirname -- "$0")" && pwd -P)"
cd -- "$demo_dir"
app_path="$demo_dir/app.py"
url='http://127.0.0.1:8566'

# 如果本演示已在运行，打开该实例。
if command -v lsof >/dev/null; then
  for server_pid in $(lsof -nP -tiTCP:8566 -sTCP:LISTEN 2>/dev/null); do
    case "$(ps -p "$server_pid" -o command=)" in
      *"$app_path"*) open "$url"; exit 0 ;;
    esac
  done
fi
for python_bin in "$demo_dir/.venv/bin/python" "$demo_dir/../../LLMtools-main/.venv/bin/python" python3; do
  if "$python_bin" -c 'import streamlit, pypdf' >/dev/null 2>&1; then
    exec "$python_bin" -m streamlit run "$app_path" --server.address 127.0.0.1 --server.port 8566 --server.headless false --browser.gatherUsageStats false
  fi
done
echo '请按本文件夹「使用说明.md」中的三条命令安装演示环境，然后再次双击。'
read -r '?按回车关闭。'
