use serde::Serialize;
use serde_json::Value;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant, UNIX_EPOCH};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const MAX_OUTPUT_BYTES: usize = 32 * 1024;
const MAX_LIST_ENTRIES: usize = 300;
const MAX_SEARCH_HITS: usize = 100;
const MAX_SEARCH_FILE_BYTES: u64 = 1024 * 1024;
const MAX_SEARCH_DEPTH: usize = 8;
const MAX_TEXT_PREVIEW_BYTES: usize = 512 * 1024;
const MAX_BINARY_PREVIEW_BYTES: u64 = 15 * 1024 * 1024;
const MAX_UPLOAD_READ_BYTES: u64 = 500 * 1024 * 1024;
const SKIP_DIRS: &[&str] = &[".git", "node_modules", "target", "__pycache__"];

#[derive(Debug, Serialize)]
pub struct LocalEnv {
    pub hostname: String,
    pub os: String,
    pub home_dir: String,
}

#[derive(Debug, Serialize)]
pub struct LocalToolResult {
    pub ok: bool,
    pub output: String,
}

#[derive(Debug, Serialize)]
pub struct LocalFileStat {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub is_dir: bool,
    pub mime: String,
}

fn infer_upload_mime(path: &Path) -> &'static str {
    let (_, raw_mime, _) = classify_file(path);
    if raw_mime != "application/octet-stream" {
        return raw_mime;
    }
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        "ogg" => "audio/ogg",
        "flac" => "audio/flac",
        "aac" => "audio/aac",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "doc" => "application/msword",
        "xls" => "application/vnd.ms-excel",
        "ppt" => "application/vnd.ms-powerpoint",
        "zip" => "application/zip",
        "rar" => "application/vnd.rar",
        "7z" => "application/x-7z-compressed",
        "tar" => "application/x-tar",
        "gz" => "application/gzip",
        _ => "application/octet-stream",
    }
}

#[tauri::command]
pub async fn stat_local_file(path: String) -> Result<LocalFileStat, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(path.trim());
        let meta = fs::metadata(&p).map_err(|e| format!("无法访问文件（{}）：{e}", p.display()))?;
        let name = p
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| p.display().to_string());
        let is_dir = meta.is_dir();
        let mime = if is_dir {
            "inode/directory"
        } else {
            infer_upload_mime(&p)
        };
        Ok(LocalFileStat {
            path: p.display().to_string(),
            name,
            size: if is_dir { 0 } else { meta.len() },
            is_dir,
            mime: mime.to_string(),
        })
    })
    .await
    .map_err(|e| format!("读取文件信息异常：{e}"))?
}

#[tauri::command]
pub async fn read_local_file_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(path.trim());
        let meta = fs::metadata(&p).map_err(|e| format!("无法访问文件（{}）：{e}", p.display()))?;
        if meta.is_dir() {
            return Err(format!("无法直接读取文件夹：{}", p.display()));
        }
        if meta.len() > MAX_UPLOAD_READ_BYTES {
            return Err(format!(
                "文件超过 500 MB 上传上限（{} 字节）。",
                meta.len()
            ));
        }
        let bytes = fs::read(&p).map_err(|e| format!("读取文件失败（{}）：{e}", p.display()))?;
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| format!("读取文件字节异常：{e}"))?
}

#[derive(Debug, Serialize)]
pub struct LocalDirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified_at: f64,
    pub kind: String,
}

#[derive(Debug, Serialize)]
pub struct LocalDirListing {
    pub path: String,
    pub parent: Option<String>,
    pub entries: Vec<LocalDirEntry>,
}

