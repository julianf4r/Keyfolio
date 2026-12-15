use super::{
    crypto, params, Connection, Key, Result, TransactionBehavior, Uuid, Vault, Zeroizing, READ,
    WRITE,
};
use serde::{Deserialize, Serialize};

const CONFLICT: &str = "备注模板已更改，请重新打开导出窗口";
const CREATE: &str = "CREATE TABLE IF NOT EXISTS note_templates(id TEXT PRIMARY KEY NOT NULL, payload BLOB NOT NULL)";

#[derive(Serialize, Deserialize)]
pub struct NoteTemplate {
    pub id: String,
    pub revision: u64,
    pub name: String,
    pub text: String,
}

#[derive(Default, Serialize)]
pub struct Templates {
    pub items: Vec<NoteTemplate>,
    pub damaged: bool,
}

fn decode(key: &Key, row: &rusqlite::Row<'_>) -> Result<NoteTemplate> {
    let id: String = row.get(0).map_err(|_| READ)?;
    let bytes = crypto::open(
        key,
        &format!("note-template:{id}"),
        row.get(1).map_err(|_| READ)?,
    )?;
    let item: NoteTemplate = serde_json::from_slice(&bytes).map_err(|_| READ)?;
    if item.id != id || id.is_empty() || item.name.trim().is_empty() {
        return Err(READ);
    }
    Ok(item)
}

fn read(db: &Connection, key: &Key) -> Result<Templates> {
    let mut list = Templates::default();
    if !db.table_exists(None, "note_templates").map_err(|_| READ)? {
        return Ok(list);
    }
    let mut stmt = db
        .prepare("SELECT id,payload FROM note_templates ORDER BY rowid")
        .map_err(|_| READ)?;
    let mut rows = stmt.query([]).map_err(|_| READ)?;
    while let Some(row) = rows.next().map_err(|_| READ)? {
        match decode(key, row) {
            Ok(item) => list.items.push(item),
            Err(_) => list.damaged = true,
        }
    }
    Ok(list)
}

fn write(db: &Connection, key: &Key, item: &NoteTemplate) -> Result<()> {
    let bytes = Zeroizing::new(serde_json::to_vec(item).map_err(|_| WRITE)?);
    let payload = crypto::seal(key, &format!("note-template:{}", item.id), &bytes)?;
    db.execute(
        "INSERT INTO note_templates(id,payload) VALUES(?1,?2)
        ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
        params![item.id, payload],
    )
    .map_err(|_| WRITE)?;
    Ok(())
}

pub(super) fn recover(source: &Connection, target: &Connection, key: &Key) -> Result<()> {
    if let Ok(list) = read(source, key) {
        if !list.items.is_empty() {
            target.execute_batch(CREATE).map_err(|_| WRITE)?;
            for item in &list.items {
                write(target, key, item)?;
            }
        }
    }
    Ok(())
}

impl Vault {
    pub fn note_templates(&self) -> Result<Templates> {
        read(&self.db, &self.key).map_err(|_| "无法读取备注模板")
    }

    pub fn save_note_template(&mut self, mut item: NoteTemplate) -> Result<NoteTemplate> {
        self.ensure_writable()?;
        item.name = item.name.trim().to_owned();
        if item.name.is_empty() || item.name.chars().count() > 50 {
            return Err("模板名称应为 1 到 50 个字符");
        }
        if item.text.trim().is_empty() {
            return Err("请填写备注模板");
        }
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| WRITE)?;
        let templates = read(&tx, &self.key)?;
        let name = item.name.to_lowercase();
        if matches!(name.as_str(), "仅备用码" | "不写备注" | "本次自定义")
            || templates
                .items
                .iter()
                .any(|t| t.id != item.id && t.name.to_lowercase() == name)
        {
            return Err("已有同名备注模板");
        }
        if item.id.is_empty() {
            item.id = Uuid::new_v4().to_string();
            item.revision = 1;
            tx.execute_batch(CREATE).map_err(|_| WRITE)?;
        } else {
            templates.check(&item.id, item.revision)?;
            item.revision = item.revision.checked_add(1).ok_or(CONFLICT)?;
        }
        write(&tx, &self.key, &item)?;
        tx.commit().map_err(|_| WRITE)?;
        Ok(item)
    }

    pub fn delete_note_template(&mut self, id: &str, revision: u64) -> Result<()> {
        self.ensure_writable()?;
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| WRITE)?;
        read(&tx, &self.key)?.check(id, revision)?;
        tx.execute("DELETE FROM note_templates WHERE id=?1", [id])
            .map_err(|_| WRITE)?;
        tx.commit().map_err(|_| WRITE)
    }
}

impl Templates {
    fn check(&self, id: &str, revision: u64) -> Result<()> {
        if self
            .items
            .iter()
            .any(|t| t.id == id && t.revision == revision)
        {
            Ok(())
        } else {
            Err(CONFLICT)
        }
    }
}
