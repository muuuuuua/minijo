param(
    [Parameter(Position = 0)]
    [string]$Mode = "build"
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

# Load Rust toolchain if installed via rustup (supports custom CARGO_HOME)
$CargoHomeDir = if ($env:CARGO_HOME) { $env:CARGO_HOME } else { Join-Path $env:USERPROFILE ".cargo" }
$CargoBin = Join-Path $CargoHomeDir "bin"
if ((Test-Path $CargoBin) -and ($env:Path -notlike "*$CargoBin*")) {
    $env:Path = "$CargoBin;$env:Path"
}

function Invoke-Checked {
    param(
        [Parameter(Mandatory = $true)]
        [string]$FilePath,
        [string[]]$Arguments = @()
    )
    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
}

function Test-Tools {
    if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
        Write-Host "[ERROR] 未检测到 pnpm，请先安装 Node.js 与 pnpm (如: corepack enable 或 npm install -g pnpm)。" -ForegroundColor Red
        exit 1
    }
    if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
        Write-Host "[ERROR] 未检测到 Rust/Cargo，请先安装 rustup: https://rustup.rs" -ForegroundColor Red
        exit 1
    }
}

function Install-Deps {
    & pnpm install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[WARN] --frozen-lockfile 安装失败，回退到 pnpm install..." -ForegroundColor Yellow
        Invoke-Checked "pnpm" @("install")
    }
}

function Show-Usage {
    Write-Host "用法: .\build.bat [build|dev|clean]  或  .\build.ps1 [build|dev|clean]"
    Write-Host "  build  (默认) 构建 Windows 生产安装包 (.msi / .exe)"
    Write-Host "  dev    启动桌面端开发热重载模式"
    Write-Host "  clean  清理 dist 与 Rust target 缓存"
}

switch ($Mode.ToLowerInvariant()) {
    "dev" {
        Test-Tools
        Write-Host "启动 jo仔 开发模式..." -ForegroundColor Cyan
        Install-Deps
        Invoke-Checked "pnpm" @("tauri", "dev")
    }
    "clean" {
        Write-Host "清理构建产物..." -ForegroundColor Cyan
        foreach ($target in @("dist", "src-tauri\target")) {
            if (Test-Path $target) {
                Remove-Item -Recurse -Force $target
            }
        }
        Write-Host "清理完成。" -ForegroundColor Green
    }
    { $_ -in @("build", "release") } {
        Test-Tools
        Write-Host "开始构建 jo仔 Windows 桌面安装包..." -ForegroundColor Cyan
        Install-Deps
        Invoke-Checked "pnpm" @("build")
        Invoke-Checked "pnpm" @("tauri", "build")
        Write-Host ""
        Write-Host "构建完成！产物位置：" -ForegroundColor Green
        $artifacts = @()
        $artifacts += Get-ChildItem -Path "src-tauri\target\release\bundle\msi\*.msi" -ErrorAction SilentlyContinue
        $artifacts += Get-ChildItem -Path "src-tauri\target\release\bundle\nsis\*.exe" -ErrorAction SilentlyContinue
        if ($artifacts.Count -gt 0) {
            foreach ($file in $artifacts) {
                $sizeMB = "{0:N2} MB" -f ($file.Length / 1MB)
                Write-Host ("  {0} ({1})" -f $file.FullName, $sizeMB)
            }
        } else {
            Write-Host "  (未在默认 bundle 目录找到 .msi / .exe，请检查上方构建日志)" -ForegroundColor Yellow
        }
    }
    { $_ -in @("help", "-h", "--help", "/?") } {
        Show-Usage
    }
    default {
        Show-Usage
        exit 1
    }
}