#[derive(Debug, Serialize)]
pub struct LocalFilePreview {
    pub path: String,
    pub name: String,
    pub exists: bool,
    pub is_dir: bool,
    pub size: u64,
    pub mime: String,
    pub kind: String,
    pub language: String,
    pub text: Option<String>,
    pub truncated: bool,
    pub data_base64: Option<String>,
    pub entries: Option<Vec<LocalDirEntry>>,
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((bytes.len() + 2) / 3) * 4);
    let mut i = 0;
    while i < bytes.len() {
        let b0 = bytes[i] as u32;
        let b1 = if i + 1 < bytes.len() { bytes[i + 1] as u32 } else { 0 };
        let b2 = if i + 2 < bytes.len() { bytes[i + 2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if i + 1 < bytes.len() {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if i + 2 < bytes.len() {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        i += 3;
    }
    out
}

fn classify_file(path: &Path) -> (&'static str, &'static str, &'static str) {
    let name_lower = path
        .file_name()
        .map(|n| n.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if name_lower == "dockerfile" {
        return ("code", "text/plain", "dockerfile");
    }
    if name_lower == "makefile" {
        return ("code", "text/plain", "makefile");
    }
    if name_lower == ".env" || name_lower == ".gitignore" || name_lower == ".editorconfig" {
        return ("text", "text/plain", "bash");
    }
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "png" => ("image", "image/png", ""),
        "jpg" | "jpeg" => ("image", "image/jpeg", ""),
        "webp" => ("image", "image/webp", ""),
        "gif" => ("image", "image/gif", ""),
        "bmp" => ("image", "image/bmp", ""),
        "ico" => ("image", "image/x-icon", ""),
        "avif" => ("image", "image/avif", ""),
        "svg" => ("svg", "image/svg+xml", "xml"),
        "html" | "htm" => ("html", "text/html", "xml"),
        "pdf" => ("pdf", "application/pdf", ""),
        "md" | "markdown" | "mdx" => ("markdown", "text/markdown", "markdown"),
        "ts" | "mts" | "cts" => ("code", "text/plain", "typescript"),
        "tsx" => ("code", "text/plain", "typescript"),
        "js" | "mjs" | "cjs" => ("code", "text/plain", "javascript"),
        "jsx" => ("code", "text/plain", "javascript"),
        "py" | "pyw" => ("code", "text/plain", "python"),
        "rs" => ("code", "text/plain", "rust"),
        "go" => ("code", "text/plain", "go"),
        "java" => ("code", "text/plain", "java"),
        "kt" | "kts" => ("code", "text/plain", "kotlin"),
        "c" => ("code", "text/plain", "c"),
        "h" => ("code", "text/plain", "c"),
        "cpp" | "cc" | "cxx" | "hpp" => ("code", "text/plain", "cpp"),
        "cs" => ("code", "text/plain", "csharp"),
        "css" => ("code", "text/css", "css"),
        "scss" => ("code", "text/plain", "scss"),
        "less" => ("code", "text/plain", "less"),
        "json" => ("code", "application/json", "json"),
        "yaml" | "yml" => ("code", "text/plain", "yaml"),
        "toml" => ("code", "text/plain", "ini"),
        "xml" => ("code", "application/xml", "xml"),
        "sql" => ("code", "text/plain", "sql"),
        "sh" | "bash" | "zsh" => ("code", "text/plain", "bash"),
        "ps1" | "psm1" => ("code", "text/plain", "powershell"),
        "bat" | "cmd" => ("code", "text/plain", "dos"),
        "ini" | "cfg" | "conf" => ("code", "text/plain", "ini"),
        "txt" | "log" | "env" | "gitignore" => ("text", "text/plain", ""),
        "csv" | "tsv" => ("text", "text/csv", ""),
        _ => ("unknown", "application/octet-stream", ""),
    }
}

fn read_dir_entries(dir: &Path, limit: usize) -> Vec<LocalDirEntry> {
    let Ok(rd) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut entries: Vec<LocalDirEntry> = Vec::new();
    for item in rd.filter_map(|e| e.ok()) {
        let name = item.file_name().to_string_lossy().to_string();
        let p = item.path();
        let meta = item.metadata().ok();
        let is_dir = item
            .file_type()
            .map(|t| t.is_dir())
            .unwrap_or_else(|_| meta.as_ref().map(|m| m.is_dir()).unwrap_or(false));
        let size = if is_dir {
            0
        } else {
            meta.as_ref().map(|m| m.len()).unwrap_or(0)
        };
        let modified_at = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs_f64())
            .unwrap_or(0.0);
        let kind = if is_dir {
            "dir".to_string()
        } else {
            let (k, _, _) = classify_file(&p);
            if k == "unknown" { "binary".to_string() } else { k.to_string() }
        };
        entries.push(LocalDirEntry {
            name,
            path: p.display().to_string(),
            is_dir,
            size,
            modified_at,
            kind,
        });
    }
    entries.sort_by(|a, b| {
        let ah = a.name.starts_with('.');
        let bh = b.name.starts_with('.');
        (!a.is_dir)
            .cmp(&(!b.is_dir))
            .then_with(|| ah.cmp(&bh))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    if entries.len() > limit {
        entries.truncate(limit);
    }
    entries
}

#[tauri::command]
pub async fn read_local_file_preview(
    path: String,
    default_cwd: Option<String>,
) -> Result<LocalFilePreview, String> {
    let cwd = default_cwd.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        let resolved = resolve_path(&path, &cwd);
        let name = resolved
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| resolved.display().to_string());
        if !resolved.exists() {
            return LocalFilePreview {
                path: resolved.display().to_string(),
                name,
                exists: false,
                is_dir: false,
                size: 0,
                mime: "application/octet-stream".to_string(),
                kind: "binary".to_string(),
                language: String::new(),
                text: None,
                truncated: false,
                data_base64: None,
                entries: None,
            };
        }
        if resolved.is_dir() {
            let entries = read_dir_entries(&resolved, 200);
            return LocalFilePreview {
                path: resolved.display().to_string(),
                name,
                exists: true,
                is_dir: true,
                size: 0,
                mime: "inode/directory".to_string(),
                kind: "dir".to_string(),
                language: String::new(),
                text: None,
                truncated: false,
                data_base64: None,
                entries: Some(entries),
            };
        }

        let size = fs::metadata(&resolved).map(|m| m.len()).unwrap_or(0);
        let (raw_kind, raw_mime, raw_lang) = classify_file(&resolved);

        let mut kind = raw_kind;
        let mut mime = raw_mime;
        let mut truncated = false;
        let mut text: Option<String> = None;
        let mut data_base64: Option<String> = None;

        if kind == "image" || kind == "pdf" {
            if size > MAX_BINARY_PREVIEW_BYTES {
                truncated = true;
            } else if let Ok(bytes) = fs::read(&resolved) {
                data_base64 = Some(base64_encode(&bytes));
            }
        } else {
            // Read up to MAX_TEXT_PREVIEW_BYTES for text/code/svg/html/markdown or unknown sniff
            let mut buf = Vec::new();
            if let Ok(f) = File::open(&resolved) {
                let _ = f.take((MAX_TEXT_PREVIEW_BYTES as u64) + 1).read_to_end(&mut buf);
            }
            if buf.len() > MAX_TEXT_PREVIEW_BYTES {
                buf.truncate(MAX_TEXT_PREVIEW_BYTES);
                truncated = true;
            } else if size > MAX_TEXT_PREVIEW_BYTES as u64 {
                truncated = true;
            }

            if kind == "unknown" {
                let sample = &buf[..buf.len().min(1024)];
                let has_nul = sample.iter().any(|&b| b == 0);
                if !has_nul {
                    kind = "text";
                    mime = "text/plain";
                    text = Some(String::from_utf8_lossy(&buf).into_owned());
                } else {
                    kind = "binary";
                }
            } else {
                text = Some(String::from_utf8_lossy(&buf).into_owned());
            }
        }

        LocalFilePreview {
            path: resolved.display().to_string(),
            name,
            exists: true,
            is_dir: false,
            size,
            mime: mime.to_string(),
            kind: kind.to_string(),
            language: raw_lang.to_string(),
            text,
            truncated,
            data_base64,
            entries: None,
        }
    })
    .await
    .map_err(|e| format!("读取本地文件预览异常：{e}"))
}

#[tauri::command]
pub async fn list_local_dir(
    path: Option<String>,
    default_cwd: Option<String>,
) -> Result<LocalDirListing, String> {
    let cwd = default_cwd.unwrap_or_default();
    let raw = path.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        let root = if raw.trim().is_empty() {
            resolve_base_dir(&cwd)
        } else {
            resolve_path(&raw, &cwd)
        };
        if !root.is_dir() {
            return Err(format!("目录不存在：{}", root.display()));
        }
        let parent = root.parent().map(|p| p.display().to_string());
        let entries = read_dir_entries(&root, 300);
        Ok(LocalDirListing {
            path: root.display().to_string(),
            parent,
            entries,
        })
    })
    .await
    .map_err(|e| format!("读取本地目录异常：{e}"))?
}

