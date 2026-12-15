use super::{
    crypto, params, Connection, Key, Result, TransactionBehavior, Uuid, Vault, Zeroizing, READ,
    WRITE,
};
use serde::{Deserialize, Serialize};

const CONFLICT: &str = "筛选方案已更改，请重新打开账号库后再试";
const CREATE: &str =
    "CREATE TABLE IF NOT EXISTS saved_filters(id TEXT PRIMARY KEY NOT NULL, payload BLOB NOT NULL)";

#[derive(Serialize, Deserialize)]
pub struct SavedFilter {
    pub id: String,
    pub revision: u64,
    pub name: String,
    pub conditions: serde_json::Value,
}

#[derive(Default, Serialize)]
pub struct FilterList {
    pub items: Vec<SavedFilter>,
    pub damaged: bool,
}

fn decode(key: &Key, row: &rusqlite::Row<'_>) -> Result<SavedFilter> {
    let id: String = row.get(0).map_err(|_| READ)?;
    let bytes = crypto::open(key, &format!("filter:{id}"), row.get(1).map_err(|_| READ)?)?;
    let item: SavedFilter = serde_json::from_slice(&bytes).map_err(|_| READ)?;
    if item.id != id || item.id.is_empty() || item.name.trim().is_empty() {
        return Err(READ);
    }
    Ok(item)
}

fn read(db: &Connection, key: &Key) -> Result<FilterList> {
    let mut list = FilterList::default();
    // Opening a vault, including a legacy or read-only one, must never alter it.
    if !db.table_exists(None, "saved_filters").map_err(|_| READ)? {
        return Ok(list);
    }
    let mut stmt = db
        .prepare("SELECT id,payload FROM saved_filters ORDER BY rowid")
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

// A broken filter must not prevent access to accounts.
pub(super) fn list(db: &Connection, key: &Key) -> FilterList {
    read(db, key).unwrap_or_else(|_| FilterList {
        damaged: true,
        ..Default::default()
    })
}

fn write(db: &Connection, key: &Key, item: &SavedFilter) -> Result<()> {
    let plain = Zeroizing::new(serde_json::to_vec(item).map_err(|_| WRITE)?);
    let payload = crypto::seal(key, &format!("filter:{}", item.id), &plain)?;
    db.execute(
        "INSERT INTO saved_filters(id,payload) VALUES(?1,?2)
         ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
        params![item.id, payload],
    )
    .map_err(|_| WRITE)?;
    Ok(())
}

pub(super) fn recover(source: &Connection, target: &Connection, key: &Key) -> Result<()> {
    let filters = list(source, key);
    if !filters.items.is_empty() {
        target.execute_batch(CREATE).map_err(|_| WRITE)?;
        for item in filters.items {
            write(target, key, &item)?;
        }
    }
    Ok(())
}

impl Vault {
    pub fn save_filter(&mut self, mut filter: SavedFilter) -> Result<SavedFilter> {
        self.ensure_writable()?;
        filter.name = filter.name.trim().to_owned();
        if filter.name.is_empty() || filter.name.chars().count() > 50 {
            return Err("方案名称应为 1 到 50 个字符");
        }
        if !filter.conditions["groups"]
            .as_array()
            .is_some_and(|groups| !groups.is_empty())
        {
            return Err("请先设置筛选条件");
        }
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| WRITE)?;
        let existing = read(&tx, &self.key)?;
        let name = filter.name.to_lowercase();
        if existing
            .items
            .iter()
            .any(|f| f.id != filter.id && f.name.to_lowercase() == name)
        {
            return Err("已有同名筛选方案");
        }
        if filter.id.is_empty() {
            filter.id = Uuid::new_v4().to_string();
            filter.revision = 1;
            tx.execute_batch(CREATE).map_err(|_| WRITE)?;
        } else {
            if !existing
                .items
                .iter()
                .any(|f| f.id == filter.id && f.revision == filter.revision)
            {
                return Err(CONFLICT);
            }
            filter.revision = filter.revision.checked_add(1).ok_or(CONFLICT)?;
        }
        write(&tx, &self.key, &filter)?;
        tx.commit().map_err(|_| WRITE)?;
        Ok(filter)
    }

    pub fn delete_filter(&mut self, id: &str, revision: u64) -> Result<()> {
        self.ensure_writable()?;
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| WRITE)?;
        let current = read(&tx, &self.key)?;
        if !current
            .items
            .iter()
            .any(|f| f.id == id && f.revision == revision)
        {
            return Err(CONFLICT);
        }
        tx.execute("DELETE FROM saved_filters WHERE id=?1", [id])
            .map_err(|_| WRITE)?;
        tx.commit().map_err(|_| WRITE)
    }
}
