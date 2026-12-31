use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::path::PathBuf;
use std::process::Command;
use std::sync::{
    atomic::{AtomicBool, AtomicI32, AtomicU64, Ordering},
    Arc, Mutex, OnceLock,
};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalSize, Manager, Size, WindowEvent,
};

#[derive(Debug, Serialize, Deserialize)]
pub struct CachedAssetResult {
    pub path: String,
    pub bytes: usize,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PetWindowState {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub visible: bool,
}

impl Default for PetWindowState {
    fn default() -> Self {
        Self {
            x: None,
            y: None,
            visible: true,
        }
    }
}

fn window_state_path(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?;
    fs::create_dir_all(&base).map_err(|e| e.to_string())?;
    Ok(base.join("window_state.json"))
}

fn load_window_state(app: &AppHandle) -> PetWindowState {
    if let Ok(path) = window_state_path(app) {
        if let Ok(content) = fs::read_to_string(path) {
            if let Ok(state) = serde_json::from_str::<PetWindowState>(&content) {
                return state;
            }
        }
    }
    PetWindowState::default()
}

fn save_window_state(app: &AppHandle, state: &PetWindowState) {
    if let Ok(path) = window_state_path(app) {
        if let Ok(json) = serde_json::to_string_pretty(state) {
            let _ = fs::write(path, json);
        }
    }
}

fn update_window_state<F: FnOnce(&mut PetWindowState)>(app: &AppHandle, f: F) {
    let mut cur = load_window_state(app);
    f(&mut cur);
    save_window_state(app, &cur);
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FfmpegResult {
    pub output_path: String,
    pub success: bool,
    pub message: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LocalAiProvider {
    pub id: String,
    pub name: String,
    pub command: String,
    pub path: String,
    pub available: bool,
    pub supports_image: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LocalAiResult {
    pub provider: String,
    pub output: String,
}

fn enriched_path_env() -> String {
    let mut dirs: Vec<PathBuf> = Vec::new();
    #[cfg(target_os = "macos")]
    {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/opt/homebrew/sbin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
    }
    if let Ok(home) = std::env::var("HOME") {
        let hp = PathBuf::from(&home);
        dirs.push(hp.join(".local/bin"));
        dirs.push(hp.join(".cargo/bin"));
        dirs.push(hp.join(".npm-global/bin"));
    }
    if let Ok(existing) = std::env::var("PATH") {
        for p in std::env::split_paths(&existing) {
            if !dirs.contains(&p) {
                dirs.push(p);
            }
        }
    }
    std::env::join_paths(dirs)
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|_| "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin".to_string())
}

fn resolve_executable(cmd: &str) -> Option<String> {
    let mut search_paths: Vec<PathBuf> = Vec::new();
    if let Ok(path_env) = std::env::var("PATH") {
        search_paths.extend(std::env::split_paths(&path_env));
    }
    if let Ok(home) = std::env::var("HOME") {
        let home_path = PathBuf::from(&home);
        search_paths.push(home_path.join(".local/bin"));
        search_paths.push(home_path.join(".cargo/bin"));
        search_paths.push(home_path.join(".npm-global/bin"));
    }
    #[cfg(target_os = "macos")]
    {
        search_paths.push(PathBuf::from("/opt/homebrew/bin"));
        search_paths.push(PathBuf::from("/usr/local/bin"));
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            search_paths.push(PathBuf::from(appdata).join("npm"));
        }
        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            search_paths.push(PathBuf::from(local_app).join("Programs"));
        }
    }

    let candidates: Vec<String> = if cfg!(target_os = "windows") {
        vec![
            format!("{cmd}.exe"),
            format!("{cmd}.cmd"),
            format!("{cmd}.bat"),
            cmd.to_string(),
        ]
    } else {
        vec![cmd.to_string()]
    };

    for dir in search_paths {
        for cand in &candidates {
            let full = dir.join(cand);
            if full.is_file() {
                return Some(full.to_string_lossy().to_string());
            }
        }
    }
    None
}

#[tauri::command]
fn detect_local_ai_providers() -> Vec<LocalAiProvider> {
    let specs = [
        ("agy", "Antigravity (本机已登录 · 支持 Nano Banana 精灵表)", "agy", true),
        ("codex", "Codex Desktop / CLI (本机已登录)", "codex", true),
        ("claude", "Claude Code CLI (本机已登录)", "claude", true),
        ("ollama", "Ollama 本地模型", "ollama", false),
    ];

    specs
        .iter()
        .map(|(id, name, cmd, supports_image)| {
            let resolved = resolve_executable(cmd);
            LocalAiProvider {
                id: (*id).to_string(),
                name: (*name).to_string(),
                command: (*cmd).to_string(),
                path: resolved.clone().unwrap_or_default(),
                available: resolved.is_some(),
                supports_image: *supports_image,
            }
        })
        .collect()
}

#[tauri::command]
async fn run_local_ai_prompt(
    provider: String,
    prompt: String,
    image_paths: Option<Vec<String>>,
) -> Result<LocalAiResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let cmd_name = match provider.as_str() {
            "agy" => "agy",
            "codex" => "codex",
            "claude" => "claude",
            "ollama" => "ollama",
            other => return Err(format!("Unsupported local AI provider: {other}")),
        };

        let bin_path = resolve_executable(cmd_name)
            .ok_or_else(|| format!("未在本机找到 `{cmd_name}` 命令，请确认已安装并在 PATH 中"))?;

        let images = image_paths.unwrap_or_default();
        let mut command = Command::new(&bin_path);
        command.env("PATH", enriched_path_env());

        match provider.as_str() {
            "agy" => {
                let full_prompt = if images.is_empty() {
                    prompt
                } else {
                    format!(
                        "请先阅读以下本地宠物照片文件并结合图片内容完成任务：\n{}\n\n{}",
                        images.join("\n"),
                        prompt
                    )
                };
                command.args(["--print", &full_prompt, "--print-timeout", "120s"]);
            }
            "codex" => {
                command.args(["exec", "--skip-git-repo-check"]);
                for img in &images {
                    command.args(["-i", img]);
                }
                command.arg("--");
                command.arg(&prompt);
            }
            "claude" => {
                let full_prompt = if images.is_empty() {
                    prompt
                } else {
                    format!(
                        "Please inspect these local pet image file paths: {}\n\n{}",
                        images.join(", "),
                        prompt
                    )
                };
                command.args(["-p", &full_prompt]);
            }
            "ollama" => {
                command.args(["run", "llama3.2", &prompt]);
            }
            _ => {}
        }

        let output = command
            .output()
            .map_err(|e| format!("启动本机 {cmd_name} 失败: {e}"))?;

        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();

        if !output.status.success() && stdout.is_empty() {
            return Err(format!(
                "本机 {cmd_name} 执行失败 ({}): {}",
                output.status,
                if stderr.is_empty() { "无错误输出" } else { &stderr }
            ));
        }

        Ok(LocalAiResult {
            provider,
            output: if stdout.is_empty() { stderr } else { stdout },
        })
    })
    .await
    .map_err(|e| format!("后台任务异常: {e}"))?
}

fn pets_root_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?;
    let dir = base.join("pets");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create pets dir: {e}"))?;
    Ok(dir)
}

fn sanitize_segment(seg: &str) -> Result<String, String> {
    let clean: String = seg
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_' || *c == '.')
        .collect();
    if clean.is_empty() || clean.contains("..") {
        return Err(format!("Invalid path segment: {seg}"));
    }
    Ok(clean)
}

#[tauri::command]
fn set_pet_click_through(app: AppHandle, _ignore: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("pet") {
        let _ = win.set_ignore_cursor_events(false);
    }
    Ok(())
}

#[tauri::command]
fn open_cache_dir(app: AppHandle) -> Result<(), String> {
    let dir = pets_root_dir(&app)?;
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("无法打开文件夹: {e}"))?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("无法打开文件夹: {e}"))?;
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|e| format!("无法打开文件夹: {e}"))?;
    }
    Ok(())
}