#[tauri::command]
pub async fn reveal_local_path(
    path: String,
    default_cwd: Option<String>,
) -> Result<(), String> {
    let cwd = default_cwd.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        let resolved = resolve_path(&path, &cwd);
        if !resolved.exists() {
            return Err(format!("路径不存在：{}", resolved.display()));
        }
        #[cfg(target_os = "windows")]
        {
            let mut c = Command::new("explorer.exe");
            if resolved.is_file() {
                c.arg(format!("/select,{}", resolved.display()));
            } else {
                c.arg(resolved.as_os_str());
            }
            c.spawn().map_err(|e| format!("打开资源管理器失败：{e}"))?;
            return Ok(());
        }
        #[cfg(target_os = "macos")]
        {
            let mut c = Command::new("open");
            if resolved.is_file() {
                c.arg("-R").arg(&resolved);
            } else {
                c.arg(&resolved);
            }
            c.spawn().map_err(|e| format!("打开访达失败：{e}"))?;
            return Ok(());
        }
        #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
        {
            let target = if resolved.is_file() {
                resolved.parent().unwrap_or(&resolved)
            } else {
                &resolved
            };
            Command::new("xdg-open")
                .arg(target)
                .spawn()
                .map_err(|e| format!("打开文件管理器失败：{e}"))?;
            Ok(())
        }
    })
    .await
    .map_err(|e| format!("显示文件位置异常：{e}"))?
}

