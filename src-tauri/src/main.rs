#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod account;
mod crypto;
#[cfg(test)]
mod tests;
mod vault;

use account::{Detail, Edit, PrivateField};
use std::{fs, path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use vault::{
    export::ExportGroup,
    filters::SavedFilter,
    templates::{NoteTemplate, Templates},
    Listing, Vault,
};
use zeroize::Zeroizing;

type Result<T> = std::result::Result<T, &'static str>;
#[derive(Default)]
struct Session(Mutex<Option<Vault>>);
impl Session {
    fn with<T>(&self, job: impl FnOnce(&mut Vault) -> Result<T>) -> Result<T> {
        let mut guard = self.0.lock().map_err(|_| "账号库不可用")?;
        job(guard.as_mut().ok_or("账号库已锁定")?)
    }
}

#[tauri::command]
fn default_file(app: AppHandle) -> Result<(PathBuf, bool)> {
    let dir = app.path().app_data_dir().map_err(|_| "无法获取默认目录")?;
    fs::create_dir_all(&dir).map_err(|_| "无法创建默认目录")?;
    let path = dir.join("Keyfolio.sqlite3");
    let exists = path.try_exists().map_err(|_| "无法访问默认目录")?;
    Ok((path, exists))
}

#[tauri::command]
async fn pick_file(app: AppHandle, create: bool) -> Result<Option<PathBuf>> {
    let dialog = app
        .dialog()
        .file()
        .add_filter("SQLite", &["sqlite3", "sqlite", "db"]);
    let path = if create {
        dialog
            .set_file_name("Keyfolio.sqlite3")
            .blocking_save_file()
    } else {
        dialog.blocking_pick_file()
    };
    let path = path
        .map(|file| file.into_path().map_err(|_| "请选择本地文件"))
        .transpose()?;
    if create && path.as_ref().is_some_and(|p| p.exists()) {
        return Err("文件已存在，请使用新的文件名");
    }
    Ok(path)
}

#[tauri::command]
async fn enter(
    state: State<'_, Session>,
    path: PathBuf,
    password: String,
    create: bool,
) -> Result<Listing> {
    let password = Zeroizing::new(password);
    let mut guard = state.0.lock().map_err(|_| "账号库不可用")?;
    if guard.is_some() {
        return Err("请先锁定当前账号库");
    }
    let mut vault = if create {
        Vault::create(&path, &password)?
    } else {
        Vault::unlock(&path, &password)?
    };
    let list = vault.list()?;
    *guard = Some(vault);
    Ok(list)
}

#[tauri::command]
fn lock(state: State<Session>) -> Result<()> {
    *state.0.lock().map_err(|_| "锁定失败，请退出应用")? = None;
    Ok(())
}

#[tauri::command]
async fn note_templates(state: State<'_, Session>) -> Result<Templates> {
    state.with(|vault| vault.note_templates())
}

#[tauri::command]
async fn save_note_template(
    state: State<'_, Session>,
    template: NoteTemplate,
) -> Result<NoteTemplate> {
    state.with(|vault| vault.save_note_template(template))
}

#[tauri::command]
async fn delete_note_template(state: State<'_, Session>, id: String, revision: u64) -> Result<()> {
    state.with(|vault| vault.delete_note_template(&id, revision))
}

#[tauri::command]
async fn export_kdbx(
    app: AppHandle,
    state: State<'_, Session>,
    groups: Vec<ExportGroup>,
    note_template: String,
    password: String,
) -> Result<bool> {
    let password = Zeroizing::new(password);
    let Some(file) = app
        .dialog()
        .file()
        .add_filter("KeePass", &["kdbx"])
        .set_file_name("Keyfolio.kdbx")
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let mut path = file.into_path().map_err(|_| "请选择本地文件")?;
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("kdbx"))
    {
        path.as_mut_os_string().push(".kdbx");
    }
    state.with(|vault| vault.export_kdbx(&path, &groups, &password, &note_template))?;
    Ok(true)
}

#[tauri::command]
async fn save_as(state: State<'_, Session>, path: PathBuf) -> Result<()> {
    state.with(|v| v.save_as(&path))
}

#[tauri::command]
async fn recover_as(state: State<'_, Session>, path: PathBuf) -> Result<Listing> {
    state.with(|v| v.recover_as(&path))
}

#[tauri::command]
async fn list(state: State<'_, Session>) -> Result<Listing> {
    state.with(|v| v.list())
}

#[tauri::command]
async fn save_filter(state: State<'_, Session>, filter: SavedFilter) -> Result<SavedFilter> {
    state.with(|v| v.save_filter(filter))
}

#[tauri::command]
async fn delete_filter(state: State<'_, Session>, id: String, revision: u64) -> Result<()> {
    state.with(|v| v.delete_filter(&id, revision))
}

#[tauri::command]
async fn detail(state: State<'_, Session>, id: String) -> Result<Detail> {
    state.with(|v| Ok(v.get(&id)?.detail()))
}

#[tauri::command]
async fn read_field(
    state: State<'_, Session>,
    id: String,
    revision: u64,
    field: PrivateField,
) -> Result<String> {
    state.with(|v| Ok(v.current(&id, revision)?.field(field)?.to_owned()))
}

#[tauri::command]
fn copy_field(state: State<Session>, id: String, revision: u64, field: PrivateField) -> Result<()> {
    state.with(|v| {
        let account = v.current(&id, revision)?;
        write_clipboard(account.field(field)?)
    })
}

#[tauri::command]
async fn save(state: State<'_, Session>, account: Edit) -> Result<String> {
    state.with(|v| v.save_edit(account))
}

#[tauri::command]
async fn remove(state: State<'_, Session>, id: String, revision: u64, linked: usize) -> Result<()> {
    state.with(|v| v.delete(&id, revision, linked))
}

#[tauri::command]
async fn otp(state: State<'_, Session>, id: String) -> Result<(String, u64, u64)> {
    state.with(|v| {
        let a = v.get(&id)?;
        let otp = account::parse_totp(&a.totp)?;
        let now = chrono::Utc::now().timestamp() as u64;
        Ok((otp.generate(now), now - now % otp.step + otp.step, otp.step))
    })
}

#[tauri::command]
fn copy_text(text: String) -> Result<()> {
    write_clipboard(&text)
}

fn write_clipboard(text: &str) -> Result<()> {
    arboard::Clipboard::new()
        .and_then(|mut c| c.set_text(text))
        .map_err(|_| "无法写入剪贴板")
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Session::default())
        .invoke_handler(tauri::generate_handler![
            default_file,
            pick_file,
            enter,
            lock,
            note_templates,
            save_note_template,
            delete_note_template,
            export_kdbx,
            save_as,
            recover_as,
            list,
            save_filter,
            delete_filter,
            detail,
            read_field,
            copy_field,
            save,
            remove,
            otp,
            copy_text
        ])
        .run(tauri::generate_context!())
        .expect("无法启动钥簿");
}