fn find_vision_cutout_bin() -> Option<PathBuf> {
    let candidates = [
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tools/vision_cutout"),
        PathBuf::from("tools/vision_cutout"),
    ];
    for p in candidates {
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

/// Pure-Rust cross-platform sprite cutout + Union-Box (`stable-slots`) alignment.
/// Works identically on Windows, Linux, and macOS with ZERO external dependencies:
/// 1. Auto-detects solid background color (white, chroma green #00FF00, magenta #FF00FF, etc.) from cell corners.
/// 2. BFS flood-fills ONLY exterior background connected to the 4 cell borders — enclosed white interiors
///    (sketchbooks, eyes, white clothes) are NEVER punched transparent!
/// 3. Applies 1-pixel edge softening & green/magenta chroma despill on boundary pixels.
/// 4. For sprite sheets, runs 2-pass Union-Box uniform-scale alignment so all frames share ONE identical scale,
///    zero horizontal drift, and preserved vertical bounce.
fn rust_cutout_cell(cell: &image::RgbaImage) -> (image::RgbaImage, (u32, u32, u32, u32)) {
    let (w, h) = cell.dimensions();
    if w < 4 || h < 4 {
        return (cell.clone(), (0, 0, w.saturating_sub(1), h.saturating_sub(1)));
    }

    // Sample 4 corners to detect solid backdrop color
    let corners = [(1, 1), (w - 2, 1), (1, h - 2), (w - 2, h - 2)];
    let (mut bg_r, mut bg_g, mut bg_b) = (0i32, 0i32, 0i32);
    for (cx, cy) in corners {
        let p = cell.get_pixel(cx, cy).0;
        bg_r += p[0] as i32;
        bg_g += p[1] as i32;
        bg_b += p[2] as i32;
    }
    bg_r /= 4;
    bg_g /= 4;
    bg_b /= 4;

    let is_green_bg = bg_g > 180 && bg_g - bg_r > 60 && bg_g - bg_b > 60;
    let is_magenta_bg = bg_r > 180 && bg_b > 180 && bg_r - bg_g > 60;
    let thresh: i32 = if is_green_bg || is_magenta_bg { 58 } else { 28 };

    let is_bg_pixel = |x: u32, y: u32| -> bool {
        let p = cell.get_pixel(x, y).0;
        if p[3] < 20 {
            return true;
        }
        let dr = (p[0] as i32 - bg_r).abs();
        let dg = (p[1] as i32 - bg_g).abs();
        let db = (p[2] as i32 - bg_b).abs();
        dr.max(dg).max(db) <= thresh
    };

    let total = (w * h) as usize;
    let mut exterior = vec![false; total];
    let mut queue = std::collections::VecDeque::with_capacity((w * 4 + h * 4) as usize);

    for x in 0..w {
        for y in [0, h - 1] {
            let idx = (y * w + x) as usize;
            if !exterior[idx] && is_bg_pixel(x, y) {
                exterior[idx] = true;
                queue.push_back((x, y));
            }
        }
    }
    for y in 0..h {
        for x in [0, w - 1] {
            let idx = (y * w + x) as usize;
            if !exterior[idx] && is_bg_pixel(x, y) {
                exterior[idx] = true;
                queue.push_back((x, y));
            }
        }
    }

    while let Some((x, y)) = queue.pop_front() {
        let neighbors = [
            if x > 0 { Some((x - 1, y)) } else { None },
            if x + 1 < w { Some((x + 1, y)) } else { None },
            if y > 0 { Some((x, y - 1)) } else { None },
            if y + 1 < h { Some((x, y + 1)) } else { None },
        ];
        for n in neighbors.into_iter().flatten() {
            let nidx = (n.1 * w + n.0) as usize;
            if !exterior[nidx] && is_bg_pixel(n.0, n.1) {
                exterior[nidx] = true;
                queue.push_back(n);
            }
        }
    }

    let mut out = image::RgbaImage::new(w, h);
    let (mut min_x, mut min_y, mut max_x, mut max_y) = (w, h, 0u32, 0u32);

    for y in 0..h {
        for x in 0..w {
            let idx = (y * w + x) as usize;
            if exterior[idx] {
                out.put_pixel(x, y, image::Rgba([0, 0, 0, 0]));
                continue;
            }
            let mut px = cell.get_pixel(x, y).0;
            // Check if this foreground pixel touches the exterior background for gentle anti-aliasing & despill
            let touches_bg = (x > 0 && exterior[idx - 1])
                || (x + 1 < w && exterior[idx + 1])
                || (y > 0 && exterior[idx - w as usize])
                || (y + 1 < h && exterior[idx + w as usize]);

            if touches_bg {
                if is_green_bg {
                    let rb_max = px[0].max(px[2]);
                    if px[1] > rb_max {
                        px[1] = rb_max;
                    }
                } else if is_magenta_bg {
                    let g = px[1];
                    if px[0] > g && px[2] > g {
                        px[0] = ((px[0] as u16 + g as u16) / 2) as u8;
                        px[2] = ((px[2] as u16 + g as u16) / 2) as u8;
                    }
                }
                let dr = (px[0] as i32 - bg_r).abs();
                let dg = (px[1] as i32 - bg_g).abs();
                let db = (px[2] as i32 - bg_b).abs();
                let dist = dr.max(dg).max(db);
                if dist < thresh + 24 {
                    px[3] = ((px[3] as i32 * 185) / 255) as u8;
                }
            }

            if px[3] > 20 {
                if x < min_x { min_x = x; }
                if x > max_x { max_x = x; }
                if y < min_y { min_y = y; }
                if y > max_y { max_y = y; }
            }
            out.put_pixel(x, y, image::Rgba(px));
        }
    }

    if max_x <= min_x || max_y <= min_y {
        return (out, (0, 0, w - 1, h - 1));
    }
    (out, (min_x, min_y, max_x, max_y))
}

fn rust_cutout_and_align(path: &PathBuf, is_sheet: bool, cols: u32, rows: u32) -> Result<(), String> {
    let src = image::open(path)
        .map_err(|e| format!("读取图片失败: {e}"))?
        .to_rgba8();
    let (src_w, src_h) = src.dimensions();

    if !is_sheet {
        let (cut, (min_x, min_y, max_x, max_y)) = rust_cutout_cell(&src);
        let bw = (max_x - min_x + 1).max(1);
        let bh = (max_y - min_y + 1).max(1);
        let cropped = image::imageops::crop_imm(&cut, min_x, min_y, bw, bh).to_image();

        let out_size = 512u32;
        let max_dim = (out_size as f32) * 0.86;
        let scale = (max_dim / bw as f32).min(max_dim / bh as f32);
        let dw = ((bw as f32) * scale).round().max(1.0) as u32;
        let dh = ((bh as f32) * scale).round().max(1.0) as u32;
        let resized = image::imageops::resize(
            &cropped,
            dw,
            dh,
            image::imageops::FilterType::Lanczos3,
        );

        let mut canvas = image::RgbaImage::new(out_size, out_size);
        let dx = ((out_size - dw) / 2) as i64;
        let dy = (out_size.saturating_sub(dh).saturating_sub((out_size as f32 * 0.05) as u32)) as i64;
        image::imageops::overlay(&mut canvas, &resized, dx, dy);
        canvas
            .save(path)
            .map_err(|e| format!("保存透明图失败: {e}"))?;
        return Ok(());
    }

    let c_count = cols.max(1);
    let r_count = rows.max(1);
    let cell_w = (src_w / c_count).max(1);
    let cell_h = (src_h / r_count).max(1);
    let cell_out = 384u32;

    // Pass 1: Cut out all cells and compute global Union Bounding Box (stable-slots)
    let mut cells: Vec<(u32, u32, image::RgbaImage, (u32, u32, u32, u32))> = Vec::new();
    let mut union_min_x = cell_w;
    let mut union_min_y = cell_h;
    let mut union_max_x = 0u32;
    let mut union_max_y = 0u32;

    for r in 0..r_count {
        for c in 0..c_count {
            let raw_cell =
                image::imageops::crop_imm(&src, c * cell_w, r * cell_h, cell_w, cell_h).to_image();
            let (cut, bounds) = rust_cutout_cell(&raw_cell);
            union_min_x = union_min_x.min(bounds.0);
            union_min_y = union_min_y.min(bounds.1);
            union_max_x = union_max_x.max(bounds.2);
            union_max_y = union_max_y.max(bounds.3);
            cells.push((r, c, cut, bounds));
        }
    }

    let union_w = (union_max_x.saturating_sub(union_min_x) + 1).max(1) as f32;
    let union_h = (union_max_y.saturating_sub(union_min_y) + 1).max(1) as f32;
    let max_dim = (cell_out as f32) * 0.86;
    let uniform_scale = (max_dim / union_w).min(max_dim / union_h);
    let base_x = ((cell_out as f32) - union_w * uniform_scale) / 2.0;
    let bottom_pad = (cell_out as f32) * 0.05;
    let base_top_y = (cell_out as f32) - bottom_pad - union_h * uniform_scale;

    // Pass 2: Composite all cells with identical uniform scale & exact union-box offsets
    let mut sheet_out = image::RgbaImage::new(cell_out * c_count, cell_out * r_count);
    for (r, c, cut, (min_x, min_y, max_x, max_y)) in cells {
        let bw = (max_x - min_x + 1).max(1);
        let bh = (max_y - min_y + 1).max(1);
        let cropped = image::imageops::crop_imm(&cut, min_x, min_y, bw, bh).to_image();
        let dw = ((bw as f32) * uniform_scale).round().max(1.0) as u32;
        let dh = ((bh as f32) * uniform_scale).round().max(1.0) as u32;
        let resized = image::imageops::resize(
            &cropped,
            dw,
            dh,
            image::imageops::FilterType::Lanczos3,
        );
        let dx = (c * cell_out) as f32 + base_x + ((min_x - union_min_x) as f32) * uniform_scale;
        let dy = (r * cell_out) as f32 + base_top_y + ((min_y - union_min_y) as f32) * uniform_scale;
        image::imageops::overlay(&mut sheet_out, &resized, dx.round() as i64, dy.round() as i64);
    }

    sheet_out
        .save(path)
        .map_err(|e| format!("保存透明精灵表失败: {e}"))?;
    Ok(())
}

/// Hairline-accurate transparent cutout:
/// - macOS: uses Apple Vision (`VNGenerateForegroundInstanceMaskRequest`) + border flood-fill + Union-Box alignment
/// - Windows / Linux (or fallback): uses built-in pure-Rust border flood-fill + chroma despill + Union-Box alignment
fn run_smart_cutout(path: &PathBuf, is_sheet: bool, cols: u32, rows: u32) {
    let tmp = path.with_extension("vision.png");
    if let Some(bin) = find_vision_cutout_bin() {
        let mut cmd = Command::new(bin);
        if is_sheet {
            cmd.args([
                "sheet",
                path.to_str().unwrap_or_default(),
                tmp.to_str().unwrap_or_default(),
                &cols.to_string(),
                &rows.to_string(),
            ]);
        } else {
            cmd.args([
                "single",
                path.to_str().unwrap_or_default(),
                tmp.to_str().unwrap_or_default(),
            ]);
        }
        if let Ok(res) = cmd.output() {
            if res.status.success() && tmp.exists() {
                let _ = fs::rename(&tmp, path);
                return;
            }
        }
    }

    // Pure-Rust cross-platform cutout + Union-Box alignment (zero external dependencies on Windows & Linux!)
    let _ = rust_cutout_and_align(path, is_sheet, cols, rows);
}

/// Instant 0.3s Apple Vision foreground cutout on a user-uploaded real photo
/// so the pet/kid appears on the desktop immediately with 100% real-photo fidelity and true alpha transparency.
#[tauri::command]
async fn cutout_uploaded_photo(
    app: AppHandle,
    pet_id: String,
    input_filename: String,
    output_filename: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe_pet = sanitize_segment(&pet_id)?;
        let safe_in = sanitize_segment(&input_filename)?;
        let safe_out = sanitize_segment(&output_filename)?;
        let pet_dir = pets_root_dir(&app)?.join(&safe_pet);
        let in_path = pet_dir.join(&safe_in);
        let out_path = pet_dir.join(&safe_out);
        if !in_path.exists() {
            return Err("未找到上传的照片文件".to_string());
        }
        fs::copy(&in_path, &out_path).map_err(|e| e.to_string())?;
        run_smart_cutout(&out_path, false, 1, 1);
        Ok(out_path.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("抠图任务异常: {e}"))?
}

/// Codex hatch-pet style generator: generates an action-adaptive animation sprite sheet
/// (2x2 = 4 frames, 3x2 = 6 frames, or 4x2 = 8 frames) via either local `codex` (GPT-Image)
/// or `agy` (Nano Banana), then slices each cell and applies Apple Vision hairline-accurate
/// transparent cutout + bottom-center alignment.
#[tauri::command]
async fn hatch_sprite_sheet_with_agy(
    app: AppHandle,
    provider: Option<String>,
    pet_id: String,
    pet_name: String,
    breed: String,
    action_id: String,
    prompt: String,
    ref_paths: Vec<String>,
    cols: Option<u32>,
    rows: Option<u32>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let grid_cols = cols.unwrap_or(3).clamp(1, 8);
        let grid_rows = rows.unwrap_or(2).clamp(1, 8);
        let total_frames = grid_cols * grid_rows;
        let aspect_desc = match (grid_cols, grid_rows) {
            (2, 2) => "1:1 正方形",
            (4, 2) => "2:1 横版",
            _ => "3:2 横版",
        };

        let engine = provider.unwrap_or_else(|| "codex".to_string());
        let cmd_name = if engine == "codex" { "codex" } else { "agy" };
        let bin_path = resolve_executable(cmd_name)
            .ok_or_else(|| format!("未在本机找到 `{cmd_name}` 命令，请确认已安装"))?;

        let safe_pet = sanitize_segment(&pet_id)?;
        let safe_action = sanitize_segment(&action_id)?;
        let pet_dir = pets_root_dir(&app)?.join(&safe_pet);
        fs::create_dir_all(&pet_dir).map_err(|e| e.to_string())?;

        let out_file = pet_dir.join(format!("sprite_{safe_action}.png"));
        // Always write to a fresh temp target so re-hatching can NEVER silently succeed
        // by returning the old file if the AI command fails or writes elsewhere!
        let new_file = pet_dir.join(format!("sprite_{safe_action}.new.png"));
        let _ = fs::remove_file(&new_file);

        let mut all_refs = ref_paths.clone();
        // Only fall back to anchor_sitting.png if no raw reference photos were provided
        // (avoid injecting a cropped/close-up cutout that can dilute facial identity!)
        if all_refs.is_empty() {
            let idle_cutout = pet_dir.join("anchor_sitting.png");
            if idle_cutout.exists() {
                all_refs.push(idle_cutout.to_string_lossy().to_string());
            }
        }

        let face_guidance = if safe_action == "idle_sleep" {
            "1. 当前为睡觉闭眼动作：若参考图中有闭眼睡觉照，必须优先还原该睡觉照的真实圆润脸型轮廓、闭眼睫毛、鼻型与嘴唇；"
        } else {
            "1. 当前为清醒睁眼动作：务必综合参考所有清醒睁眼的正面/微侧参考照片来精准锁定同一人物的真实五官、眼型、脸型轮廓与神态（忽略闭眼睡照中的闭眼状态）；"
        };

        let bg_requirement = if cfg!(target_os = "macos") && find_vision_cutout_bin().is_some() {
            "纯白干净背景"
        } else {
            "纯亮绿幕背景（#00FF00，主体与衣物不要带亮绿色）"
        };

        let mut command = Command::new(&bin_path);
        command.env("PATH", enriched_path_env());
        if cmd_name == "codex" {
            let full_prompt = format!(
                "请使用你内置的图片生成/编辑能力，综合参考附带的全部「{}」（{}）参考照片：\n\
                {}\n\
                2. 穿搭和整体造型以参考图中最清晰完整的服装照保持统一；\n\
                3. 100% 锁定同一人物/宠物的真实脸型比例、五官特征和真实头身比（严禁把头画得过大、严禁画成大头 Q 版或头重脚轻的比例，不要拉长脸型、不要脸盲化或画畸形手脚）。\n\
                生成 1 张 {} {}×{} 动画精灵表 PNG（{}列×{}行={}个等大正方形格子，无网格线、无边框、无文字、无编号、{}）：\n{}\n\n\
                请把最终生成的 PNG 图片文件直接保存到精确路径：{}\n完成后简短回复 DONE。",
                pet_name,
                breed,
                face_guidance,
                aspect_desc,
                grid_cols,
                grid_rows,
                grid_cols,
                grid_rows,
                total_frames,
                bg_requirement,
                prompt,
                new_file.display()
            );
            command.args([
                "exec",
                "--skip-git-repo-check",
                "--dangerously-bypass-approvals-and-sandbox",
            ]);
            for r in &all_refs {
                command.args(["-i", r]);
            }
            command.arg("--");
            command.arg(&full_prompt);
        } else {
            let full_prompt = format!(
                "请使用你内置的 image-generator (Nano Banana) 子代理，综合参考以下全部本地照片中「{}」（{}）的真实外貌特征（若其中有与当前动作/神态直接对应的照片，如睡觉闭眼照，务必优先还原该照片的真实脸型轮廓与闭眼五官；穿搭以最完整清晰的参考图为准，严禁拉长脸型或脸盲化）：\n{}\n\n\
                生成 1 张 {} {}×{} 动画精灵表 PNG（{}列×{}行={}个等大正方形格子，无网格线、无边框、无文字、无编号、{}）：\n{}\n\n\
                将生成的 PNG 文件直接复制到精确路径：{}\n完成后简短回复 DONE。",
                pet_name,
                breed,
                all_refs.join("\n"),
                aspect_desc,
                grid_cols,
                grid_rows,
                grid_cols,
                grid_rows,
                total_frames,
                bg_requirement,
                prompt,
                new_file.display()
            );
            command.args([
                "--print",
                &full_prompt,
                "--dangerously-skip-permissions",
                "--print-timeout",
                "240s",
            ]);
        }

        let mut child = command
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| format!("启动 {cmd_name} 孵化精灵表失败: {e}"))?;

        let start_time = std::time::Instant::now();
        loop {
            match child.try_wait() {
                Ok(Some(_)) => break,
                Ok(None) => {
                    let elapsed = start_time.elapsed().as_secs();
                    let _ = app.emit(
                        "minijo:action-tick",
                        serde_json::json!({
                            "actionId": action_id,
                            "elapsedSec": elapsed
                        }),
                    );
                    std::thread::sleep(Duration::from_secs(1));
                }
                Err(e) => return Err(format!("等待 {cmd_name} 失败: {e}")),
            }
        }

        let output = child.wait_with_output().map_err(|e| e.to_string())?;
        if !new_file.exists() {
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let combined = format!(
                "exit={} | stderr: {} | stdout: {}",
                output.status,
                stderr.chars().rev().take(600).collect::<String>().chars().rev().collect::<String>(),
                stdout.chars().rev().take(600).collect::<String>().chars().rev().collect::<String>(),
            );
            return Err(format!("{cmd_name} 未生成新文件 {} — {combined}", new_file.display()));
        }

        // Apply Apple Vision + border flood-fill cutout to EVERY cell of the grid & align via union box!
        run_smart_cutout(&new_file, true, grid_cols, grid_rows);
        // Keep a backup of the previous version so the user can 1-click roll back if a re-hatch is worse
        if out_file.exists() {
            let prev_file = pet_dir.join(format!("sprite_{safe_action}.prev.png"));
            let _ = fs::copy(&out_file, &prev_file);
        }
        fs::rename(&new_file, &out_file)
            .map_err(|e| format!("保存新精灵表失败: {e}"))?;

        // When hatching `idle_sit`, automatically extract Frame 0 (top-left cell) as `anchor_sitting.png`
        // so the pet's cover thumbnail & sitting anchor always match the clean sitting sprite!
        if safe_action == "idle_sit" {
            let anchor_out = pet_dir.join("anchor_sitting.png");
            let anchor_tmp = pet_dir.join("anchor_sitting.cover.png");
            let crop_filter = format!("crop=iw/{grid_cols}:ih/{grid_rows}:0:0");
            if let Ok(res) = Command::new("ffmpeg")
                .env("PATH", enriched_path_env())
                .args([
                    "-y",
                    "-i",
                    out_file.to_str().unwrap_or_default(),
                    "-vf",
                    &crop_filter,
                    "-frames:v",
                    "1",
                    anchor_tmp.to_str().unwrap_or_default(),
                ])
                .output()
            {
                if res.status.success() && anchor_tmp.exists() {
                    let _ = fs::rename(&anchor_tmp, &anchor_out);
                }
            }
        }

        Ok(out_file.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("后台孵化任务异常: {e}"))?
}

#[tauri::command]
fn restore_prev_sprite_sheet(
    app: AppHandle,
    pet_id: String,
    action_id: String,
) -> Result<String, String> {
    let safe_pet = sanitize_segment(&pet_id)?;
    let safe_action = sanitize_segment(&action_id)?;
    let pet_dir = pets_root_dir(&app)?.join(&safe_pet);
    let out_file = pet_dir.join(format!("sprite_{safe_action}.png"));
    let prev_file = pet_dir.join(format!("sprite_{safe_action}.prev.png"));
    if !prev_file.exists() {
        return Err("没有可还原的上一版素材".to_string());
    }
    let tmp_swap = pet_dir.join(format!("sprite_{safe_action}.swap.png"));
    if out_file.exists() {
        let _ = fs::rename(&out_file, &tmp_swap);
    }
    fs::rename(&prev_file, &out_file).map_err(|e| format!("还原上一版失败: {e}"))?;
    if tmp_swap.exists() {
        let _ = fs::rename(&tmp_swap, &prev_file);
    }
    Ok(out_file.to_string_lossy().to_string())
}

#[tauri::command]
fn set_pet_always_on_top(app: AppHandle, on_top: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("pet") {
        win.set_always_on_top(on_top)
            .map_err(|e| format!("set_always_on_top failed: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn resize_pet_window(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("pet") {
        win.set_size(Size::Logical(LogicalSize { width, height }))
            .map_err(|e| format!("set_size failed: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn open_studio_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("studio") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
    Ok(())
}

#[tauri::command]
fn is_pet_window_visible(app: AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("pet") {
        Ok(win.is_visible().unwrap_or(true))
    } else {
        Ok(false)
    }
}

#[tauri::command]
fn toggle_pet_window(app: AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("pet") {
        let visible = win.is_visible().unwrap_or(true);
        if visible {
            win.hide().map_err(|e| e.to_string())?;
            update_window_state(&app, |s| s.visible = false);
            let _ = app.emit("minijo:pet-visibility", serde_json::json!({ "visible": false }));
            Ok(false)
        } else {
            win.show().map_err(|e| e.to_string())?;
            update_window_state(&app, |s| s.visible = true);
            let _ = app.emit("minijo:pet-visibility", serde_json::json!({ "visible": true }));
            Ok(true)
        }
    } else {
        Ok(false)
    }
}

#[tauri::command]
fn hide_pet_window(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("pet") {
        win.hide().map_err(|e| e.to_string())?;
        update_window_state(&app, |s| s.visible = false);
        let _ = app.emit("minijo:pet-visibility", serde_json::json!({ "visible": false }));
    }
    Ok(())
}

#[tauri::command]
fn reset_pet_position(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("pet") {
        let _ = win.center();
        let _ = win.show();
        let pos = win.outer_position().ok();
        update_window_state(&app, |s| {
            s.visible = true;
            if let Some(p) = pos {
                s.x = Some(p.x);
                s.y = Some(p.y);
            }
        });
        let _ = app.emit("minijo:pet-visibility", serde_json::json!({ "visible": true }));
    }
    Ok(())
}

/// Exports a pet profile + all its cached local assets into a portable `.minijo.zip` archive.
#[tauri::command]
async fn export_pet_bundle(
    app: AppHandle,
    pet_id: String,
    pet_meta_json: String,
    dest_zip_path: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe_pet = sanitize_segment(&pet_id)?;
        let pet_dir = pets_root_dir(&app)?.join(&safe_pet);
        fs::create_dir_all(&pet_dir).map_err(|e| e.to_string())?;

        // Write portable pet_bundle.json right into the pet folder before zipping
        let meta_file = pet_dir.join("pet_bundle.json");
        fs::write(&meta_file, &pet_meta_json).map_err(|e| format!("写入宠物配置失败: {e}"))?;

        let dest = PathBuf::from(&dest_zip_path);
        if dest.exists() {
            let _ = fs::remove_file(&dest);
        }

        #[cfg(not(target_os = "windows"))]
        let output = Command::new("zip")
            .current_dir(&pet_dir)
            .args(["-r", "-q", dest.to_str().unwrap_or_default(), "."])
            .output();

        #[cfg(target_os = "windows")]
        let output = Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                &format!(
                    "Compress-Archive -Path '{}\\*' -DestinationPath '{}' -Force",
                    pet_dir.display(),
                    dest.display()
                ),
            ])
            .output();

        match output {
            Ok(res) if res.status.success() && dest.exists() => {
                Ok(dest.to_string_lossy().to_string())
            }
            Ok(res) => Err(format!(
                "打包导出失败: {}",
                String::from_utf8_lossy(&res.stderr)
            )),
            Err(e) => Err(format!("无法启动压缩命令: {e}")),
        }
    })
    .await
    .map_err(|e| format!("导出任务异常: {e}"))?
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ImportedPetBundle {
    pub pet_id: String,
    pub pet_dir: String,
    pub pet_meta_json: String,
}

/// Imports a `.minijo.zip` archive into a fresh local pet directory and returns its metadata + directory.
#[tauri::command]
async fn import_pet_bundle(app: AppHandle, zip_path: String) -> Result<ImportedPetBundle, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let src = PathBuf::from(&zip_path);
        if !src.exists() {
            return Err("未找到要导入的宠物压缩包".to_string());
        }

        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let new_pet_id = format!("pet-imp-{ts}");
        let pet_dir = pets_root_dir(&app)?.join(&new_pet_id);
        fs::create_dir_all(&pet_dir).map_err(|e| e.to_string())?;

        #[cfg(not(target_os = "windows"))]
        let output = Command::new("unzip")
            .args([
                "-o",
                "-q",
                src.to_str().unwrap_or_default(),
                "-d",
                pet_dir.to_str().unwrap_or_default(),
            ])
            .output();

        #[cfg(target_os = "windows")]
        let output = Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                &format!(
                    "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
                    src.display(),
                    pet_dir.display()
                ),
            ])
            .output();

        match output {
            Ok(res) if res.status.success() => {}
            Ok(res) => {
                let _ = fs::remove_dir_all(&pet_dir);
                return Err(format!(
                    "解压宠物包失败: {}",
                    String::from_utf8_lossy(&res.stderr)
                ));
            }
            Err(e) => {
                let _ = fs::remove_dir_all(&pet_dir);
                return Err(format!("无法启动解压命令: {e}"));
            }
        }

        let meta_file = pet_dir.join("pet_bundle.json");
        if !meta_file.exists() {
            let _ = fs::remove_dir_all(&pet_dir);
            return Err("压缩包中缺少 pet_bundle.json，不是有效的 jo仔 宠物包".to_string());
        }

        let pet_meta_json =
            fs::read_to_string(&meta_file).map_err(|e| format!("读取宠物配置失败: {e}"))?;

        Ok(ImportedPetBundle {
            pet_id: new_pet_id,
            pet_dir: pet_dir.to_string_lossy().to_string(),
            pet_meta_json,
        })
    })
    .await
    .map_err(|e| format!("导入任务异常: {e}"))?
}