fn detect_home_dir() -> String {
    if let Ok(v) = std::env::var("USERPROFILE") {
        if !v.trim().is_empty() {
            return v;
        }
    }
    if let (Ok(d), Ok(p)) = (std::env::var("HOMEDRIVE"), std::env::var("HOMEPATH")) {
        let combined = format!("{d}{p}");
        if !combined.trim().is_empty() {
            return combined;
        }
    }
    if let Ok(v) = std::env::var("HOME") {
        if !v.trim().is_empty() {
            return v;
        }
    }
    ".".to_string()
}

fn detect_hostname() -> String {
    for key in ["COMPUTERNAME", "HOSTNAME"] {
        if let Ok(v) = std::env::var(key) {
            let trimmed = v.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
    }
    "Local-PC".to_string()
}

#[tauri::command]
pub fn get_local_env() -> LocalEnv {
    LocalEnv {
        hostname: detect_hostname(),
        os: std::env::consts::OS.to_string(),
        home_dir: detect_home_dir(),
    }
}

#[tauri::command]
pub async fn run_local_tool(
    tool: String,
    args: Value,
    default_cwd: Option<String>,
) -> Result<LocalToolResult, String> {
    let cwd = default_cwd.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || dispatch_tool(&tool, &args, &cwd))
        .await
        .map_err(|e| format!("本地工具线程异常: {e}"))
}

fn dispatch_tool(tool: &str, args: &Value, default_cwd: &str) -> LocalToolResult {
    match tool {
        "local_exec" => tool_exec(args, default_cwd),
        "local_read" => tool_read(args, default_cwd),
        "local_write" => tool_write(args, default_cwd),
        "local_edit" => tool_edit(args, default_cwd),
        "local_list" => tool_list(args, default_cwd),
        "local_search" => tool_search(args, default_cwd),
        "local_open" => tool_open(args, default_cwd),
        "local_browser" => crate::local_browser::run_local_browser(args, default_cwd),
        other => LocalToolResult {
            ok: false,
            output: format!("未知的本地工具：{other}"),
        },
    }
}

fn arg_str(args: &Value, key: &str) -> String {
    args.get(key)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_default()
}

fn arg_u64(args: &Value, key: &str) -> Option<u64> {
    args.get(key).and_then(|v| {
        v.as_u64()
            .or_else(|| v.as_i64().and_then(|n| if n >= 0 { Some(n as u64) } else { None }))
            .or_else(|| v.as_f64().and_then(|f| if f >= 0.0 { Some(f as u64) } else { None }))
    })
}

fn arg_bool(args: &Value, key: &str) -> bool {
    args.get(key).and_then(|v| v.as_bool()).unwrap_or(false)
}

fn resolve_base_dir(default_cwd: &str) -> PathBuf {
    let trimmed = default_cwd.trim();
    if !trimmed.is_empty() {
        let p = expand_tilde(trimmed);
        if p.is_dir() {
            return p;
        }
    }
    PathBuf::from(detect_home_dir())
}

fn expand_tilde(raw: &str) -> PathBuf {
    if raw == "~" {
        return PathBuf::from(detect_home_dir());
    }
    if let Some(rest) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        return PathBuf::from(detect_home_dir()).join(rest);
    }
    PathBuf::from(raw)
}

pub(crate) fn resolve_path(raw: &str, default_cwd: &str) -> PathBuf {
    let expanded = expand_tilde(raw.trim());
    if expanded.is_absolute() {
        expanded
    } else {
        resolve_base_dir(default_cwd).join(expanded)
    }
}

