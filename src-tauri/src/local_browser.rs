use serde_json::{json, Value};
use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::local_tools::{resolve_path, truncate_utf8, LocalToolResult};

const MANAGED_CDP_PORT: u16 = 9229;
const FALLBACK_CDP_PORT: u16 = 9222;
const MAX_OUTPUT_BYTES: usize = 32 * 1024;

static ACTIVE_TAB_ID: Mutex<Option<String>> = Mutex::new(None);
static CDP_COUNTER: AtomicU64 = AtomicU64::new(1);

fn next_id() -> u64 {
    CDP_COUNTER.fetch_add(1, Ordering::Relaxed)
}

fn now_nanos() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(1)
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

fn arg_f64(args: &Value, key: &str) -> Option<f64> {
    args.get(key).and_then(|v| v.as_f64())
}

fn arg_bool(args: &Value, key: &str) -> Option<bool> {
    args.get(key).and_then(|v| v.as_bool())
}

fn ok_res(msg: String) -> LocalToolResult {
    LocalToolResult {
        ok: true,
        output: truncate_utf8(&msg, MAX_OUTPUT_BYTES),
    }
}

fn err_res(msg: String) -> LocalToolResult {
    LocalToolResult {
        ok: false,
        output: truncate_utf8(&msg, MAX_OUTPUT_BYTES),
    }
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
        out.push(if i + 1 < bytes.len() { TABLE[((triple >> 6) & 0x3F) as usize] as char } else { '=' });
        out.push(if i + 2 < bytes.len() { TABLE[(triple & 0x3F) as usize] as char } else { '=' });
        i += 3;
    }
    out
}

fn b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity((input.len() * 3) / 4);
    let mut buf: u32 = 0;
    let mut bits: u8 = 0;
    for b in input.bytes() {
        if b == b'=' {
            break;
        }
        if b.is_ascii_whitespace() {
            continue;
        }
        let v = b64_val(b).ok_or_else(|| "Base64 数据无效".to_string())?;
        buf = (buf << 6) | (v as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Ok(out)
}

fn percent_encode_query(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~' | b':' | b'/') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn normalize_url(raw: &str) -> String {
    let text = raw.trim();
    if text.is_empty() {
        return "about:blank".to_string();
    }
    let low = text.to_ascii_lowercase();
    if low.starts_with("http://")
        || low.starts_with("https://")
        || low.starts_with("chrome://")
        || low.starts_with("edge://")
        || low.starts_with("about:")
        || low.starts_with("file://")
    {
        return text.to_string();
    }
    if !text.contains(' ') && text.contains('.') {
        return format!("https://{text}");
    }
    format!("https://www.google.com/search?q={}", percent_encode_query(text))
}

// ==================== Minimal HTTP/1.1 client for CDP ====================

fn decode_chunked(body: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut pos = 0;
    while pos < body.len() {
        let Some(rel_end) = body[pos..].windows(2).position(|w| w == b"\r\n") else {
            break;
        };
        let size_str = String::from_utf8_lossy(&body[pos..pos + rel_end]);
        let hex_part = size_str.split(';').next().unwrap_or("").trim();
        let Ok(chunk_len) = usize::from_str_radix(hex_part, 16) else {
            break;
        };
        pos += rel_end + 2;
        if chunk_len == 0 || pos + chunk_len > body.len() {
            break;
        }
        out.extend_from_slice(&body[pos..pos + chunk_len]);
        pos += chunk_len;
        if pos + 2 <= body.len() && &body[pos..pos + 2] == b"\r\n" {
            pos += 2;
        }
    }
    out
}

fn http_request(port: u16, method: &str, path: &str, timeout_ms: u64) -> Result<(u16, String), String> {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(timeout_ms.min(2000)))
        .map_err(|e| format!("无法连接浏览器调试端口 {port}：{e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(timeout_ms)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(timeout_ms)));

    let req = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n"
    );
    stream
        .write_all(req.as_bytes())
        .map_err(|e| format!("发送 CDP HTTP 请求失败：{e}"))?;

    let mut raw = Vec::new();
    stream
        .read_to_end(&mut raw)
        .map_err(|e| format!("读取 CDP HTTP 响应失败：{e}"))?;

    let header_end = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(|| "CDP HTTP 响应格式异常".to_string())?;
    let head = String::from_utf8_lossy(&raw[..header_end]);
    let body_raw = &raw[header_end + 4..];

    let status = head
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|c| c.parse::<u16>().ok())
        .unwrap_or(0);

    let is_chunked = head.lines().any(|l| {
        let low = l.to_ascii_lowercase();
        low.starts_with("transfer-encoding:") && low.contains("chunked")
    });
    let body = if is_chunked {
        String::from_utf8_lossy(&decode_chunked(body_raw)).into_owned()
    } else {
        String::from_utf8_lossy(body_raw).into_owned()
    };
    Ok((status, body))
}