#[derive(Debug, Serialize, Deserialize)]
pub struct MenuPetItem {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ContextMenuState {
    pub active_pet_id: String,
    pub active_species: String,
    pub available_actions: Vec<String>,
    pub pets: Vec<MenuPetItem>,
    pub scale: f64,
    pub flip_x: bool,
    pub always_on_top: bool,
    pub click_through: bool,
    pub auto_idle: bool,
}

fn build_action_submenu(
    app: &AppHandle,
    title: &str,
    items: &[(&str, &str)],
    available: &std::collections::HashSet<String>,
) -> Result<Submenu<tauri::Wry>, String> {
    let mut created: Vec<MenuItem<tauri::Wry>> = Vec::with_capacity(items.len());
    for (id, label) in items {
        let enabled = available.is_empty() || available.contains(*id);
        let mi = MenuItem::with_id(app, format!("ctx:act:{id}"), *label, enabled, None::<&str>)
            .map_err(|e| e.to_string())?;
        created.push(mi);
    }
    let refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = created
        .iter()
        .map(|i| i as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();
    Submenu::with_items(app, title, true, &refs).map_err(|e| e.to_string())
}

/// Shows a native OS context menu tailored to the active character's species (cat / dog / kid).
#[tauri::command]
fn show_pet_context_menu(app: AppHandle, state: ContextMenuState) -> Result<(), String> {
    let win = app
        .get_webview_window("pet")
        .ok_or_else(|| "Pet window not found".to_string())?;

    let (interact_list, cozy_list, play_list, posture_list): (
        Vec<(&str, &str)>,
        Vec<(&str, &str)>,
        Vec<(&str, &str)>,
        Vec<(&str, &str)>,
    ) = match state.active_species.as_str() {
        "kid" => (
            vec![
                ("wave", "挥手打招呼"),
                ("head_pat", "开心摸头杀"),
                ("finger_heart", "比心发射"),
                ("clap_hands", "拍手鼓掌"),
                ("ask_hug", "张手要抱抱"),
                ("puff_cheeks", "鼓腮帮子卖萌"),
                ("head_tilt", "好奇歪头"),
                ("lean_in", "凑近贴贴"),
            ],
            vec![
                ("stretch", "大伸懒腰"),
                ("yawn", "打大哈欠"),
                ("drawing", "认真涂鸦画画"),
                ("drink_milk", "咕嘟喝牛奶"),
                ("eat", "吃小零食"),
            ],
            vec![
                ("typing", "陪你敲键盘"),
                ("gaming", "掏手柄打游戏"),
                ("peek_screen", "偷看屏幕"),
                ("happy_spin", "开心转圈圈"),
                ("cool_shades", "戴墨镜耍酷"),
                ("cheer_jump", "欢呼跳起来"),
                ("happy_wiggle", "开心摇摆"),
                ("startle", "吓了一跳"),
                ("dangle", "被拎起晃脚丫"),
                ("drag_right", "向右拖拽小跑"),
                ("drag_left", "向左拖拽小跑"),
            ],
            vec![
                ("idle_sit", "乖巧坐好"),
                ("idle_lie", "趴着翘脚丫"),
                ("idle_sleep", "盖被甜甜睡"),
            ],
        ),
        "dog" => (
            vec![
                ("wave", "挥爪打招呼"),
                ("give_paw", "握手给爪"),
                ("head_pat", "享受摸头"),
                ("ear_perk", "竖耳倾听"),
                ("head_tilt", "好奇歪头"),
                ("lean_in", "凑近贴贴"),
                ("belly_up", "翻肚皮撒娇"),
            ],
            vec![
                ("stretch", "大伸懒腰"),
                ("yawn", "打大哈欠"),
                ("shake_off", "甩甩毛发"),
                ("chin_rest", "下巴贴桌"),
                ("eat", "炫小零食"),
            ],
            vec![
                ("play_bow", "玩耍鞠躬"),
                ("fetch_ball", "叼球求扔"),
                ("typing", "陪你敲键盘"),
                ("gaming", "掏手柄打游戏"),
                ("peek_screen", "偷看屏幕"),
                ("chase_tail", "追自己尾巴"),
                ("zoomies", "突然跑酷撒欢"),
                ("happy_wiggle", "开心摇摆"),
                ("startle", "吓了一跳"),
                ("dangle", "悬空晃爪"),
                ("drag_right", "向右拖拽奔跑"),
                ("drag_left", "向左拖拽奔跑"),
            ],
            vec![
                ("idle_sit", "端坐发呆"),
                ("idle_lie", "慵懒趴着"),
                ("idle_sleep", "蜷缩打盹"),
            ],
        ),
        _ => (
            vec![
                ("wave", "挥爪打招呼"),
                ("head_pat", "享受摸头"),
                ("head_tilt", "好奇歪头"),
                ("slow_blink", "信任慢眨眼"),
                ("head_bump", "用头蹭蹭"),
                ("lean_in", "凑近贴贴"),
                ("belly_up", "翻肚皮撒娇"),
            ],
            vec![
                ("stretch", "大伸懒腰"),
                ("yawn", "打大哈欠"),
                ("groom", "舔爪洗脸"),
                ("knead", "咕噜踩奶"),
                ("chin_rest", "下巴贴桌"),
                ("shake_off", "甩甩毛发"),
                ("eat", "炫小零食"),
            ],
            vec![
                ("typing", "陪你敲键盘"),
                ("gaming", "掏手柄打游戏"),
                ("peek_screen", "偷看屏幕"),
                ("chase_tail", "追自己尾巴"),
                ("pounce", "蓄力飞扑"),
                ("zoomies", "突然跑酷撒欢"),
                ("happy_wiggle", "开心摇摆"),
                ("startle", "吓了一跳"),
                ("dangle", "悬空晃爪"),
                ("drag_right", "向右拖拽奔跑"),
                ("drag_left", "向左拖拽奔跑"),
            ],
            vec![
                ("idle_sit", "端坐发呆"),
                ("idle_lie", "慵懒趴着"),
                ("idle_sleep", "蜷缩打盹"),
            ],
        ),
    };

    let available_set: std::collections::HashSet<String> =
        state.available_actions.into_iter().collect();

    let interact_sub = build_action_submenu(&app, "亲密互动", &interact_list, &available_set)?;
    let cozy_sub = build_action_submenu(&app, "日常治愈", &cozy_list, &available_set)?;
    let play_sub = build_action_submenu(&app, "办公与玩耍", &play_list, &available_set)?;
    let posture_sub = build_action_submenu(&app, "切换姿势", &posture_list, &available_set)?;

    // 3. Switch Pet submenu
    let mut pet_items: Vec<CheckMenuItem<tauri::Wry>> = Vec::new();
    for p in &state.pets {
        let item = CheckMenuItem::with_id(
            &app,
            format!("ctx:pet:{}", p.id),
            &p.name,
            true,
            p.id == state.active_pet_id,
            None::<&str>,
        )
        .map_err(|e| e.to_string())?;
        pet_items.push(item);
    }
    let pet_refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = pet_items
        .iter()
        .map(|i| i as &dyn tauri::menu::IsMenuItem<tauri::Wry>)
        .collect();
    let pets_sub = Submenu::with_items(&app, "切换宠物", true, &pet_refs)
        .map_err(|e| e.to_string())?;

    // 4. Scale submenu
    let s70 = CheckMenuItem::with_id(&app, "ctx:scale:0.7", "迷你 (70%)", true, (state.scale - 0.7).abs() < 0.08, None::<&str>).map_err(|e| e.to_string())?;
    let s100 = CheckMenuItem::with_id(&app, "ctx:scale:1.0", "标准 (100%)", true, (state.scale - 1.0).abs() < 0.08, None::<&str>).map_err(|e| e.to_string())?;
    let s125 = CheckMenuItem::with_id(&app, "ctx:scale:1.25", "放大 (125%)", true, (state.scale - 1.25).abs() < 0.08, None::<&str>).map_err(|e| e.to_string())?;
    let s150 = CheckMenuItem::with_id(&app, "ctx:scale:1.5", "超大 (150%)", true, (state.scale - 1.5).abs() < 0.08, None::<&str>).map_err(|e| e.to_string())?;
    let scale_sub = Submenu::with_items(&app, "缩放大小", true, &[&s70, &s100, &s125, &s150])
        .map_err(|e| e.to_string())?;

    // 5. Window & Behavior toggles
    let sep1 = PredefinedMenuItem::separator(&app).map_err(|e| e.to_string())?;
    let flip_item = CheckMenuItem::with_id(&app, "ctx:toggle:flip_x", "水平翻转朝向", true, state.flip_x, None::<&str>).map_err(|e| e.to_string())?;
    let top_item = CheckMenuItem::with_id(&app, "ctx:toggle:always_on_top", "始终置顶", true, state.always_on_top, None::<&str>).map_err(|e| e.to_string())?;
    let idle_item = CheckMenuItem::with_id(&app, "ctx:toggle:auto_idle", "自主生命感待机", true, state.auto_idle, None::<&str>).map_err(|e| e.to_string())?;
    let reset_pos = MenuItem::with_id(&app, "ctx:reset_pos", "重置位置到屏幕中央", true, None::<&str>).map_err(|e| e.to_string())?;

    let sep2 = PredefinedMenuItem::separator(&app).map_err(|e| e.to_string())?;
    let open_studio_item = MenuItem::with_id(&app, "ctx:open_studio", "打开控制中心 / 宠物工坊", true, None::<&str>).map_err(|e| e.to_string())?;
    let hide_item = MenuItem::with_id(&app, "ctx:hide_pet", "隐藏这个宠物", true, None::<&str>).map_err(|e| e.to_string())?;
    let quit_item = MenuItem::with_id(&app, "ctx:quit", "退出 jo仔", true, None::<&str>).map_err(|e| e.to_string())?;

    let menu = Menu::with_items(
        &app,
        &[
            &interact_sub,
            &cozy_sub,
            &play_sub,
            &posture_sub,
            &pets_sub,
            &scale_sub,
            &sep1,
            &flip_item,
            &top_item,
            &idle_item,
            &reset_pos,
            &sep2,
            &open_studio_item,
            &hide_item,
            &quit_item,
        ],
    )
    .map_err(|e| e.to_string())?;

    win.popup_menu(&menu).map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AgyAnchorsResult {
    pub sitting_path: Option<String>,
    pub lying_path: Option<String>,
    pub sleeping_path: Option<String>,
    pub log: String,
}

/// Uses local Antigravity (`agy`) with its built-in Nano Banana image-generator
/// to generate 3 transparent anchor poses on a background worker thread with live progress events.
#[tauri::command]
async fn generate_pet_anchors_with_agy(
    app: AppHandle,
    pet_id: String,
    pet_name: String,
    species: String,
    style: Option<String>,
    breed: String,
    ref_paths: Vec<String>,
) -> Result<AgyAnchorsResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bin_path = resolve_executable("agy")
            .ok_or_else(|| "未在本机找到 `agy` 命令，请确认已安装 Antigravity CLI".to_string())?;

        let safe_pet = sanitize_segment(&pet_id)?;
        let pet_dir = pets_root_dir(&app)?.join(&safe_pet);
        fs::create_dir_all(&pet_dir).map_err(|e| e.to_string())?;

        let sit_out = pet_dir.join("anchor_sitting.png");
        let lie_out = pet_dir.join("anchor_lying.png");
        let sleep_out = pet_dir.join("anchor_sleeping.png");
        let render_style = style.unwrap_or_else(|| "realistic".to_string());

        let style_rule = if render_style == "realistic" {
            if species == "kid" {
                "【极高还原写实摄影风格（严禁卡通化/严禁3D盲盒娃娃脸）】必须像真实高清影楼棚拍照片一样，100%忠实保留参考照片中小朋友的真实五官、脸型、眼睛、眉毛、鼻子、嘴巴、发型、肤色和所穿衣服的每一个细节。"
            } else {
                "【极高还原写实摄影风格（严禁卡通化/严禁3D玩具风）】必须像真实高清宠物影楼棚拍照片一样，100%忠实保留参考照片中这只真实宠物的毛发质感、不对称花纹、脸部斑块、瞳色、鼻色、耳型和体型比例。"
            }
        } else if species == "kid" {
            "【高还原轻Q版风格】保持可爱轻盈的2.5D大头比例，但必须一眼就能认出是参考照片中的同一个小朋友，严格保留其真实发型、五官神态、笑容与衣服配色。"
        } else {
            "【高还原轻Q版风格】保持可爱柔和画风，但必须严格保留参考照片中宠物的真实毛色分布、花纹特征、耳型与瞳色。"
        };

        let prompt = if species == "kid" {
            format!(
                "请使用你内置的 image-generator (Nano Banana) 子代理，先仔细观察以下本地小朋友照片：\n{}\n\n\
                {}\n\
                为这位名叫「{}」的小朋友（{}）依次生成 3 张纯白色背景（#FFFFFF）、全身完整居中、无投影、边缘清晰的高清 PNG 立绘（先生成第 1 张端坐图，再用原图+第 1 张端坐图作为参考生成第 2、3 张以确保三张图完全是同一个人），并将文件直接复制到以下精确路径：\n\
                1. 乖巧端坐微笑正面姿势 -> {}\n\
                2. 趴在桌上翘脚丫托腮姿势 -> {}\n\
                3. 盖着小被子闭眼甜甜午睡姿势 -> {}\n\n\
                完成后简短回复 DONE。",
                ref_paths.join("\n"),
                style_rule,
                pet_name,
                breed,
                sit_out.display(),
                lie_out.display(),
                sleep_out.display()
            )
        } else {
            format!(
                "请使用你内置的 image-generator (Nano Banana) 子代理，先仔细观察以下本地宠物照片：\n{}\n\n\
                {}\n\
                为这只名叫「{}」的 {}（{}）依次生成 3 张纯白色背景（#FFFFFF）、全身完整居中、无投影、边缘清晰的高清 PNG（先生成第 1 张端坐图，再用原图+第 1 张端坐图作为参考生成第 2、3 张以确保三张图毛纹100%一致），并将文件直接复制到以下精确路径：\n\
                1. 端坐正面姿势 -> {}\n\
                2. 慵懒趴着姿势 -> {}\n\
                3. 蜷缩打盹睡觉姿势 -> {}\n\n\
                完成后简短回复 DONE。",
                ref_paths.join("\n"),
                style_rule,
                pet_name,
                species,
                breed,
                sit_out.display(),
                lie_out.display(),
                sleep_out.display()
            )
        };

        let _ = app.emit(
            "minijo:gen-progress",
            serde_json::json!({
                "stage": "第 1 步：启动本机 agy (Nano Banana) 生图",
                "percent": 12,
                "detail": "正在后台调用 Nano Banana 生成 3 张基础姿势图（应用可正常操作）…"
            }),
        );

        let mut child = Command::new(&bin_path)
            .args([
                "--print",
                &prompt,
                "--dangerously-skip-permissions",
                "--print-timeout",
                "300s",
            ])
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| format!("调用本机 agy 生图失败: {e}"))?;

        let start_time = std::time::Instant::now();
        loop {
            match child.try_wait() {
                Ok(Some(_)) => break,
                Ok(None) => {
                    let elapsed = start_time.elapsed().as_secs();
                    let ready = [&sit_out, &lie_out, &sleep_out]
                        .iter()
                        .filter(|p| p.exists())
                        .count();
                    let pct = (15 + ready * 25 + ((elapsed as usize).min(40) / 2)).min(92);
                    let _ = app.emit(
                        "minijo:gen-progress",
                        serde_json::json!({
                            "stage": format!("正在生成基础三姿势 ({ready}/3) · 已耗时 {elapsed}s"),
                            "percent": pct,
                            "detail": if ready == 0 {
                                "Nano Banana 正在分析照片特征并绘制第 1 张端坐姿势图…".to_string()
                            } else {
                                format!("已完成 {ready}/3 张基础姿势图，正在继续生成剩余姿势…")
                            }
                        }),
                    );
                    std::thread::sleep(Duration::from_secs(1));
                }
                Err(e) => return Err(format!("等待 agy 进程失败: {e}")),
            }
        }

        let output = child
            .wait_with_output()
            .map_err(|e| format!("读取 agy 输出失败: {e}"))?;

        let log = format!(
            "{}\n{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        )
        .trim()
        .to_string();

        let _ = app.emit(
            "minijo:gen-progress",
            serde_json::json!({
                "stage": "正在自动透明抠图",
                "percent": 95,
                "detail": "正在调用本地 ffmpeg 去除纯白背景并缓存到本地…"
            }),
        );

        for target in [&sit_out, &lie_out, &sleep_out] {
            if target.exists() {
                run_smart_cutout(target, false, 1, 1);
            }
        }

        let sitting_path = sit_out.exists().then(|| sit_out.to_string_lossy().to_string());
        let lying_path = lie_out.exists().then(|| lie_out.to_string_lossy().to_string());
        let sleeping_path = sleep_out.exists().then(|| sleep_out.to_string_lossy().to_string());

        if sitting_path.is_none() && lying_path.is_none() && sleeping_path.is_none() {
            return Err(format!(
                "本机 agy 未能在目标目录生成锚点图，返回日志：{}",
                log.chars().take(260).collect::<String>()
            ));
        }

        Ok(AgyAnchorsResult {
            sitting_path,
            lying_path,
            sleeping_path,
            log,
        })
    })
    .await
    .map_err(|e| format!("后台生图任务异常: {e}"))?
}

