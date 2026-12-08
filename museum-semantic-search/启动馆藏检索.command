#!/bin/zsh
cd -- "${0:A:h}" || exit 1
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
export NEXT_TELEMETRY_DISABLED=1
base_url=http://127.0.0.1:8530
index_url=http://127.0.0.1:9220
es_bin=.local/elasticsearch-8.19.1/bin/elasticsearch
settings_url="$base_url/?q=letter&preview=1#openai-settings"
index_ready() { /usr/bin/curl --noproxy '*' -fsS --max-time 2 "$index_url/_cluster/health" 2>/dev/null | /usr/bin/grep -q '"cluster_name":"museum-search-local"'; }
web_ready() { /usr/bin/curl --noproxy '*' -fsS --max-time 3 "$base_url/api/openai/setup" 2>/dev/null | /usr/bin/grep -q '"configured":'; }
if web_ready; then
  exec /usr/bin/open "$settings_url"
fi
if ! index_ready; then
  print '正在启动本机馆藏索引…'
  "$es_bin" -d -p "$PWD/.local/elastic.pid" || exit 1
  index_pid=$(<.local/elastic.pid)
  for i in {1..90}; do
    index_ready && break
    kill -0 "$index_pid" 2>/dev/null || exit 1
    sleep 1
  done
  index_ready || { print '馆藏索引未就绪，请查看 .local/elasticsearch-8.19.1/logs。'; exit 1; }
fi
print '正在启动馆藏检索网页…'
# Terminal programs do not automatically inherit the macOS HTTPS proxy.
if [[ -z "${https_proxy:-${HTTPS_PROXY:-}}" ]]; then
  museum_proxy=$(/usr/sbin/scutil --proxy | /usr/bin/awk '
    $1 == "HTTPSEnable" { enabled = $3 }
    $1 == "HTTPSProxy" { host = $3 }
    $1 == "HTTPSPort" { port = $3 }
    END {
      if (host == "::1") host = "[::1]"
      if (enabled == 1 && (host == "localhost" || host == "127.0.0.1" || host == "[::1]") &&
          port ~ /^[0-9]+$/ && port > 0 && port <= 65535)
        print "http://" host ":" port
    }')
  [[ -z "$museum_proxy" ]] || export HTTPS_PROXY="$museum_proxy"
fi
if [[ -n "${https_proxy:-${HTTPS_PROXY:-}}" ]]; then
  export NODE_USE_ENV_PROXY=1
  export NO_PROXY="${no_proxy:-${NO_PROXY:-}},localhost,127.0.0.1,::1"
  export no_proxy="$NO_PROXY"
fi
# Give the web server its own session so closing Terminal leaves it running.
web_pid=$(node -e '
  const { spawn } = require("node:child_process");
  const { openSync, closeSync } = require("node:fs");
  const log = openSync(".local/web.log", "a", 0o600);
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "8530"], {
    detached: true, stdio: ["ignore", log, log]
  });
  closeSync(log);
  child.on("error", error => { console.error(error.message); process.exitCode = 1; });
  child.on("spawn", () => { console.log(child.pid); child.unref(); });
') || exit 1
for i in {1..90}; do
  if web_ready; then
    print "馆藏检索已开启 $base_url，可以关闭这个终端窗口。"
    exec /usr/bin/open "$settings_url"
  fi
  kill -0 "$web_pid" 2>/dev/null || break
  sleep 0.5
done
print "网页未就绪，启动日志保存在 $PWD/.local/web.log"
tail -n 8 .local/web.log
exit 1
