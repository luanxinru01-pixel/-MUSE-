#!/bin/zsh
cd -- "${0:A:h}" || exit 1
python3 '本机运行/start.py' "$@"
result=$?
if [[ $result -ne 0 && -t 0 ]]; then
  read -k 1 '?按任意键关闭。'
fi
exit $result