/// Generates a single transparent PNG illustration for a specific action using local `agy` (Nano Banana)
/// on a background worker thread so the UI stays 100% responsive.
#[tauri::command]
async fn generate_pet_action_image_with_agy(
    app: AppHandle,
    pet_id: String,
    pet_name: String,
    _species: String,
    breed: String,
    action_id: String,
    action_prompt: String,
    ref_paths: Vec<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bin_path = resolve_executable("agy")
            .ok_or_else(|| "未在本机找到 `agy` 命令，请确认已安装 Antigravity CLI".to_string())?;

        let safe_pet = sanitize_segment(&pet_id)?;
        let safe_action = sanitize_segment(&action_id)?;
        let pet_dir = pets_root_dir(&app)?.join(&safe_pet);
        fs::create_dir_all(&pet_dir).map_err(|e| e.to_string())?;

        let out_file = pet_dir.join(format!("action_{safe_action}.png"));

        // Dual-reference consistency lock: include generated sitting anchor alongside raw photos
        let mut all_refs = ref_paths.clone();
        let sit_anchor = pet_dir.join("anchor_sitting.png");
        if sit_anchor.exists() {
            let sit_str = sit_anchor.to_string_lossy().to_string();
            if !all_refs.contains(&sit_str) {
                all_refs.push(sit_str);
            }
        }

        let prompt = format!(
            "请使用你内置的 image-generator (Nano Banana) 子代理，严格参考以下本地参考图片（含原始照片与标准锚点图），100%锁定同一个「{}」（{}）的真实五官/毛纹/服饰细节：\n{}\n\n\
            生成 1 张高清 PNG 动作图，详细要求：{}\n\
            画面规范：纯白色背景（#FFFFFF）、全身完整居中、无地面投影、边缘清晰干净。\n\
            将生成的 PNG 文件直接复制到精确路径：{}\n完成后简短回复 DONE。",
            pet_name,
            breed,
            all_refs.join("\n"),
            action_prompt,
            out_file.display()
        );

        let mut child = Command::new(&bin_path)
            .args([
                "--print",
                &prompt,
                "--dangerously-skip-permissions",
                "--print-timeout",
                "180s",
            ])
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| format!("调用本机 agy 生成动作「{action_id}」失败: {e}"))?;

        let start_time = std::time::Instant::now();
        loop {
            match child.try_wait() {
                Ok(Some(_)) => break,
                Ok(None) => {
                    let elapsed = start_time.elapsed().as_secs();
                    let _ = app.emit(
                        "minijo:action-tick",
                        serde_json::json!({
                            "actionId": action_id,
                            "elapsedSec": elapsed
                        }),
                    );
                    std::thread::sleep(Duration::from_secs(1));
                }
                Err(e) => return Err(format!("等待 agy 进程失败: {e}")),
            }
        }

        let output = child
            .wait_with_output()
            .map_err(|e| format!("读取 agy 输出失败: {e}"))?;

        if !out_file.exists() {
            let log = format!(
                "{}\n{}",
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr)
            );
            return Err(format!(
                "本机 agy 未输出动作图 {action_id}: {}",
                log.trim().chars().take(200).collect::<String>()
            ));
        }

        run_smart_cutout(&out_file, false, 1, 1);
        Ok(out_file.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("后台动作生图任务异常: {e}"))?
}

