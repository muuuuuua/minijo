#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

# Load Rust toolchain if installed via rustup
if [ -f "$HOME/.cargo/env" ]; then
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi

MODE="${1:-build}"

check_tools() {
  if ! command -v pnpm >/dev/null 2>&1; then
    echo "❌ 未检测到 pnpm，请先安装 Node.js 与 pnpm。"
    exit 1
  fi
  if ! command -v cargo >/dev/null 2>&1; then
    echo "❌ 未检测到 Rust/Cargo，请先安装 rustup: https://rustup.rs"
    exit 1
  fi
}

case "$MODE" in
  dev)
    check_tools
    echo "🚀 启动 jo仔 开发模式..."
    pnpm install --frozen-lockfile 2>/dev/null || pnpm install
    ./node_modules/.bin/tauri dev
    ;;
  clean)
    echo "🧹 清理构建产物..."
    rm -rf dist src-tauri/target
    echo "✅ 清理完成"
    ;;
  build|release)
    check_tools
    if [ "$(uname -s)" = "Darwin" ] && command -v swiftc >/dev/null 2>&1; then
      echo "✂️ 编译 macOS Apple Vision 透明抠图组件..."
      swiftc -O src-tauri/tools/vision_cutout.swift -o src-tauri/tools/vision_cutout
    fi
    echo "📦 开始构建 jo仔 桌面安装包..."
    pnpm install --frozen-lockfile 2>/dev/null || pnpm install
    pnpm build
    ./node_modules/.bin/tauri build
    echo ""
    echo "✅ 构建完成！产物位置："
    ls -lh src-tauri/target/release/bundle/macos/*.app 2>/dev/null || true
    ls -lh src-tauri/target/release/bundle/dmg/*.dmg 2>/dev/null || true
    ls -lh src-tauri/target/release/bundle/msi/*.msi 2>/dev/null || true
    ls -lh src-tauri/target/release/bundle/nsis/*.exe 2>/dev/null || true
    ;;
  *)
    echo "用法: ./build.sh [build|dev|clean]"
    echo "  build  (默认) 构建生产安装包 (.app / .dmg / .msi / .exe)"
    echo "  dev    启动桌面端开发热重载模式"
    echo "  clean  清理 dist 与 Rust target 缓存"
    exit 1
    ;;
esac
