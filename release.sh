#!/bin/sh
# 两步发布：先提交脚本拿到 commit，再把插件里的脚本地址钉到该 commit（jsDelivr 立即生效，raw 有 CDN 缓存）
set -e
cd "$(dirname "$0")"
MSG="${1:-release}"
git add -A
git commit -q -m "$MSG (script)" || true
git push -q origin HEAD:main
SHA=$(git rev-parse HEAD)
QINLIN_SCRIPT_URL="https://cdn.jsdelivr.net/gh/Cat1007/qinlin-loon@${SHA}/scripts/qinlin-primitive.js" node build.js
git add -A
git commit -q -m "$MSG (plugin → ${SHA%%????????*})" || true
git push -q origin HEAD:main
echo "✔ 发布完成"
echo "  commit: ${SHA}"
echo "  插件: https://cdn.jsdelivr.net/gh/Cat1007/qinlin-loon@${SHA}/plugin/qinlin-door.lpx"
