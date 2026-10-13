#!/bin/zsh
# 一键发布:本地版 dashboard/index.html -> 注入云端逻辑 -> 打包 market-cloud.zip
# 用法: 在 market-cloud 目录下执行  ./release.sh
set -euo pipefail
HERE="${0:A:h}"
cd "$HERE"

# 手动构建和自动监听可能同时触发。目录创建是原子操作，用它避免并行
# 构建互相覆盖 index.html、同步资源或 latest 包。
LOCK_DIR="$HERE/.release.lock"
if ! /bin/mkdir "$LOCK_DIR" 2>/dev/null; then
  echo "已有构建正在进行；如确认没有构建进程，请移除 $LOCK_DIR 后重试"
  exit 1
fi
/bin/echo "$$" > "$LOCK_DIR/pid"

ZIP_TMP=""
LATEST_TMP=""
cleanup() {
  local exit_code="${1:-$?}"
  trap - EXIT INT TERM
  set +e
  if [ -n "$ZIP_TMP" ]; then /bin/rm -f "$ZIP_TMP"; fi
  if [ -n "$LATEST_TMP" ]; then /bin/rm -f "$LATEST_TMP"; fi
  /bin/rm -f "$LOCK_DIR/pid"
  /bin/rmdir "$LOCK_DIR" 2>/dev/null || true
  exit "$exit_code"
}
trap 'cleanup $?' EXIT
trap 'cleanup 130' INT
trap 'cleanup 143' TERM
# 自动定位 node: 优先系统/brew, 回退 codex 运行时缓存
NODE="$(command -v node 2>/dev/null || true)"
for cand in /opt/homebrew/bin/node /usr/local/bin/node /Users/tata/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node; do
  if [ -z "$NODE" ] && [ -x "$cand" ]; then NODE="$cand"; fi
done
if [ -z "$NODE" ] || [ ! -x "$NODE" ]; then echo "找不到 node 可执行文件"; exit 1; fi

SYNC_FILES=(
  dashboard-core.css event-reminder.js channel-promotion.js
  data-runtime.js business-core.js diagnostics.js lifecycle.js
  table-workspaces.js channel-management.js backup-storage.js
  workspace-design.js metric-fit.js lead-list-workspace.js module-workspaces.js data-list-workspace.js
  dashboard-optimization.css dashboard-optimization.js dashboard-optimization-p1.js
  event-ai-import.js ai-import.js ai-import.css event-channel-picker.js notion-event-library-bootstrap.js resource-loader.js
  region-dashboard.js apple-ui.js apple-redesign.css dashboard-seed.js metrics-core.js ad-campaign-monitor.css ad-campaign-monitor.js
  exposure-operations.css exposure-operations.js design-request-seed.js
  design-requests.css design-requests.js public-design-request.html
  public-design-request.css public-design-request-dynamic.css public-design-request.js
  project-management.css project-management.js
  operating-overview.js config.js collaboration-core.js cloud-storage.js system-health.js action-center.js
  funnel-drilldown.js performance-targets.js performance-reviews.js executive-report.js
  vendor/leaflet.js vendor/leaflet.css vendor/pdf.global.min.js
  vendor/pdf.worker.global.min.js vendor/world-geo.js vendor/lucide.min.js
)

# Include all canonical CSS layers; compatibility entries remain packaged as well.
for source_css in ../dashboard/styles/**/*.css(N); do
  SYNC_FILES+=("${source_css#../dashboard/}")
done

PACKAGE_FILES=(
  index.html dashboard-app.js _worker.js _routes.json dev-opencode-proxy.mjs "${SYNC_FILES[@]}" supabase-schema.sql ai-config-migration.sql README.md
  functions/api/geocode.js
  'functions/api/opencode/[[path]].js'
  deploy/nginx-opencode-proxy.conf.example
  deploy/opencode-cors-nginx.conf.example
)

SOURCE_FILES=(
  ../dashboard/index.html ../dashboard/dashboard-app.js ../dashboard/scripts/dev-opencode-proxy.mjs build-cloud.mjs build-worker.mjs _routes.json
  cloud-parts/css.part cloud-parts/header.part cloud-parts/loginmask.part
  cloud-parts/consts.part cloud-parts/loadpersist.part
  cloud-parts/bindauth.part cloud-parts/renderall.part cloud-parts/boot.part
  supabase-schema.sql ai-config-migration.sql README.md functions/api/geocode.js
  'functions/api/opencode/[[path]].js'
  deploy/nginx-opencode-proxy.conf.example deploy/opencode-cors-nginx.conf.example
)
for file in "${SYNC_FILES[@]}"; do SOURCE_FILES+=("../dashboard/$file"); done