/// Converts any MP4/MOV/WebM video (generated by Gemini, Kling, Jimeng, Veo, etc.)
/// into a lightweight cross-platform transparent animated WebP (full color + 8-bit alpha)
/// or transparent GIF via local ffmpeg.
#[tauri::command]
async fn convert_video_to_transparent_anim(
    app: AppHandle,
    pet_id: String,
    action_id: String,
    input_filename: String,
    chroma_color: Option<String>,
    format: Option<String>,
) -> Result<FfmpegResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe_pet = sanitize_segment(&pet_id)?;
        let safe_action = sanitize_segment(&action_id)?;
        let safe_in = sanitize_segment(&input_filename)?;

        let pet_dir = pets_root_dir(&app)?.join(&safe_pet);
        let in_path = pet_dir.join(&safe_in);
        if !in_path.exists() {
            return Err(format!("未找到输入视频文件: {}", in_path.display()));
        }

        let fmt = format.unwrap_or_else(|| "webp".to_string());
        let color = chroma_color.unwrap_or_else(|| "0x00FF00".to_string());

        let (out_path, args): (PathBuf, Vec<String>) = if fmt == "gif" {
            let out = pet_dir.join(format!("anim_{safe_action}.gif"));
            let filter = if color == "none" {
                "fps=14,scale=360:360:force_original_aspect_ratio=decrease,split[s0][s1];[s0]palettegen=reserve_transparent=1[p];[s1][p]paletteuse=alpha_threshold=128".to_string()
            } else {
                format!(
                    "fps=14,scale=360:360:force_original_aspect_ratio=decrease,format=rgba,colorkey={color}:0.26:0.10,split[s0][s1];[s0]palettegen=reserve_transparent=1[p];[s1][p]paletteuse=alpha_threshold=128"
                )
            };
            (
                out.clone(),
                vec![
                    "-y".into(),
                    "-i".into(),
                    in_path.to_string_lossy().to_string(),
                    "-vf".into(),
                    filter,
                    "-loop".into(),
                    "0".into(),
                    out.to_string_lossy().to_string(),
                ],
            )
        } else {
            let out = pet_dir.join(format!("anim_{safe_action}.webp"));
            let filter = if color == "none" {
                "fps=14,scale=380:380:force_original_aspect_ratio=decrease,format=rgba".to_string()
            } else if color == "0xFFFFFF" {
                "fps=14,scale=380:380:force_original_aspect_ratio=decrease,format=rgba,colorkey=0xFFFFFF:0.16:0.08".to_string()
            } else {
                format!(
                    "fps=14,scale=380:380:force_original_aspect_ratio=decrease,format=rgba,colorkey={color}:0.26:0.10,despill=type=green"
                )
            };
            (
                out.clone(),
                vec![
                    "-y".into(),
                    "-i".into(),
                    in_path.to_string_lossy().to_string(),
                    "-vf".into(),
                    filter,
                    "-vcodec".into(),
                    "libwebp_anim".into(),
                    "-lossless".into(),
                    "0".into(),
                    "-q:v".into(),
                    "78".into(),
                    "-loop".into(),
                    "0".into(),
                    "-an".into(),
                    out.to_string_lossy().to_string(),
                ],
            )
        };

        let output = Command::new("ffmpeg").args(&args).output();
        match output {
            Ok(res) if res.status.success() && out_path.exists() => Ok(FfmpegResult {
                output_path: out_path.to_string_lossy().to_string(),
                success: true,
                message: format!("已转换为跨平台透明动态 {}", fmt.to_uppercase()),
            }),
            Ok(res) => Err(format!(
                "ffmpeg 转码失败: {}",
                String::from_utf8_lossy(&res.stderr)
                    .chars()
                    .take(260)
                    .collect::<String>()
            )),
            Err(e) => Err(format!("未找到 ffmpeg，请确认已安装: {e}")),
        }
    })
    .await
    .map_err(|e| format!("后台转码任务异常: {e}"))?
}