// ==================== Minimal RFC 6455 WebSocket client ====================

fn parse_ws_url(ws_url: &str) -> Result<(u16, String), String> {
    let rest = ws_url
        .strip_prefix("ws://")
        .ok_or_else(|| format!("不支持的 WebSocket 地址：{ws_url}"))?;
    let (host_port, path) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, "/"),
    };
    let port = host_port
        .rsplit(':')
        .next()
        .and_then(|p| p.parse::<u16>().ok())
        .unwrap_or(MANAGED_CDP_PORT);
    Ok((port, path.to_string()))
}

fn read_http_headers(stream: &mut TcpStream) -> Result<String, String> {
    let mut buf = Vec::with_capacity(512);
    let mut byte = [0u8; 1];
    while buf.len() < 16384 {
        let n = stream
            .read(&mut byte)
            .map_err(|e| format!("读取 WebSocket 握手响应失败：{e}"))?;
        if n == 0 {
            return Err("WebSocket 握手连接意外关闭".to_string());
        }
        buf.push(byte[0]);
        if buf.len() >= 4 && &buf[buf.len() - 4..] == b"\r\n\r\n" {
            return Ok(String::from_utf8_lossy(&buf).into_owned());
        }
    }
    Err("WebSocket 握手响应头过长".to_string())
}

fn ws_write_frame(stream: &mut TcpStream, opcode: u8, payload: &[u8]) -> Result<(), String> {
    let mut frame = Vec::with_capacity(payload.len() + 14);
    frame.push(0x80 | (opcode & 0x0F)); // FIN=1
    let len = payload.len();
    if len <= 125 {
        frame.push(0x80 | (len as u8)); // MASK=1
    } else if len <= 65535 {
        frame.push(0x80 | 126);
        frame.extend_from_slice(&(len as u16).to_be_bytes());
    } else {
        frame.push(0x80 | 127);
        frame.extend_from_slice(&(len as u64).to_be_bytes());
    }
    let mask_seed = now_nanos() ^ next_id().wrapping_mul(0x9E37_79B9_7F4A_7C15);
    let mask = [
        (mask_seed & 0xFF) as u8,
        ((mask_seed >> 8) & 0xFF) as u8,
        ((mask_seed >> 16) & 0xFF) as u8,
        ((mask_seed >> 24) & 0xFF) as u8,
    ];
    frame.extend_from_slice(&mask);
    for (i, &b) in payload.iter().enumerate() {
        frame.push(b ^ mask[i & 3]);
    }
    stream
        .write_all(&frame)
        .map_err(|e| format!("发送 WebSocket 帧失败：{e}"))
}

fn ws_read_frame(stream: &mut TcpStream) -> Result<(bool, u8, Vec<u8>), String> {
    let mut hdr = [0u8; 2];
    stream
        .read_exact(&mut hdr)
        .map_err(|e| format!("读取 WebSocket 帧头失败：{e}"))?;
    let fin = (hdr[0] & 0x80) != 0;
    let opcode = hdr[0] & 0x0F;
    let masked = (hdr[1] & 0x80) != 0;
    let mut payload_len = (hdr[1] & 0x7F) as u64;
    if payload_len == 126 {
        let mut ext = [0u8; 2];
        stream
            .read_exact(&mut ext)
            .map_err(|e| format!("读取 WebSocket 长度失败：{e}"))?;
        payload_len = u16::from_be_bytes(ext) as u64;
    } else if payload_len == 127 {
        let mut ext = [0u8; 8];
        stream
            .read_exact(&mut ext)
            .map_err(|e| format!("读取 WebSocket 长度失败：{e}"))?;
        payload_len = u64::from_be_bytes(ext);
    }
    if payload_len > 64 * 1024 * 1024 {
        return Err("WebSocket 帧超过 64 MB 上限".to_string());
    }
    let mut mask = [0u8; 4];
    if masked {
        stream
            .read_exact(&mut mask)
            .map_err(|e| format!("读取 WebSocket 掩码失败：{e}"))?;
    }
    let mut data = vec![0u8; payload_len as usize];
    if payload_len > 0 {
        stream
            .read_exact(&mut data)
            .map_err(|e| format!("读取 WebSocket 数据失败：{e}"))?;
    }
    if masked {
        for (i, b) in data.iter_mut().enumerate() {
            *b ^= mask[i & 3];
        }
    }
    Ok((fin, opcode, data))
}

