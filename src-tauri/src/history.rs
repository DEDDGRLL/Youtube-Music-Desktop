//! The listening history (what Stats and Wrapped are built from), kept as a file in the app's data folder.
//!
//! It used to live in the window's browser storage, which Windows can throw away: a reinstall or update,
//! signing out (that clears the shared browser data), or running a dev build all lost it. A plain file in
//! %APPDATA%\dev.ytmdesktop.app survives all of those.
//!
//! One listen per line, as JSON. Appending a line is cheap, and a half-written last line (power cut) is
//! simply skipped when reading.

use serde_json::Value;
use std::{
    collections::HashSet,
    fs::{self, OpenOptions},
    io::Write,
    path::PathBuf,
    sync::Mutex,
};
use tauri::{AppHandle, Manager, WebviewWindow};

#[derive(Default)]
pub struct HistoryLock(pub Mutex<()>);

const FILE: &str = "listening-history.jsonl";
/// Written once the old browser-storage history has been copied over, so it is only copied once.
const IMPORTED_MARKER: &str = "listening-history.imported";

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn ts(v: &Value) -> f64 {
    v.get("ts").and_then(Value::as_f64).unwrap_or(0.0)
}

/// Same song starting at the same moment = the same listen.
fn key(v: &Value) -> (String, i64) {
    (v.get("id").and_then(Value::as_str).unwrap_or_default().to_string(), ts(v) as i64)
}

fn read_all(app: &AppHandle) -> Result<Vec<Value>, String> {
    let path = dir(app)?.join(FILE);
    let text = match fs::read_to_string(&path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.to_string()),
    };
    let mut all: Vec<Value> = text
        .lines()
        .filter(|l| !l.trim().is_empty())
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .filter(Value::is_object)
        .collect();
    all.sort_by(|a, b| ts(a).total_cmp(&ts(b)));
    Ok(all)
}

fn append(app: &AppHandle, listens: &[Value]) -> Result<(), String> {
    if listens.is_empty() {
        return Ok(());
    }
    let mut out = String::new();
    for l in listens {
        out.push_str(&serde_json::to_string(l).map_err(|e| e.to_string())?);
        out.push('\n');
    }
    let mut f = OpenOptions::new().create(true).append(true).open(dir(app)?.join(FILE)).map_err(|e| e.to_string())?;
    f.write_all(out.as_bytes()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn history_add(window: WebviewWindow, app: AppHandle, state: tauri::State<HistoryLock>, listen: Value) -> Result<(), String> {
    crate::only(&window, "main")?;
    if !listen.is_object() {
        return Err("not a listen".into());
    }
    let _g = state.0.lock().unwrap_or_else(|e| e.into_inner());
    append(&app, &[listen])
}

/// Every listen at or after `since` (milliseconds), oldest first.
#[tauri::command]
pub fn history_since(window: WebviewWindow, app: AppHandle, state: tauri::State<HistoryLock>, since: f64) -> Result<Vec<Value>, String> {
    crate::only(&window, "main")?;
    let _g = state.0.lock().unwrap_or_else(|e| e.into_inner());
    Ok(read_all(&app)?.into_iter().filter(|l| ts(l) >= since).collect())
}

/// The most recent listens, newest first.
#[tauri::command]
pub fn history_recent(window: WebviewWindow, app: AppHandle, state: tauri::State<HistoryLock>, limit: usize) -> Result<Vec<Value>, String> {
    crate::only(&window, "main")?;
    let _g = state.0.lock().unwrap_or_else(|e| e.into_inner());
    Ok(read_all(&app)?.into_iter().rev().take(limit).collect())
}

#[tauri::command]
pub fn history_count(window: WebviewWindow, app: AppHandle, state: tauri::State<HistoryLock>) -> Result<usize, String> {
    crate::only(&window, "main")?;
    let _g = state.0.lock().unwrap_or_else(|e| e.into_inner());
    Ok(read_all(&app)?.len())
}

#[tauri::command]
pub fn history_clear(window: WebviewWindow, app: AppHandle, state: tauri::State<HistoryLock>) -> Result<(), String> {
    crate::only(&window, "main")?;
    let _g = state.0.lock().unwrap_or_else(|e| e.into_inner());
    fs::write(dir(&app)?.join(FILE), "").map_err(|e| e.to_string())
}

/// True once the old browser-storage history has been copied into the file.
#[tauri::command]
pub fn history_imported(window: WebviewWindow, app: AppHandle) -> Result<bool, String> {
    crate::only(&window, "main")?;
    Ok(dir(&app)?.join(IMPORTED_MARKER).exists())
}

/// Adds listens that aren't already in the file (used to bring over the old history). Returns how many were added.
#[tauri::command]
pub fn history_import(window: WebviewWindow, app: AppHandle, state: tauri::State<HistoryLock>, listens: Vec<Value>, mark_imported: bool) -> Result<usize, String> {
    crate::only(&window, "main")?;
    let _g = state.0.lock().unwrap_or_else(|e| e.into_inner());
    let mut seen: HashSet<(String, i64)> = read_all(&app)?.iter().map(key).collect();
    let fresh: Vec<Value> = listens.into_iter().filter(|l| l.is_object() && seen.insert(key(l))).collect();
    append(&app, &fresh)?;
    if mark_imported {
        fs::write(dir(&app)?.join(IMPORTED_MARKER), "").map_err(|e| e.to_string())?;
    }
    Ok(fresh.len())
}
