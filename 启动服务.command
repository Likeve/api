#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
url=http://127.0.0.1:4617
# 公网入口：官网/管理后台/客户端统一走 chentoai.site（后端经隧道暴露）
export PUBLIC_ORIGIN="${PUBLIC_ORIGIN:-https://www.chentoai.site,https://syngo-240e-39b-5ab-7900-994d-50e9-70ff-ec78.free.pinggy.net}"
if [ -f server/stripe.key ]; then
    export STRIPE_SECRET_KEY="$(tr -d '[:space:]' < server/stripe.key)"
fi
version=$(/usr/bin/plutil -extract CFBundleShortVersionString raw Info.plist)
health=$(curl --noproxy '*' -fsS --max-time 2 "$url/health" 2>/dev/null || true)
if print -r -- "$health" | grep -Eq '"app":"(ChentoAI|RelayKit)"'; then
    if ! print -r -- "$health" | grep -Fq "\"version\":\"$version\""; then
        echo "检测到旧版 ChentoAI 服务。请在旧服务终端按 Control+C，再运行本脚本升级到 $version。"
        exit 1
    fi
    open "$url/"
    echo "ChentoAI 已在运行。"
    exit 0
fi
echo "ChentoAI 服务运行期间请保持此窗口打开。按 Control + C 可停止。"
( for i in {1..20}; do
    if curl --noproxy '*' -fsS --max-time 2 "$url/health" 2>/dev/null | grep -Eq '"app":"(ChentoAI|RelayKit)"'; then
        open "$url/"
        exit 0
    fi
    sleep 0.4
done ) &
exec node server/main.mjs