fn cdp_call(ws_url: &str, method: &str, params: Value, timeout_sec: u64) -> Result<Value, String> {
    let (port, path) = parse_ws_url(ws_url)?;
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(3))
        .map_err(|e| format!("连接浏览器 WebSocket 失败：{e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(timeout_sec.max(5))));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

    let key_raw = format!("{:016x}", now_nanos() ^ next_id());
    let ws_key = base64_encode(key_raw.as_bytes());
    let handshake = format!(
        "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {ws_key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
    );
    stream
        .write_all(handshake.as_bytes())
        .map_err(|e| format!("发送 WebSocket 握手失败：{e}"))?;
    let resp_head = read_http_headers(&mut stream)?;
    if !resp_head.lines().next().unwrap_or("").contains("101") {
        return Err(format!("WebSocket 握手失败：{resp_head}"));
    }

    let req_id = next_id();
    let msg = json!({
        "id": req_id,
        "method": method,
        "params": params,
    })
    .to_string();
    ws_write_frame(&mut stream, 0x01, msg.as_bytes())?;

    let deadline = Instant::now() + Duration::from_secs(timeout_sec.max(5));
    let mut frag_buf: Vec<u8> = Vec::new();
    let mut in_frag = false;

    loop {
        if Instant::now() >= deadline {
            return Err(format!("CDP 指令超时：{method}"));
        }
        let (fin, opcode, data) = ws_read_frame(&mut stream)?;
        match opcode {
            0x08 => return Err("浏览器关闭了 CDP 连接".to_string()),
            0x09 => {
                let _ = ws_write_frame(&mut stream, 0x0A, &data);
            }
            0x0A => {}
            0x01 | 0x02 | 0x00 => {
                if opcode != 0x00 {
                    frag_buf.clear();
                    in_frag = !fin;
                }
                frag_buf.extend_from_slice(&data);
                if fin || !in_frag {
                    in_frag = false;
                    let text = String::from_utf8_lossy(&frag_buf);
                    if let Ok(val) = serde_json::from_str::<Value>(&text) {
                        if val.get("id").and_then(|v| v.as_u64()) == Some(req_id) {
                            let _ = ws_write_frame(&mut stream, 0x08, &[]);
                            if let Some(err) = val.get("error") {
                                return Err(format!("CDP 错误：{err}"));
                            }
                            return Ok(val.get("result").cloned().unwrap_or(json!({})));
                        }
                    }
                    frag_buf.clear();
                }
            }
            _ => {}
        }
    }
}

// ==================== Browser discovery & launch ====================

fn probe_cdp_port(port: u16) -> bool {
    matches!(http_request(port, "GET", "/json/version", 800), Ok((200, body)) if body.contains("webSocketDebuggerUrl"))
}

fn find_browser_exe() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        let mut candidates: Vec<PathBuf> = Vec::new();
        for env_key in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
            if let Ok(base) = std::env::var(env_key) {
                let b = PathBuf::from(base);
                candidates.push(b.join("Google\\Chrome\\Application\\chrome.exe"));
                candidates.push(b.join("Microsoft\\Edge\\Application\\msedge.exe"));
            }
        }
        return candidates.into_iter().find(|p| p.is_file());
    }
    #[cfg(target_os = "macos")]
    {
        let candidates = [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ];
        return candidates.iter().map(PathBuf::from).find(|p| p.is_file());
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let candidates = [
            "/usr/bin/google-chrome",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/usr/bin/microsoft-edge",
        ];
        candidates.iter().map(PathBuf::from).find(|p| p.is_file())
    }
}

fn browser_profile_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            if !local.trim().is_empty() {
                return PathBuf::from(local).join("Xuyu").join("browser-profile");
            }
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        if !home.trim().is_empty() {
            return PathBuf::from(home).join(".xuyu").join("browser-profile");
        }
    }
    std::env::temp_dir().join("xuyu-browser-profile")
}

fn ensure_browser_port() -> Result<(u16, bool), String> {
    if probe_cdp_port(MANAGED_CDP_PORT) {
        return Ok((MANAGED_CDP_PORT, false));
    }
    if probe_cdp_port(FALLBACK_CDP_PORT) {
        return Ok((FALLBACK_CDP_PORT, false));
    }
    let exe = find_browser_exe()
        .ok_or_else(|| "未在本机找到 Chrome 或 Edge 浏览器。请先安装 Chrome 或 Edge。".to_string())?;
    let profile = browser_profile_dir();
    let _ = fs::create_dir_all(&profile);

    Command::new(&exe)
        .arg(format!("--remote-debugging-port={MANAGED_CDP_PORT}"))
        .arg(format!("--user-data-dir={}", profile.display()))
        .arg("--no-first-run")
        .arg("--no-default-browser-check")
        .arg("about:blank")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("启动浏览器失败（{}）：{e}", exe.display()))?;

    let deadline = Instant::now() + Duration::from_secs(8);
    while Instant::now() < deadline {
        thread::sleep(Duration::from_millis(250));
        if probe_cdp_port(MANAGED_CDP_PORT) {
            return Ok((MANAGED_CDP_PORT, true));
        }
    }
    Err("浏览器已启动，但调试端口 9229 未能在 8 秒内就绪。".to_string())
}

#[derive(Clone, Debug)]
struct TabInfo {
    id: String,
    title: String,
    url: String,
    ws_url: String,
}