pub(crate) fn truncate_utf8(s: &str, max_bytes: usize) -> String {
    if s.len() <= max_bytes {
        return s.to_string();
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    format!(
        "{}\n…（输出已截断，原始长度 {} 字节，上限 {} 字节）",
        &s[..end],
        s.len(),
        max_bytes
    )
}

fn should_skip_dir(name: &str) -> bool {
    SKIP_DIRS.iter().any(|d| d.eq_ignore_ascii_case(name))
}

fn tool_exec(args: &Value, default_cwd: &str) -> LocalToolResult {
    let command = arg_str(args, "command");
    if command.trim().is_empty() {
        return LocalToolResult {
            ok: false,
            output: "command 不能为空。".to_string(),
        };
    }
    let cwd_arg = arg_str(args, "cwd");
    let work_dir = if !cwd_arg.trim().is_empty() {
        resolve_path(&cwd_arg, default_cwd)
    } else {
        resolve_base_dir(default_cwd)
    };
    let shell = arg_str(args, "shell").trim().to_ascii_lowercase();
    let timeout_sec = arg_u64(args, "timeout_sec").unwrap_or(120).clamp(1, 300);

    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = if shell == "cmd" {
            let mut cc = Command::new("cmd.exe");
            cc.arg("/C").arg(&command);
            cc
        } else {
            let wrapped = format!(
                "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[System.Text.Encoding]::UTF8; {command}"
            );
            let mut cc = Command::new("powershell.exe");
            cc.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command"])
                .arg(wrapped);
            cc
        };
        c.creation_flags(CREATE_NO_WINDOW);
        c
    };

    #[cfg(not(target_os = "windows"))]
    let mut cmd = {
        let _ = shell;
        let mut c = Command::new("sh");
        c.arg("-c").arg(&command);
        c
    };

    if work_dir.is_dir() {
        cmd.current_dir(&work_dir);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = match cmd.spawn() {
        Ok(ch) => ch,
        Err(e) => {
            return LocalToolResult {
                ok: false,
                output: format!("启动命令失败：{e}"),
            }
        }
    };

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();

    let stdout_handle = thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut p) = stdout_pipe {
            let _ = p.read_to_end(&mut buf);
        }
        buf
    });
    let stderr_handle = thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut p) = stderr_pipe {
            let _ = p.read_to_end(&mut buf);
        }
        buf
    });

    let deadline = Instant::now() + Duration::from_secs(timeout_sec);
    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break Some(st),
            Ok(None) => {
                if Instant::now() >= deadline {
                    timed_out = true;
                    #[cfg(target_os = "windows")]
                    {
                        let pid = child.id().to_string();
                        let mut killer = Command::new("taskkill");
                        killer.args(["/PID", &pid, "/T", "/F"]);
                        killer.creation_flags(CREATE_NO_WINDOW);
                        let _ = killer.status();
                    }
                    let _ = child.kill();
                    let _ = child.wait();
                    break None;
                }
                thread::sleep(Duration::from_millis(50));
            }
            Err(_) => break None,
        }
    };

    let stdout_bytes = stdout_handle.join().unwrap_or_default();
    let stderr_bytes = stderr_handle.join().unwrap_or_default();
    let stdout_str = String::from_utf8_lossy(&stdout_bytes).trim_end().to_string();
    let stderr_str = String::from_utf8_lossy(&stderr_bytes).trim_end().to_string();

    let mut parts: Vec<String> = Vec::new();
    if timed_out {
        parts.push(format!("命令执行超时（>{timeout_sec}s），已强制终止。"));
    }
    let exit_ok = status.map(|s| s.success()).unwrap_or(false);
    if !timed_out {
        if let Some(st) = status {
            if !st.success() {
                parts.push(format!("退出码：{}", st.code().unwrap_or(-1)));
            }
        }
    }
    if !stdout_str.is_empty() {
        parts.push(stdout_str);
    }
    if !stderr_str.is_empty() {
        parts.push(format!("[stderr]\n{stderr_str}"));
    }

    let combined = if parts.is_empty() {
        "（命令已执行，无输出）".to_string()
    } else {
        truncate_utf8(&parts.join("\n"), MAX_OUTPUT_BYTES)
    };

    LocalToolResult {
        ok: !timed_out && exit_ok,
        output: combined,
    }
}