for file in "${SOURCE_FILES[@]}"; do
  if [ ! -f "$file" ]; then echo "缺少构建源文件: $file"; exit 1; fi
done

source_fingerprint() {
  local file
  for file in "${SOURCE_FILES[@]}"; do /usr/bin/shasum -a 256 "$file"; done |
    /usr/bin/shasum -a 256 | /usr/bin/awk '{print $1}'
}

SOURCE_BEFORE="$(source_fingerprint)"

echo "[1/5] 注入云端逻辑 (dashboard/index.html -> market-cloud/index.html)"
"$NODE" build-cloud.mjs
"$NODE" build-worker.mjs

echo "[2/5] 语法自检"
"$NODE" -e '
const fs=require("fs");
const html=fs.readFileSync("index.html","utf8");
const re=/<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
let m,bad=0,checked=0;
while((m=re.exec(html))){
  const attrs=m[1]||"", src=m[2];
  if(/\bsrc\s*=/.test(attrs)) continue;
  if(/type\s*=\s*["\x27]application\/json/.test(attrs)) continue;
  if(!src.trim()) continue;
  checked++;
  try{ new Function(src); }catch(e){ bad++; console.log("  脚本语法错误:", e.message); }
}
if(bad){ console.log("  ❌ 语法检查未通过"); process.exit(1); }
console.log("  ✅ 内联脚本语法 OK (检查 "+checked+" 段)");
'
"$NODE" --check dashboard-app.js
"$NODE" --check _worker.js

STAMP="$(date +%Y%m%d-%H%M%S)"
APP_VERSION="$(/usr/bin/sed -n 's/.*apple-version-badge[^>]*>\(V[0-9][0-9]*\)<.*/\1/p' index.html | /usr/bin/head -1)"
if [ -z "$APP_VERSION" ]; then echo "无法读取页面版本号"; exit 1; fi
ZIPNAME="market-cloud-${APP_VERSION}-${STAMP}.zip"
ZIP_TMP="$HERE/.${ZIPNAME}.partial.zip"
LATEST_TMP="$HERE/.market-cloud-latest.$$.partial.zip"
if [ -e "$ZIPNAME" ]; then echo "交付包已存在，拒绝覆盖: $ZIPNAME"; exit 1; fi

echo "[3/5] 同步云端资源"

for file in "${SYNC_FILES[@]}"; do
  /bin/mkdir -p "${file:h}"
  /bin/cp -f "../dashboard/$file" "$file"
  if ! /usr/bin/cmp -s "../dashboard/$file" "$file"; then
    echo "同步文件校验失败: $file"
    exit 1
  fi
done

/bin/cp -f "../dashboard/scripts/dev-opencode-proxy.mjs" "dev-opencode-proxy.mjs"
if ! /usr/bin/cmp -s "../dashboard/scripts/dev-opencode-proxy.mjs" "dev-opencode-proxy.mjs"; then
  echo "同步文件校验失败: dev-opencode-proxy.mjs"
  exit 1
fi

for file in "${PACKAGE_FILES[@]}"; do
  if [ ! -f "$file" ]; then echo "缺少交付文件: $file"; exit 1; fi
done

echo "[4/5] 打包并验证 ${ZIPNAME}"
/usr/bin/zip -q -9 "$ZIP_TMP" "${PACKAGE_FILES[@]}"
/usr/bin/unzip -tq "$ZIP_TMP" >/dev/null

SOURCE_AFTER="$(source_fingerprint)"
if [ "$SOURCE_BEFORE" != "$SOURCE_AFTER" ]; then
  echo "构建期间源码发生变化，已终止交付包生成；请在文件保存完成后重试"
  exit 1
fi

/bin/mv "$ZIP_TMP" "$ZIPNAME"
ZIP_TMP=""

echo "[5/5] 刷新并验证 latest"
/bin/cp -f "$ZIPNAME" "$LATEST_TMP"
if ! /usr/bin/cmp -s "$ZIPNAME" "$LATEST_TMP"; then
  echo "latest 副本校验失败"
  exit 1
fi
/bin/mv "$LATEST_TMP" market-cloud-latest.zip
LATEST_TMP=""
if ! /usr/bin/cmp -s "$ZIPNAME" market-cloud-latest.zip; then
  echo "latest 与版本包不一致"
  exit 1
fi

echo ""
echo "✅ 完成。本次上传文件: $HERE/$ZIPNAME"
echo "   (同名最新副本: $HERE/market-cloud-latest.zip)"
echo "   SHA-256: $(/usr/bin/shasum -a 256 "$ZIPNAME" | /usr/bin/awk '{print $1}')"
/usr/bin/unzip -l "$ZIPNAME" | /usr/bin/tail -n +2