fn list_tabs(port: u16) -> Result<Vec<TabInfo>, String> {
    let (_, body) = http_request(port, "GET", "/json/list", 3000)?;
    let arr: Value = serde_json::from_str(&body).map_err(|e| format!("解析标签页列表失败：{e}"))?;
    let mut tabs = Vec::new();
    if let Some(items) = arr.as_array() {
        for it in items {
            if it.get("type").and_then(|v| v.as_str()) != Some("page") {
                continue;
            }
            let url = it.get("url").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if url.starts_with("chrome://omnibox-popup") || url.starts_with("devtools://") {
                continue;
            }
            let id = it.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if id.is_empty() {
                continue;
            }
            let title = it.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let ws_url = it
                .get("webSocketDebuggerUrl")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            tabs.push(TabInfo { id, title, url, ws_url });
        }
    }
    Ok(tabs)
}

fn resolve_target_tab(port: u16, requested_id: &str) -> Result<TabInfo, String> {
    let mut tabs = list_tabs(port)?;
    if tabs.is_empty() {
        let _ = open_new_tab(port, "about:blank")?;
        tabs = list_tabs(port)?;
    }
    if tabs.is_empty() {
        return Err("浏览器当前没有可用标签页。".to_string());
    }
    let req = requested_id.trim();
    if !req.is_empty() {
        if let Some(t) = tabs.iter().find(|t| t.id == req) {
            set_active_tab(&t.id);
            return Ok(t.clone());
        }
    }
    if let Ok(guard) = ACTIVE_TAB_ID.lock() {
        if let Some(ref aid) = *guard {
            if let Some(t) = tabs.iter().find(|t| t.id == *aid) {
                return Ok(t.clone());
            }
        }
    }
    let first = tabs[0].clone();
    set_active_tab(&first.id);
    Ok(first)
}

fn set_active_tab(id: &str) {
    if let Ok(mut guard) = ACTIVE_TAB_ID.lock() {
        *guard = Some(id.to_string());
    }
}

fn open_new_tab(port: u16, url: &str) -> Result<TabInfo, String> {
    let norm = normalize_url(url);
    let path = format!("/json/new?{}", percent_encode_query(&norm));
    let (status, body) = match http_request(port, "PUT", &path, 5000) {
        Ok((s, b)) if s == 200 => (s, b),
        _ => http_request(port, "GET", &path, 5000)?,
    };
    if status != 200 {
        return Err(format!("新建标签页失败（HTTP {status}）：{body}"));
    }
    let v: Value = serde_json::from_str(&body).map_err(|e| format!("解析新标签页响应失败：{e}"))?;
    let tab = TabInfo {
        id: v.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        title: v.get("title").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        url: v.get("url").and_then(|x| x.as_str()).unwrap_or(&norm).to_string(),
        ws_url: v.get("webSocketDebuggerUrl").and_then(|x| x.as_str()).unwrap_or("").to_string(),
    };
    if !tab.id.is_empty() {
        set_active_tab(&tab.id);
    }
    Ok(tab)
}