fn tool_read(args: &Value, default_cwd: &str) -> LocalToolResult {
    let raw_path = arg_str(args, "path");
    if raw_path.trim().is_empty() {
        return LocalToolResult {
            ok: false,
            output: "path 不能为空。".to_string(),
        };
    }
    let path = resolve_path(&raw_path, default_cwd);
    let file = match File::open(&path) {
        Ok(f) => f,
        Err(e) => {
            return LocalToolResult {
                ok: false,
                output: format!("读取失败（{}）：{e}", path.display()),
            }
        }
    };
    let start_line = arg_u64(args, "start_line").map(|n| n.max(1) as usize);
    let end_line = arg_u64(args, "end_line").map(|n| n.max(1) as usize);

    let reader = BufReader::new(file);
    let mut out = String::new();
    let mut total_lines = 0usize;
    let mut truncated = false;

    for (idx, line_res) in reader.lines().enumerate() {
        let line_no = idx + 1;
        total_lines = line_no;
        if let Some(s) = start_line {
            if line_no < s {
                continue;
            }
        }
        if let Some(e) = end_line {
            if line_no > e {
                continue;
            }
        }
        let line = match line_res {
            Ok(l) => l,
            Err(e) => {
                return LocalToolResult {
                    ok: false,
                    output: format!("读取文本失败（可能为二进制文件）：{e}"),
                }
            }
        };
        if out.len() + line.len() + 1 > MAX_OUTPUT_BYTES {
            truncated = true;
            break;
        }
        if !out.is_empty() {
            out.push('\n');
        }
        out.push_str(&line);
    }

    if truncated {
        out.push_str(&format!(
            "\n…（已截断，上限 {} 字节；可用 start_line / end_line 分段读取）",
            MAX_OUTPUT_BYTES
        ));
    } else if out.is_empty() {
        out = if total_lines == 0 {
            "（文件为空）".to_string()
        } else {
            format!("（指定行范围无内容，文件共 {total_lines} 行）")
        };
    }

    LocalToolResult {
        ok: true,
        output: out,
    }
}

fn tool_write(args: &Value, default_cwd: &str) -> LocalToolResult {
    let raw_path = arg_str(args, "path");
    if raw_path.trim().is_empty() {
        return LocalToolResult {
            ok: false,
            output: "path 不能为空。".to_string(),
        };
    }
    let content = arg_str(args, "content");
    let path = resolve_path(&raw_path, default_cwd);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            if let Err(e) = fs::create_dir_all(parent) {
                return LocalToolResult {
                    ok: false,
                    output: format!("创建父目录失败（{}）：{e}", parent.display()),
                };
            }
        }
    }
    match fs::write(&path, content.as_bytes()) {
        Ok(()) => LocalToolResult {
            ok: true,
            output: format!("已写入 {}（{} 字节）", path.display(), content.len()),
        },
        Err(e) => LocalToolResult {
            ok: false,
            output: format!("写入失败（{}）：{e}", path.display()),
        },
    }
}

fn tool_edit(args: &Value, default_cwd: &str) -> LocalToolResult {
    let raw_path = arg_str(args, "path");
    let old_text = arg_str(args, "old_text");
    let new_text = arg_str(args, "new_text");
    let replace_all = arg_bool(args, "replace_all");

    if raw_path.trim().is_empty() || old_text.is_empty() {
        return LocalToolResult {
            ok: false,
            output: "path 和 old_text 不能为空。".to_string(),
        };
    }
    let path = resolve_path(&raw_path, default_cwd);
    let content = match fs::read_to_string(&path) {
        Ok(c) => c,
        Err(e) => {
            return LocalToolResult {
                ok: false,
                output: format!("读取文件失败（{}）：{e}", path.display()),
            }
        }
    };

    let (needle, replacement) = if content.contains(&old_text) {
        (old_text.clone(), new_text.clone())
    } else if content.contains("\r\n") && !old_text.contains("\r\n") {
        let crlf_old = old_text.replace('\n', "\r\n");
        let crlf_new = new_text.replace('\n', "\r\n");
        if content.contains(&crlf_old) {
            (crlf_old, crlf_new)
        } else {
            return LocalToolResult {
                ok: false,
                output: format!("在 {} 中未找到指定的 old_text。", path.display()),
            };
        }
    } else {
        return LocalToolResult {
            ok: false,
            output: format!("在 {} 中未找到指定的 old_text。", path.display()),
        };
    };

    let count = if replace_all {
        content.matches(&needle).count()
    } else {
        1
    };
    let updated = if replace_all {
        content.replace(&needle, &replacement)
    } else {
        content.replacen(&needle, &replacement, 1)
    };

    match fs::write(&path, updated.as_bytes()) {
        Ok(()) => LocalToolResult {
            ok: true,
            output: format!("已在 {} 中完成 {} 处替换。", path.display(), count),
        },
        Err(e) => LocalToolResult {
            ok: false,
            output: format!("写回文件失败（{}）：{e}", path.display()),
        },
    }
}