#[tauri::command]
fn get_cache_dir(app: AppHandle) -> Result<String, String> {
    let dir = pets_root_dir(&app)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn save_pet_asset(
    app: AppHandle,
    pet_id: String,
    filename: String,
    base64_data: String,
) -> Result<CachedAssetResult, String> {
    let safe_pet = sanitize_segment(&pet_id)?;
    let safe_file = sanitize_segment(&filename)?;
    let pet_dir = pets_root_dir(&app)?.join(safe_pet);
    fs::create_dir_all(&pet_dir).map_err(|e| e.to_string())?;

    // Strip optional data URL prefix
    let payload = match base64_data.split_once(",") {
        Some((_, b64)) => b64,
        None => base64_data.as_str(),
    };
    let bytes = BASE64
        .decode(payload.trim())
        .map_err(|e| format!("Base64 decode failed: {e}"))?;

    let target = pet_dir.join(safe_file);
    fs::write(&target, &bytes).map_err(|e| format!("Write asset failed: {e}"))?;

    Ok(CachedAssetResult {
        path: target.to_string_lossy().to_string(),
        bytes: bytes.len(),
    })
}

#[tauri::command]
fn load_pet_asset_base64(
    app: AppHandle,
    pet_id: String,
    filename: String,
) -> Result<String, String> {
    let safe_pet = sanitize_segment(&pet_id)?;
    let safe_file = sanitize_segment(&filename)?;
    let target = pets_root_dir(&app)?.join(safe_pet).join(safe_file);
    let bytes = fs::read(&target).map_err(|e| format!("Read asset failed: {e}"))?;
    Ok(BASE64.encode(bytes))
}

#[tauri::command]
fn save_pets_manifest(app: AppHandle, json_content: String) -> Result<String, String> {
    let target = pets_root_dir(&app)?.join("manifest.json");
    fs::write(&target, json_content).map_err(|e| e.to_string())?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn load_pets_manifest(app: AppHandle) -> Result<Option<String>, String> {
    let target = pets_root_dir(&app)?.join("manifest.json");
    if !target.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&target).map_err(|e| e.to_string())?;
    Ok(Some(content))
}

#[tauri::command]
fn delete_cached_pet(app: AppHandle, pet_id: String) -> Result<(), String> {
    let safe_pet = sanitize_segment(&pet_id)?;
    let pet_dir = pets_root_dir(&app)?.join(safe_pet);
    if pet_dir.exists() {
        fs::remove_dir_all(&pet_dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Converts a green-screen (#00FF00) MP4 generated by Gemini Omni Flash into a
/// cross-platform Side-by-Side (Left = RGB, Right = Alpha Mask) MP4 using local ffmpeg.
/// This renders identically on both macOS WKWebView and Windows WebView2 via WebGL shader
/// with hardware decoding and minimal memory footprint.
#[tauri::command]
async fn process_greenscreen_to_sbs(
    app: AppHandle,
    pet_id: String,
    input_filename: String,
    output_filename: String,
    chroma_color: Option<String>,
    similarity: Option<f32>,
    blend: Option<f32>,
) -> Result<FfmpegResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let safe_pet = sanitize_segment(&pet_id)?;
        let safe_in = sanitize_segment(&input_filename)?;
        let safe_out = sanitize_segment(&output_filename)?;

        let pet_dir = pets_root_dir(&app)?.join(safe_pet);
        let in_path = pet_dir.join(safe_in);
        let out_path = pet_dir.join(safe_out);

        if !in_path.exists() {
            return Err(format!("Input video not found: {}", in_path.display()));
        }

        let color = chroma_color.unwrap_or_else(|| "0x00FF00".to_string());
        let sim = similarity.unwrap_or(0.28);
        let bl = blend.unwrap_or(0.12);

        let filter = format!(
            "[0:v]scale=480:480:force_original_aspect_ratio=decrease,pad=480:480:(ow-iw)/2:(oh-ih)/2:color={color},format=rgba,colorkey={color}:{sim}:{bl},split[rgb_in][a_in];[rgb_in]despill=type=green,format=rgb24[rgb];[a_in]alphaextract,format=rgb24[alpha];[rgb][alpha]hstack=inputs=2[out]"
        );

        let output = Command::new("ffmpeg")
            .args([
                "-y",
                "-i",
                in_path.to_str().unwrap_or_default(),
                "-filter_complex",
                &filter,
                "-map",
                "[out]",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-preset",
                "fast",
                "-crf",
                "22",
                "-an",
                "-movflags",
                "+faststart",
                out_path.to_str().unwrap_or_default(),
            ])
            .output();

        match output {
            Ok(res) if res.status.success() => Ok(FfmpegResult {
                output_path: out_path.to_string_lossy().to_string(),
                success: true,
                message: "Converted green-screen video to cross-platform SBS alpha MP4".into(),
            }),
            Ok(res) => {
                let stderr = String::from_utf8_lossy(&res.stderr).to_string();
                Err(format!("ffmpeg failed: {stderr}"))
            }
            Err(e) => Err(format!(
                "Failed to spawn ffmpeg (please ensure ffmpeg is installed in PATH): {e}"
            )),
        }
    })
    .await
    .map_err(|e| format!("后台转码任务异常: {e}"))?
}

#[tauri::command]
fn check_ffmpeg_available() -> bool {
    Command::new("ffmpeg")
        .arg("-version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

// ---------------------------------------------------------------------------
// Lightweight LAN Mobile QR-Code Photo Upload Server (Zero Extra Crates)
// ---------------------------------------------------------------------------

struct UploadServerHandle {
    stop_flag: Arc<AtomicBool>,
    url: String,
    token: String,
}

static UPLOAD_SERVER: OnceLock<Mutex<Option<UploadServerHandle>>> = OnceLock::new();

fn upload_server_slot() -> &'static Mutex<Option<UploadServerHandle>> {
    UPLOAD_SERVER.get_or_init(|| Mutex::new(None))
}

fn detect_lan_ipv4() -> String {
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                let ip = addr.ip().to_string();
                if !ip.starts_with("127.") {
                    return ip;
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

fn generate_upload_token() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(123456789);
    format!("{:x}", nanos ^ 0x5a5a_f00d_beef_1337u128)
        .chars()
        .take(12)
        .collect()
}

fn mobile_upload_html(token: &str) -> String {
    let template = r##"<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<title>jo仔 · 手机传图</title>
<style>
  * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; }
  body { margin: 0; background: #faf8f5; color: #292524; padding: 20px; }
  .card { max-width: 440px; margin: 0 auto; background: #fff; border-radius: 20px; padding: 24px; box-shadow: 0 8px 30px rgba(0,0,0,.06); }
  h1 { font-size: 20px; margin: 0 0 6px; display: flex; align-items: center; gap: 8px; }
  p { font-size: 13px; color: #78716c; margin: 0 0 18px; line-height: 1.5; }
  .pick { display: flex; flex-direction: column; align-items: center; justify-content: center; border: 2px dashed #fdba74; background: #fff7ed; border-radius: 16px; padding: 28px 16px; color: #ea580c; font-weight: 600; font-size: 15px; cursor: pointer; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 14px; }
  .thumb { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 12px; border: 1px solid #e7e5e4; }
  .btn { width: 100%; margin-top: 18px; padding: 14px; border: none; border-radius: 14px; background: linear-gradient(135deg,#f97316,#f59e0b); color: #fff; font-size: 15px; font-weight: 700; cursor: pointer; }
  .btn:disabled { opacity: .45; }
  .status { margin-top: 14px; font-size: 13px; text-align: center; min-height: 20px; color: #16a34a; font-weight: 600; }
</style>
</head>
<body>
<div class="card">
  <h1>🐾 jo仔 传图</h1>
  <p>从手机相册选择 1–5 张宠物或小朋友的清晰照片，点击发送即可秒传到电脑工坊。</p>
  <label class="pick">
    <input id="fileInput" type="file" accept="image/*" multiple style="display:none"/>
    <span>📷 点击选择照片 / 拍照（最多 5 张）</span>
  </label>
  <div id="preview" class="grid"></div>
  <button id="sendBtn" class="btn" disabled>发送到电脑工坊</button>
  <div id="status" class="status"></div>
</div>
<script>
const TOKEN = "__TOKEN__";
const fileInput = document.getElementById("fileInput");
const preview = document.getElementById("preview");
const sendBtn = document.getElementById("sendBtn");
const statusEl = document.getElementById("status");
let compressed = [];

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 1280;
        let w = img.width, h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w >= h) { h = Math.round(h * maxSide / w); w = maxSide; }
          else { w = Math.round(w * maxSide / h); h = maxSide; }
        }
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        c.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL("image/jpeg", 0.86));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

fileInput.addEventListener("change", async (e) => {
  const files = Array.from(e.target.files || []).slice(0, 5);
  if (!files.length) return;
  statusEl.style.color = "#78716c";
  statusEl.textContent = "正在压缩照片…";
  compressed = [];
  preview.innerHTML = "";
  for (const f of files) {
    try {
      const dataUrl = await compressImage(f);
      compressed.push(dataUrl);
      const im = document.createElement("img");
      im.src = dataUrl;
      im.className = "thumb";
      preview.appendChild(im);
    } catch {}
  }
  sendBtn.disabled = compressed.length === 0;
  statusEl.textContent = compressed.length ? `已准备 ${compressed.length} 张照片` : "";
});

sendBtn.addEventListener("click", async () => {
  if (!compressed.length) return;
  sendBtn.disabled = true;
  statusEl.style.color = "#ea580c";
  statusEl.textContent = "正在发送到电脑…";
  try {
    const res = await fetch(`/api/upload?token=${encodeURIComponent(TOKEN)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ images: compressed })
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    statusEl.style.color = "#16a34a";
    statusEl.textContent = "✅ 已发送到电脑工坊！可继续选图或关闭此页";
  } catch (err) {
    statusEl.style.color = "#dc2626";
    statusEl.textContent = "发送失败，请确认手机与电脑在同一 Wi-Fi：" + err.message;
  } finally {
    sendBtn.disabled = false;
  }
});
</script>
</body>
</html>"##;
    template.replace("__TOKEN__", token)
}

fn write_http_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

fn handle_upload_client(mut stream: TcpStream, expected_token: &str, app: &AppHandle) {
    // Crucial on macOS: accepted sockets can inherit non-blocking mode from the listener.
    // Switch explicitly to blocking mode so multi-packet image POST bodies are read completely.
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));

    let mut buf = Vec::with_capacity(8192);
    let mut chunk = [0u8; 8192];
    let mut header_end = None;

    // Read HTTP headers completely
    while header_end.is_none() && buf.len() < 64 * 1024 {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    header_end = Some(pos + 4);
                }
            }
            Err(ref e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => return,
        }
    }

    let Some(body_start) = header_end else { return };
    let header_str = String::from_utf8_lossy(&buf[..body_start]);
    let first_line = header_str.lines().next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");

    if method == "OPTIONS" {
        let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nConnection: close\r\n\r\n";
        let _ = stream.write_all(resp.as_bytes());
        return;
    }

    let token_ok = target.contains(&format!("token={expected_token}"));
    if !token_ok {
        write_http_response(&mut stream, "403 Forbidden", "text/plain; charset=utf-8", b"Invalid token");
        return;
    }

    if method == "GET" && target.starts_with("/upload") {
        let html = mobile_upload_html(expected_token);
        write_http_response(&mut stream, "200 OK", "text/html; charset=utf-8", html.as_bytes());
        return;
    }

    if method == "POST" && target.starts_with("/api/upload") {
        // Respond to Expect: 100-continue if sent by mobile browsers
        if header_str.to_ascii_lowercase().contains("expect: 100-continue") {
            let _ = stream.write_all(b"HTTP/1.1 100 Continue\r\n\r\n");
            let _ = stream.flush();
        }

        let content_length: usize = header_str
            .lines()
            .find_map(|line| {
                let lower = line.to_ascii_lowercase();
                lower
                    .strip_prefix("content-length:")
                    .and_then(|v| v.trim().parse::<usize>().ok())
            })
            .unwrap_or(0);

        // Cap upload body at 25MB
        if content_length == 0 || content_length > 25 * 1024 * 1024 {
            write_http_response(
                &mut stream,
                "400 Bad Request",
                "application/json",
                br#"{"ok":false,"error":"invalid content-length"}"#,
            );
            return;
        }

        let mut body = Vec::with_capacity(content_length);
        body.extend_from_slice(&buf[body_start..]);
        while body.len() < content_length {
            match stream.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => body.extend_from_slice(&chunk[..n]),
                Err(ref e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            }
        }
        body.truncate(content_length);

        #[derive(Deserialize)]
        struct UploadPayload {
            images: Vec<String>,
        }

        match serde_json::from_slice::<UploadPayload>(&body) {
            Ok(payload) if !payload.images.is_empty() => {
                let _ = app.emit("minijo:mobile-photos", payload.images);
                write_http_response(&mut stream, "200 OK", "application/json", br#"{"ok":true}"#);
                return;
            }
            Ok(_) => {
                write_http_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json",
                    br#"{"ok":false,"error":"empty images"}"#,
                );
                return;
            }
            Err(_) => {
                write_http_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json",
                    br#"{"ok":false,"error":"incomplete json body"}"#,
                );
                return;
            }
        }
    }

    write_http_response(&mut stream, "404 Not Found", "text/plain", b"Not Found");
}

#[derive(Debug, Serialize, Deserialize)]
pub struct MobileUploadServerInfo {
    pub url: String,
    pub token: String,
}

#[tauri::command]
fn start_mobile_upload_server(app: AppHandle) -> Result<MobileUploadServerInfo, String> {
    let mut slot = upload_server_slot().lock().map_err(|e| e.to_string())?;
    if let Some(existing) = slot.as_ref() {
        return Ok(MobileUploadServerInfo {
            url: existing.url.clone(),
            token: existing.token.clone(),
        });
    }

    let listener = TcpListener::bind("0.0.0.0:0")
        .map_err(|e| format!("无法启动本地扫码传图服务: {e}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("设置非阻塞监听失败: {e}"))?;

    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let lan_ip = detect_lan_ipv4();
    let token = generate_upload_token();
    let url = format!("http://{lan_ip}:{port}/upload?token={token}");

    let stop_flag = Arc::new(AtomicBool::new(false));
    let stop_clone = stop_flag.clone();
    let token_clone = token.clone();
    let app_clone = app.clone();

    std::thread::spawn(move || {
        while !stop_clone.load(Ordering::Relaxed) {
            match listener.accept() {
                Ok((stream, _)) => {
                    let tok = token_clone.clone();
                    let app_h = app_clone.clone();
                    std::thread::spawn(move || {
                        handle_upload_client(stream, &tok, &app_h);
                    });
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(80));
                }
                Err(_) => break,
            }
        }
    });

    *slot = Some(UploadServerHandle {
        stop_flag,
        url: url.clone(),
        token: token.clone(),
    });

    Ok(MobileUploadServerInfo { url, token })
}

#[tauri::command]
fn stop_mobile_upload_server() -> Result<(), String> {
    let mut slot = upload_server_slot().lock().map_err(|e| e.to_string())?;
    if let Some(handle) = slot.take() {
        handle.stop_flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn is_left_mouse_button_down() -> bool {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceButtonState(state_id: i32, button: u32) -> bool;
    }
    // kCGEventSourceStateCombinedSessionState = 0, kCGMouseButtonLeft = 0
    unsafe { CGEventSourceButtonState(0, 0) }
}

#[cfg(not(target_os = "macos"))]
fn is_left_mouse_button_down() -> bool {
    false
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            set_pet_click_through,
            set_pet_always_on_top,
            resize_pet_window,
            open_studio_window,
            is_pet_window_visible,
            toggle_pet_window,
            hide_pet_window,
            reset_pet_position,
            export_pet_bundle,
            import_pet_bundle,
            show_pet_context_menu,
            generate_pet_anchors_with_agy,
            generate_pet_action_image_with_agy,
            hatch_sprite_sheet_with_agy,
            restore_prev_sprite_sheet,
            cutout_uploaded_photo,
            convert_video_to_transparent_anim,
            get_cache_dir,
            open_cache_dir,
            save_pet_asset,
            load_pet_asset_base64,
            save_pets_manifest,
            load_pets_manifest,
            delete_cached_pet,
            process_greenscreen_to_sbs,
            check_ffmpeg_available,
            detect_local_ai_providers,
            run_local_ai_prompt,
            start_mobile_upload_server,
            stop_mobile_upload_server
        ])
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if let Some(action) = id.strip_prefix("ctx:act:") {
                let _ = app.emit(
                    "minijo:command",
                    serde_json::json!({ "action": action, "immediate": true }),
                );
            } else if let Some(pet_id) = id.strip_prefix("ctx:pet:") {
                let _ = app.emit("minijo:menu-action", serde_json::json!({ "type": "select_pet", "petId": pet_id }));
            } else if let Some(scale_str) = id.strip_prefix("ctx:scale:") {
                if let Ok(scale) = scale_str.parse::<f64>() {
                    let _ = app.emit("minijo:menu-action", serde_json::json!({ "type": "set_scale", "scale": scale }));
                }
            } else if let Some(toggle) = id.strip_prefix("ctx:toggle:") {
                let _ = app.emit("minijo:menu-action", serde_json::json!({ "type": "toggle", "key": toggle }));
            } else {
                match id {
                    "ctx:reset_pos" => {
                        let _ = reset_pet_position(app.clone());
                    }
                    "ctx:open_studio" => {
                        let _ = open_studio_window(app.clone());
                    }
                    "ctx:hide_pet" => {
                        let _ = hide_pet_window(app.clone());
                    }
                    "ctx:quit" => {
                        app.exit(0);
                    }
                    _ => {}
                }
            }
        })
        .setup(|app| {
            let open_studio = MenuItem::with_id(app, "open_studio", "打开控制中心 / 宠物工坊", true, None::<&str>)?;
            let toggle_pet = MenuItem::with_id(app, "toggle_pet", "显示 / 隐藏桌宠", true, None::<&str>)?;
            let reset_pos = MenuItem::with_id(app, "tray_reset_pos", "重置桌宠位置", true, None::<&str>)?;
            let trigger_wave = MenuItem::with_id(app, "trigger_wave", "让桌宠挥爪打招呼", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出 jo仔", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_studio, &toggle_pet, &reset_pos, &trigger_wave, &quit])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("jo仔")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open_studio" => {
                        let _ = open_studio_window(app.clone());
                    }
                    "toggle_pet" => {
                        let _ = toggle_pet_window(app.clone());
                    }
                    "tray_reset_pos" => {
                        let _ = reset_pet_position(app.clone());
                    }
                    "trigger_wave" => {
                        let _ = app.emit("minijo:command", serde_json::json!({ "action": "wave" }));
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let _ = open_studio_window(tray.app_handle().clone());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            // Shared drag-direction tracking so OS-level window dragging triggers
            // live drag_left / drag_right / dangle (up) animations and cleanly lands on release
            let drag_active = Arc::new(AtomicBool::new(false));
            let drag_last_move_ms = Arc::new(AtomicU64::new(0));
            let drag_last_x = Arc::new(AtomicI32::new(i32::MIN));
            let drag_last_y = Arc::new(AtomicI32::new(i32::MIN));
            let drag_last_emit_ms = Arc::new(AtomicU64::new(0));
            let startup_ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);

            // Restore last saved desktop pet position & visibility immediately on startup
            if let Some(pet_win) = app.get_webview_window("pet") {
                let saved = load_window_state(app.handle());
                if let (Some(x), Some(y)) = (saved.x, saved.y) {
                    let _ = pet_win.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
                        x,
                        y,
                    }));
                    drag_last_x.store(x, Ordering::Relaxed);
                    drag_last_y.store(y, Ordering::Relaxed);
                }
                if !saved.visible {
                    let _ = pet_win.hide();
                }

                // Persist position & detect drag direction (left / right / up) whenever user drags the pet window
                let app_for_move = app.handle().clone();
                let drag_active_mv = drag_active.clone();
                let drag_last_move_mv = drag_last_move_ms.clone();
                let drag_last_x_mv = drag_last_x.clone();
                let drag_last_y_mv = drag_last_y.clone();
                let drag_last_emit_mv = drag_last_emit_ms.clone();
                pet_win.on_window_event(move |event| {
                    if let WindowEvent::Moved(pos) = event {
                        let x = pos.x;
                        let y = pos.y;
                        update_window_state(&app_for_move, |s| {
                            s.x = Some(x);
                            s.y = Some(y);
                        });

                        let now_ms = SystemTime::now()
                            .duration_since(UNIX_EPOCH)
                            .map(|d| d.as_millis() as u64)
                            .unwrap_or(0);
                        let prev_x = drag_last_x_mv.swap(x, Ordering::Relaxed);
                        let prev_y = drag_last_y_mv.swap(y, Ordering::Relaxed);
                        // Skip initial startup positioning events during the first 1200ms
                        if now_ms.saturating_sub(startup_ms) > 1200
                            && prev_x != i32::MIN
                            && prev_y != i32::MIN
                        {
                            let dx = x - prev_x;
                            let dy = y - prev_y;
                            drag_last_move_mv.store(now_ms, Ordering::Relaxed);
                            drag_active_mv.store(true, Ordering::Relaxed);
                            let dir_opt = if dy <= -3 && dy.abs() > dx.abs() {
                                Some("up")
                            } else if dx.abs() >= 3 && dx.abs() >= dy.abs() {
                                Some(if dx > 0 { "right" } else { "left" })
                            } else {
                                None
                            };
                            if let Some(dir) = dir_opt {
                                let last_emit = drag_last_emit_mv.load(Ordering::Relaxed);
                                if now_ms.saturating_sub(last_emit) >= 65 {
                                    drag_last_emit_mv.store(now_ms, Ordering::Relaxed);
                                    let _ = app_for_move.emit(
                                        "minijo:drag-move",
                                        serde_json::json!({ "dir": dir, "dx": dx, "dy": dy }),
                                    );
                                }
                            }
                        }
                    }
                });
            }

            // Lightweight drag-release watcher:
            // On macOS, checks real hardware left-mouse-button state via CoreGraphics so
            // holding the pet mid-drag keeps looping the drag animation until you actually release!
            let pet_app = app.handle().clone();
            let drag_active_loop = drag_active.clone();
            let drag_last_move_loop = drag_last_move_ms.clone();
            std::thread::spawn(move || {
                loop {
                    std::thread::sleep(Duration::from_millis(50));
                    if drag_active_loop.load(Ordering::Relaxed) {
                        let released = if cfg!(target_os = "macos") {
                            !is_left_mouse_button_down()
                        } else {
                            let now_ms = SystemTime::now()
                                .duration_since(UNIX_EPOCH)
                                .map(|d| d.as_millis() as u64)
                                .unwrap_or(0);
                            let last_mv = drag_last_move_loop.load(Ordering::Relaxed);
                            now_ms.saturating_sub(last_mv) > 260
                        };
                        if released {
                            drag_active_loop.store(false, Ordering::Relaxed);
                            let _ = pet_app.emit("minijo:drag-end", serde_json::json!({}));
                        }
                    }
                }
            });

            // When studio window is closed, hide instead of quitting so desktop pet keeps running with low RAM
            if let Some(studio) = app.get_webview_window("studio") {
                let studio_clone = studio.clone();
                studio.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = studio_clone.hide();
                    }
                });
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running MiniJo application");
}