fn format_tabs(tabs: &[TabInfo], active_id: &str) -> String {
    if tabs.is_empty() {
        return "（无打开的网页标签页）".to_string();
    }
    tabs.iter()
        .enumerate()
        .map(|(i, t)| {
            let mark = if t.id == active_id { "*" } else { " " };
            let title = if t.title.is_empty() { "(无标题)" } else { t.title.as_str() };
            format!("{mark} [{i}] id={} | {} | {}", t.id, title, t.url)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn eval_js(ws_url: &str, expr: &str) -> Result<Value, String> {
    let res = cdp_call(
        ws_url,
        "Runtime.evaluate",
        json!({
            "expression": expr,
            "awaitPromise": true,
            "returnByValue": true,
        }),
        20,
    )?;
    if let Some(exc) = res.get("exceptionDetails") {
        let msg = exc
            .get("text")
            .and_then(|v| v.as_str())
            .unwrap_or("JavaScript 执行异常");
        return Err(msg.to_string());
    }
    Ok(res
        .get("result")
        .and_then(|r| r.get("value"))
        .cloned()
        .unwrap_or(Value::Null))
}

fn current_page_meta(ws_url: &str) -> (String, String) {
    let val = eval_js(
        ws_url,
        "({ url: location.href, title: document.title })",
    )
    .unwrap_or(json!({}));
    (
        val.get("url").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        val.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string(),
    )
}

fn dispatch_key(ws_url: &str, key: &str) -> Result<(), String> {
    let (code, vk, text) = match key {
        "Enter" => ("Enter", 13, "\r"),
        "Tab" => ("Tab", 9, "\t"),
        "Escape" | "Esc" => ("Escape", 27, ""),
        "Backspace" => ("Backspace", 8, ""),
        "Delete" => ("Delete", 46, ""),
        "Space" | " " => ("Space", 32, " "),
        "ArrowUp" => ("ArrowUp", 38, ""),
        "ArrowDown" => ("ArrowDown", 40, ""),
        "ArrowLeft" => ("ArrowLeft", 37, ""),
        "ArrowRight" => ("ArrowRight", 39, ""),
        "Home" => ("Home", 36, ""),
        "End" => ("End", 35, ""),
        "PageUp" => ("PageUp", 33, ""),
        "PageDown" => ("PageDown", 34, ""),
        other => (other, 0, if other.chars().count() == 1 { other } else { "" }),
    };
    let mut down = json!({
        "type": "keyDown",
        "key": if key == "Space" { " " } else { key },
        "code": code,
        "windowsVirtualKeyCode": vk,
        "nativeVirtualKeyCode": vk,
    });
    if !text.is_empty() {
        down["text"] = json!(text);
        down["unmodifiedText"] = json!(text);
    }
    let _ = cdp_call(ws_url, "Input.dispatchKeyEvent", down, 10)?;
    let _ = cdp_call(
        ws_url,
        "Input.dispatchKeyEvent",
        json!({
            "type": "keyUp",
            "key": if key == "Space" { " " } else { key },
            "code": code,
            "windowsVirtualKeyCode": vk,
            "nativeVirtualKeyCode": vk,
        }),
        10,
    )?;
    Ok(())
}

// ==================== Public Dispatcher ====================

pub fn run_local_browser(args: &Value, default_cwd: &str) -> LocalToolResult {
    let action = arg_str(args, "action").trim().to_ascii_lowercase();
    if action.is_empty() {
        return err_res("缺少 action 参数（如 launch / tabs / navigate / snapshot / click / fill）。".to_string());
    }

    let (port, just_launched) = match ensure_browser_port() {
        Ok(p) => p,
        Err(e) => return err_res(e),
    };

    let req_tab_id = arg_str(args, "tab_id");

    match action.as_str() {
        "launch" | "status" => {
            let tabs = match list_tabs(port) {
                Ok(t) => t,
                Err(e) => return err_res(e),
            };
            let active = resolve_target_tab(port, &req_tab_id).map(|t| t.id).unwrap_or_default();
            let note = if just_launched {
                format!("已启动本机浏览器（CDP 端口 {port}，登录态自动保存于 {}）。", browser_profile_dir().display())
            } else {
                format!("已连接本机浏览器（CDP 端口 {port}）。")
            };
            ok_res(format!("{note}\n标签页：\n{}", format_tabs(&tabs, &active)))
        }
        "tabs" => {
            let tabs = match list_tabs(port) {
                Ok(t) => t,
                Err(e) => return err_res(e),
            };
            let active = resolve_target_tab(port, &req_tab_id).map(|t| t.id).unwrap_or_default();
            ok_res(format_tabs(&tabs, &active))
        }
        "new_tab" => {
            let url = arg_str(args, "url");
            match open_new_tab(port, &url) {
                Ok(t) => ok_res(format!("已打开新标签页：id={} | {}", t.id, t.url)),
                Err(e) => err_res(e),
            }
        }
        "select_tab" => {
            if req_tab_id.trim().is_empty() {
                return err_res("select_tab 需要提供 tab_id。".to_string());
            }
            let _ = http_request(port, "GET", &format!("/json/activate/{}", req_tab_id.trim()), 3000);
            match resolve_target_tab(port, &req_tab_id) {
                Ok(t) => ok_res(format!("已切换到标签页：id={} | {} | {}", t.id, t.title, t.url)),
                Err(e) => err_res(e),
            }
        }
        "close_tab" => {
            let target_id = if !req_tab_id.trim().is_empty() {
                req_tab_id.trim().to_string()
            } else {
                match resolve_target_tab(port, "") {
                    Ok(t) => t.id,
                    Err(e) => return err_res(e),
                }
            };
            match http_request(port, "GET", &format!("/json/close/{target_id}"), 3000) {
                Ok((200, _)) => {
                    if let Ok(mut guard) = ACTIVE_TAB_ID.lock() {
                        if guard.as_deref() == Some(&target_id) {
                            *guard = None;
                        }
                    }
                    ok_res(format!("已关闭标签页：{target_id}"))
                }
                Ok((s, b)) => err_res(format!("关闭标签页失败（HTTP {s}）：{b}")),
                Err(e) => err_res(e),
            }
        }
        "navigate" => {
            let raw_url = arg_str(args, "url");
            if raw_url.trim().is_empty() {
                return err_res("navigate 需要提供 url。".to_string());
            }
            let tab = match resolve_target_tab(port, &req_tab_id) {
                Ok(t) => t,
                Err(e) => return err_res(e),
            };
            let target_url = normalize_url(&raw_url);
            if let Err(e) = cdp_call(&tab.ws_url, "Page.navigate", json!({ "url": target_url }), 20) {
                return err_res(e);
            }
            thread::sleep(Duration::from_millis(1200));
            let (cur_url, cur_title) = current_page_meta(&tab.ws_url);
            ok_res(format!(
                "已导航到：{}\n标题：{}",
                if cur_url.is_empty() { &target_url } else { &cur_url },
                cur_title
            ))
        }
        "back" | "forward" | "reload" => {
            let tab = match resolve_target_tab(port, &req_tab_id) {
                Ok(t) => t,
                Err(e) => return err_res(e),
            };
            let r = match action.as_str() {
                "back" => eval_js(&tab.ws_url, "history.back(); true").map(|_| ()),
                "forward" => eval_js(&tab.ws_url, "history.forward(); true").map(|_| ()),
                _ => cdp_call(&tab.ws_url, "Page.reload", json!({}), 15).map(|_| ()),
            };
            if let Err(e) = r {
                return err_res(e);
            }
            thread::sleep(Duration::from_millis(1000));
            let (cur_url, cur_title) = current_page_meta(&tab.ws_url);
            ok_res(format!("已执行 {action}\n当前：{cur_url}\n标题：{cur_title}"))
        }
        "snapshot" => {
            let tab = match resolve_target_tab(port, &req_tab_id) {
                Ok(t) => t,
                Err(e) => return err_res(e),
            };
            let js = r#"(function(){
                const isVis = (el) => {
                    const r = el.getBoundingClientRect();
                    if (r.width <= 0 || r.height <= 0) return false;
                    const s = getComputedStyle(el);
                    return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
                };
                document.querySelectorAll('[data-xuyu-ref]').forEach(el => el.removeAttribute('data-xuyu-ref'));
                const els = Array.from(document.querySelectorAll('a,button,input,textarea,select,[role="button"],[role="link"],[role="textbox"],[contenteditable="true"]'));
                const items = [];
                let ref = 1;
                for (const el of els) {
                    if (ref > 80) break;
                    if (!isVis(el)) continue;
                    el.setAttribute('data-xuyu-ref', String(ref));
                    const tag = el.tagName.toLowerCase();
                    const type = el.getAttribute('type') || '';
                    const lbl = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
                    const href = tag === 'a' ? (el.getAttribute('href') || '').slice(0, 80) : '';
                    items.push(`[${ref}] <${tag}${type ? ' type='+type : ''}> ${lbl}${href ? ' -> '+href : ''}`);
                    ref++;
                }
                const text = (document.body ? (document.body.innerText || '') : '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 6000);
                return {
                    url: location.href,
                    title: document.title,
                    scrollY: Math.round(window.scrollY),
                    scrollHeight: Math.round(document.documentElement.scrollHeight),
                    viewportHeight: window.innerHeight,
                    items,
                    text
                };
            })()"#;
            match eval_js(&tab.ws_url, js) {
                Ok(v) => {
                    let url = v.get("url").and_then(|x| x.as_str()).unwrap_or("");
                    let title = v.get("title").and_then(|x| x.as_str()).unwrap_or("");
                    let sy = v.get("scrollY").and_then(|x| x.as_i64()).unwrap_or(0);
                    let sh = v.get("scrollHeight").and_then(|x| x.as_i64()).unwrap_or(0);
                    let vh = v.get("viewportHeight").and_then(|x| x.as_i64()).unwrap_or(0);
                    let items = v
                        .get("items")
                        .and_then(|x| x.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|x| x.as_str())
                                .collect::<Vec<_>>()
                                .join("\n")
                        })
                        .unwrap_or_default();
                    let text = v.get("text").and_then(|x| x.as_str()).unwrap_or("");
                    ok_res(format!(
                        "页面：{title}\nURL：{url}\n滚动：{sy} / {sh} (视口高 {vh})\n\n【可交互元素】\n{}\n\n【页面文本】\n{}",
                        if items.is_empty() { "（无）" } else { &items },
                        if text.is_empty() { "（无）" } else { text }
                    ))
                }
                Err(e) => err_res(e),
            }
        }
        "click" => {
            let tab = match resolve_target_tab(port, &req_tab_id) {
                Ok(t) => t,
                Err(e) => return err_res(e),
            };
            let (px, py, desc) = if let (Some(x), Some(y)) = (arg_f64(args, "x"), arg_f64(args, "y")) {
                (x, y, format!("坐标 ({x:.0}, {y:.0})"))
            } else {
                let ref_no = arg_u64(args, "ref");
                let selector = arg_str(args, "selector");
                let text = arg_str(args, "text");
                let query_json = json!({ "ref": ref_no, "selector": selector, "text": text }).to_string();
                let js = format!(
                    r#"(function(q){{
                        let el = null;
                        if (q.ref != null) el = document.querySelector(`[data-xuyu-ref="${{q.ref}}"]`);
                        if (!el && q.selector) el = document.querySelector(q.selector);
                        if (!el && q.text) {{
                            const needle = q.text.toLowerCase();
                            const cands = Array.from(document.querySelectorAll('a,button,[role="button"],[role="link"],input[type="submit"],label,span,div'));
                            el = cands.find(e => e.children.length === 0 && (e.innerText||'').trim().toLowerCase() === needle)
                              || cands.find(e => (e.innerText||'').toLowerCase().includes(needle));
                        }}
                        if (!el) return {{ ok: false, error: '未找到目标元素' }};
                        el.scrollIntoView({{ block: 'center', inline: 'center' }});
                        const r = el.getBoundingClientRect();
                        return {{
                            ok: true,
                            x: r.left + r.width / 2,
                            y: r.top + r.height / 2,
                            desc: `<${{el.tagName.toLowerCase()}}> ${{(el.innerText||el.getAttribute('aria-label')||'').replace(/\s+/g,' ').trim().slice(0,60)}}`
                        }};
                    }})({query_json})"#
                );
                let v = match eval_js(&tab.ws_url, &js) {
                    Ok(v) => v,
                    Err(e) => return err_res(e),
                };
                if !v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false) {
                    return err_res(
                        v.get("error")
                            .and_then(|x| x.as_str())
                            .unwrap_or("未找到目标元素")
                            .to_string(),
                    );
                }
                (
                    v.get("x").and_then(|x| x.as_f64()).unwrap_or(0.0),
                    v.get("y").and_then(|x| x.as_f64()).unwrap_or(0.0),
                    v.get("desc").and_then(|x| x.as_str()).unwrap_or("元素").to_string(),
                )
            };

            let _ = cdp_call(
                &tab.ws_url,
                "Input.dispatchMouseEvent",
                json!({ "type": "mouseMoved", "x": px, "y": py }),
                10,
            );
            let _ = cdp_call(
                &tab.ws_url,
                "Input.dispatchMouseEvent",
                json!({ "type": "mousePressed", "x": px, "y": py, "button": "left", "clickCount": 1 }),
                10,
            );
            let _ = cdp_call(
                &tab.ws_url,
                "Input.dispatchMouseEvent",
                json!({ "type": "mouseReleased", "x": px, "y": py, "button": "left", "clickCount": 1 }),
                10,
            );
            thread::sleep(Duration::from_millis(350));
            let (cur_url, cur_title) = current_page_meta(&tab.ws_url);
            ok_res(format!("已点击：{desc}\n当前：{cur_url} | {cur_title}"))
        }
        "fill" => {
            let tab = match resolve_target_tab(port, &req_tab_id) {
                Ok(t) => t,
                Err(e) => return err_res(e),
            };
            let text = arg_str(args, "text");
            let clear = arg_bool(args, "clear").unwrap_or(true);
            let press_enter = arg_bool(args, "press_enter").unwrap_or(false);
            let ref_no = arg_u64(args, "ref");
            let selector = arg_str(args, "selector");
            let q_json = json!({ "ref": ref_no, "selector": selector, "clear": clear }).to_string();
            let js = format!(
                r#"(function(q){{
                    let el = null;
                    if (q.ref != null) el = document.querySelector(`[data-xuyu-ref="${{q.ref}}"]`);
                    if (!el && q.selector) el = document.querySelector(q.selector);
                    if (!el) return {{ ok: false, error: '未找到输入框元素' }};
                    el.scrollIntoView({{ block: 'center' }});
                    el.focus();
                    if (q.clear) {{
                        if ('value' in el) {{
                            el.value = '';
                        }} else if (el.isContentEditable) {{
                            el.textContent = '';
                        }}
                        el.dispatchEvent(new Event('input', {{ bubbles: true }}));
                        el.dispatchEvent(new Event('change', {{ bubbles: true }}));
                    }}
                    return {{ ok: true }};
                }})({q_json})"#
            );
            let v = match eval_js(&tab.ws_url, &js) {
                Ok(v) => v,
                Err(e) => return err_res(e),
            };
            if !v.get("ok").and_then(|x| x.as_bool()).unwrap_or(false) {
                return err_res(
                    v.get("error")
                        .and_then(|x| x.as_str())
                        .unwrap_or("未找到输入框")
                        .to_string(),
                );
            }
            if !text.is_empty() {
                if let Err(e) = cdp_call(&tab.ws_url, "Input.insertText", json!({ "text": text }), 10) {
                    return err_res(e);
                }
            }
            if press_enter {
                let _ = dispatch_key(&tab.ws_url, "Enter");
                thread::sleep(Duration::from_millis(600));
            }
            ok_res(format!(
                "已填充文本（{} 字符）{}",
                text.chars().count(),
                if press_enter { "并按下 Enter" } else { "" }
            ))
        }
        "press_key" => {
            let key = arg_str(args, "key");
            if key.trim().is_empty() {
                return err_res("press_key 需要提供 key。".to_string());
            }
            let tab = match resolve_target_tab(port, &req_tab_id) {
                Ok(t) => t,
                Err(e) => return err_res(e),
            };
            match dispatch_key(&tab.ws_url, key.trim()) {
                Ok(()) => ok_res(format!("已按键：{}", key.trim())),
                Err(e) => err_res(e),
            }
        }
        "scroll" => {
            let tab = match resolve_target_tab(port, &req_tab_id) {
                Ok(t) => t,
                Err(e) => return err_res(e),
            };
            let dir = arg_str(args, "direction").trim().to_ascii_lowercase();
            let amt = arg_u64(args, "amount").unwrap_or(600) as i64;
            let js = match dir.as_str() {
                "up" => format!("window.scrollBy(0, -{amt}); ({{ y: Math.round(window.scrollY), max: document.documentElement.scrollHeight }})"),
                "top" => "window.scrollTo(0, 0); ({ y: Math.round(window.scrollY), max: document.documentElement.scrollHeight })".to_string(),
                "bottom" => "window.scrollTo(0, document.documentElement.scrollHeight); ({ y: Math.round(window.scrollY), max: document.documentElement.scrollHeight })".to_string(),
                _ => format!("window.scrollBy(0, {amt}); ({{ y: Math.round(window.scrollY), max: document.documentElement.scrollHeight }})"),
            };
            match eval_js(&tab.ws_url, &js) {
                Ok(v) => ok_res(format!(
                    "已滚动：y={} / max={}",
                    v.get("y").and_then(|x| x.as_i64()).unwrap_or(0),
                    v.get("max").and_then(|x| x.as_i64()).unwrap_or(0)
                )),
                Err(e) => err_res(e),
            }
        }
        "eval" => {
            let script = arg_str(args, "script");
            if script.trim().is_empty() {
                return err_res("eval 需要提供 script。".to_string());
            }
            let tab = match resolve_target_tab(port, &req_tab_id) {
                Ok(t) => t,
                Err(e) => return err_res(e),
            };
            match eval_js(&tab.ws_url, &script) {
                Ok(v) => {
                    let s = if v.is_string() {
                        v.as_str().unwrap_or("").to_string()
                    } else {
                        serde_json::to_string_pretty(&v).unwrap_or_else(|_| v.to_string())
                    };
                    ok_res(s)
                }
                Err(e) => err_res(e),
            }
        }
        "screenshot" => {
            let tab = match resolve_target_tab(port, &req_tab_id) {
                Ok(t) => t,
                Err(e) => return err_res(e),
            };
            let full_page = arg_bool(args, "full_page").unwrap_or(false);
            let res = match cdp_call(
                &tab.ws_url,
                "Page.captureScreenshot",
                json!({
                    "format": "png",
                    "captureBeyondViewport": full_page,
                }),
                25,
            ) {
                Ok(r) => r,
                Err(e) => return err_res(e),
            };
            let b64 = res.get("data").and_then(|v| v.as_str()).unwrap_or("");
            if b64.is_empty() {
                return err_res("截图返回为空。".to_string());
            }
            let bytes = match base64_decode(b64) {
                Ok(b) => b,
                Err(e) => return err_res(e),
            };
            let raw_path = arg_str(args, "path");
            let out_path = if !raw_path.trim().is_empty() {
                resolve_path(&raw_path, default_cwd)
            } else {
                std::env::temp_dir().join(format!("xuyu-browser-{}.png", now_nanos() / 1_000_000))
            };
            if let Some(parent) = out_path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            match fs::write(&out_path, &bytes) {
                Ok(()) => ok_res(format!(
                    "已保存浏览器截图：{}（{} 字节）",
                    out_path.display(),
                    bytes.len()
                )),
                Err(e) => err_res(format!("保存截图失败：{e}")),
            }
        }
        "wait" => {
            let selector = arg_str(args, "selector");
            if selector.trim().is_empty() {
                let ms = arg_u64(args, "ms").unwrap_or(1000).clamp(50, 15000);
                thread::sleep(Duration::from_millis(ms));
                return ok_res(format!("已等待 {ms} ms"));
            }
            let tab = match resolve_target_tab(port, &req_tab_id) {
                Ok(t) => t,
                Err(e) => return err_res(e),
            };
            let timeout_sec = arg_u64(args, "timeout_sec").unwrap_or(10).clamp(1, 30);
            let sel_json = json!(selector).to_string();
            let deadline = Instant::now() + Duration::from_secs(timeout_sec);
            while Instant::now() < deadline {
                let js = format!("Boolean(document.querySelector({sel_json}))");
                if let Ok(Value::Bool(true)) = eval_js(&tab.ws_url, &js) {
                    return ok_res(format!("已等待到元素：{selector}"));
                }
                thread::sleep(Duration::from_millis(300));
            }
            err_res(format!("等待元素超时（>{timeout_sec}s）：{selector}"))
        }
        other => err_res(format!("未知的 local_browser 操作：{other}")),
    }
}