fn tool_list(args: &Value, default_cwd: &str) -> LocalToolResult {
    let raw_path = arg_str(args, "path");
    let root = if raw_path.trim().is_empty() {
        resolve_base_dir(default_cwd)
    } else {
        resolve_path(&raw_path, default_cwd)
    };
    if !root.is_dir() {
        return LocalToolResult {
            ok: false,
            output: format!("目录不存在：{}", root.display()),
        };
    }
    let max_depth = arg_u64(args, "max_depth").unwrap_or(2).clamp(1, 5) as usize;
    let mut lines: Vec<String> = Vec::new();
    let mut truncated = false;

    fn walk(
        base: &Path,
        dir: &Path,
        depth: usize,
        max_depth: usize,
        lines: &mut Vec<String>,
        truncated: &mut bool,
    ) {
        if depth > max_depth || *truncated {
            return;
        }
        let Ok(rd) = fs::read_dir(dir) else {
            return;
        };
        let mut entries: Vec<_> = rd.filter_map(|e| e.ok()).collect();
        entries.sort_by_key(|e| {
            let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
            (!is_dir, e.file_name().to_string_lossy().to_lowercase())
        });
        for entry in entries {
            if lines.len() >= MAX_LIST_ENTRIES {
                *truncated = true;
                return;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            let ft = match entry.file_type() {
                Ok(t) => t,
                Err(_) => continue,
            };
            let p = entry.path();
            let rel = p
                .strip_prefix(base)
                .map(|r| r.display().to_string())
                .unwrap_or_else(|_| name.clone());
            if ft.is_dir() {
                if should_skip_dir(&name) {
                    continue;
                }
                lines.push(format!("{rel}/"));
                if depth < max_depth {
                    walk(base, &p, depth + 1, max_depth, lines, truncated);
                }
            } else {
                let sz = entry.metadata().map(|m| m.len()).unwrap_or(0);
                lines.push(format!("{rel} ({sz} B)"));
            }
        }
    }

    walk(&root, &root, 1, max_depth, &mut lines, &mut truncated);
    let mut out = format!("目录：{}\n{}", root.display(), lines.join("\n"));
    if lines.is_empty() {
        out = format!("目录：{}（空）", root.display());
    } else if truncated {
        out.push_str(&format!("\n…（已达到 {MAX_LIST_ENTRIES} 条上限，请缩小目录或深度）"));
    }
    LocalToolResult {
        ok: true,
        output: truncate_utf8(&out, MAX_OUTPUT_BYTES),
    }
}

fn tool_search(args: &Value, default_cwd: &str) -> LocalToolResult {
    let pattern = arg_str(args, "pattern");
    if pattern.trim().is_empty() {
        return LocalToolResult {
            ok: false,
            output: "pattern 不能为空。".to_string(),
        };
    }
    let raw_path = arg_str(args, "path");
    let root = if raw_path.trim().is_empty() {
        resolve_base_dir(default_cwd)
    } else {
        resolve_path(&raw_path, default_cwd)
    };
    if !root.exists() {
        return LocalToolResult {
            ok: false,
            output: format!("搜索路径不存在：{}", root.display()),
        };
    }
    let mode = {
        let m = arg_str(args, "mode").trim().to_ascii_lowercase();
        if m == "name" { "name" } else { "content" }
    };
    let pat_lower = pattern.to_lowercase();
    let mut hits: Vec<String> = Vec::new();
    let mut truncated = false;

    fn search_dir(
        dir: &Path,
        depth: usize,
        mode: &str,
        pat_lower: &str,
        hits: &mut Vec<String>,
        truncated: &mut bool,
    ) {
        if depth > MAX_SEARCH_DEPTH || *truncated {
            return;
        }
        let Ok(rd) = fs::read_dir(dir) else {
            return;
        };
        for entry in rd.filter_map(|e| e.ok()) {
            if hits.len() >= MAX_SEARCH_HITS {
                *truncated = true;
                return;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            let ft = match entry.file_type() {
                Ok(t) => t,
                Err(_) => continue,
            };
            let p = entry.path();
            if ft.is_dir() {
                if should_skip_dir(&name) {
                    continue;
                }
                if mode == "name" && name.to_lowercase().contains(pat_lower) {
                    hits.push(format!("{}/", p.display()));
                }
                search_dir(&p, depth + 1, mode, pat_lower, hits, truncated);
            } else if ft.is_file() {
                if mode == "name" {
                    if name.to_lowercase().contains(pat_lower) {
                        hits.push(p.display().to_string());
                    }
                } else {
                    let meta = match entry.metadata() {
                        Ok(m) => m,
                        Err(_) => continue,
                    };
                    if meta.len() > MAX_SEARCH_FILE_BYTES {
                        continue;
                    }
                    let Ok(bytes) = fs::read(&p) else {
                        continue;
                    };
                    if bytes.iter().take(1024).any(|&b| b == 0) {
                        continue;
                    }
                    let text = String::from_utf8_lossy(&bytes);
                    for (idx, line) in text.lines().enumerate() {
                        if line.to_lowercase().contains(pat_lower) {
                            let preview: String = line.chars().take(180).collect();
                            hits.push(format!("{}:{}: {}", p.display(), idx + 1, preview));
                            if hits.len() >= MAX_SEARCH_HITS {
                                *truncated = true;
                                return;
                            }
                        }
                    }
                }
            }
        }
    }

    if root.is_file() {
        if mode == "name" {
            if let Some(name) = root.file_name().map(|n| n.to_string_lossy().to_lowercase()) {
                if name.contains(&pat_lower) {
                    hits.push(root.display().to_string());
                }
            }
        } else if let Ok(bytes) = fs::read(&root) {
            if !bytes.iter().take(1024).any(|&b| b == 0) {
                let text = String::from_utf8_lossy(&bytes);
                for (idx, line) in text.lines().enumerate() {
                    if line.to_lowercase().contains(&pat_lower) {
                        let preview: String = line.chars().take(180).collect();
                        hits.push(format!("{}:{}: {}", root.display(), idx + 1, preview));
                        if hits.len() >= MAX_SEARCH_HITS {
                            truncated = true;
                            break;
                        }
                    }
                }
            }
        }
    } else {
        search_dir(&root, 0, mode, &pat_lower, &mut hits, &mut truncated);
    }

    if hits.is_empty() {
        return LocalToolResult {
            ok: true,
            output: format!("未找到匹配「{pattern}」的结果（目录：{}）。", root.display()),
        };
    }
    let mut out = hits.join("\n");
    if truncated {
        out.push_str(&format!("\n…（已达到 {MAX_SEARCH_HITS} 条结果上限）"));
    }
    LocalToolResult {
        ok: true,
        output: truncate_utf8(&out, MAX_OUTPUT_BYTES),
    }
}

fn tool_open(args: &Value, default_cwd: &str) -> LocalToolResult {
    let raw_target = arg_str(args, "target").trim().to_string();
    if raw_target.is_empty() {
        return LocalToolResult {
            ok: false,
            output: "target 不能为空。".to_string(),
        };
    }
    let lower = raw_target.to_ascii_lowercase();
    let is_url = lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("mailto:");
    let target = if is_url {
        raw_target
    } else {
        let resolved = resolve_path(&raw_target, default_cwd);
        if resolved.exists() {
            resolved.display().to_string()
        } else {
            raw_target
        }
    };

    #[cfg(target_os = "windows")]
    let status = {
        let escaped = target.replace('\'', "''");
        let ps = format!("Start-Process -FilePath '{escaped}'");
        let mut c = Command::new("powershell.exe");
        c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command"])
            .arg(ps)
            .creation_flags(CREATE_NO_WINDOW);
        c.status()
    };

    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg(&target).status();

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    let status = Command::new("xdg-open").arg(&target).status();

    match status {
        Ok(st) if st.success() => LocalToolResult {
            ok: true,
            output: format!("已打开：{target}"),
        },
        Ok(st) => LocalToolResult {
            ok: false,
            output: format!("打开失败（退出码 {}）：{target}", st.code().unwrap_or(-1)),
        },
        Err(e) => LocalToolResult {
            ok: false,
            output: format!("打开失败（{target}）：{e}"),
        },
    }
}
