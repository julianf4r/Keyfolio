pub mod export;
pub mod filters;
mod notes;
pub mod templates;

use crate::{
    account::{Account, Edit, Summary},
    crypto::{self, Key},
    Result,
};
use chrono::Utc;
use rusqlite::{params, Connection, OpenFlags, TransactionBehavior};
use serde::Serialize;
use std::{
    collections::HashSet,
    fs::OpenOptions,
    io::{self, Seek},
    path::Path,
};
use tempfile::NamedTempFile;
use uuid::Uuid;
use zeroize::Zeroizing;

const HEADER: &str = "keyfolio-v1";
const READ: &str = "无法读取账号库，文件可能已损坏";
const WRITE: &str = "写入失败，请检查文件权限、可用空间或其他正在使用账号库的程序";
const CONFLICT: &str = "账号已被更改，请重新打开账号库后再试";

const READ_ONLY: &str = "账号库处于只读模式，请先将可读账号恢复到新库";

#[derive(Serialize)]
pub struct Listing {
    pub items: Vec<Summary>,
    pub damaged: usize,
    pub filters: filters::FilterList,
}

pub struct Vault {
    salt: [u8; 16],
    damaged: usize,
    db: Connection,
    key: Key,
}

fn connect(path: &Path) -> Result<Connection> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)
        .map_err(|_| "打不开账号库，请检查路径和读写权限")?;
    db.execute_batch("PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON;")
        .map_err(|_| READ)?;
    Ok(db)
}

fn initialize(path: &Path) -> Result<NamedTempFile> {
    if path.exists() {
        return Err("该文件已存在，请选择其他文件名");
    }
    NamedTempFile::new_in(path.parent().ok_or(WRITE)?).map_err(|_| WRITE)
}

fn publish(file: NamedTempFile, path: &Path) -> Result<Connection> {
    publish_file(file, path)?;
    connect(path)
}

fn publish_file(file: NamedTempFile, path: &Path) -> Result<()> {
    // Some removable volumes support neither exclusive rename nor hard links.
    // Retain atomic publication where available, otherwise reserve a new file first.
    if let Err(err) = file.persist_noclobber(path) {
        let mut source = err.file;
        source.rewind().map_err(|_| READ)?;
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut target = options
            .open(path)
            .map_err(|_| "无法创建文件，请确认路径可用且文件名没有重复")?;
        let pending = tempfile::TempPath::try_from_path(path).map_err(|_| WRITE)?;
        io::copy(&mut source, &mut target).map_err(|_| WRITE)?;
        target.sync_all().map_err(|_| WRITE)?;
        pending.keep().map_err(|_| WRITE)?;
    }
    Ok(())
}

fn new_database(path: &Path, key: &Key, salt: [u8; 16]) -> Result<NamedTempFile> {
    let check = crypto::seal(key, HEADER, HEADER.as_bytes())?;
    let file = initialize(path)?;
    {
        let db = connect(file.path())?;
        db.execute_batch(
            "CREATE TABLE vault(salt BLOB NOT NULL, verifier BLOB NOT NULL);
                CREATE TABLE accounts(id TEXT PRIMARY KEY NOT NULL, payload BLOB NOT NULL);",
        )
        .map_err(|_| WRITE)?;
        db.execute("INSERT INTO vault VALUES(?1,?2)", params![salt, check])
            .map_err(|_| WRITE)?;
    }
    Ok(file)
}

impl Vault {
    pub fn create(path: &Path, password: &str) -> Result<Self> {
        if password.trim().chars().count() < 8 {
            return Err("主密码至少需要 8 个字符");
        }
        let salt = crypto::random::<16>()?;
        let key = crypto::derive(password, &salt)?;
        let file = new_database(path, &key, salt)?;
        Ok(Self {
            db: publish(file, path)?,
            salt,
            damaged: 0,
            key,
        })
    }

    pub fn unlock(path: &Path, password: &str) -> Result<Self> {
        let db = connect(path)?;
        let (salt, check): (Vec<u8>, Vec<u8>) = db
            .query_row("SELECT salt, verifier FROM vault", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .map_err(|_| "这不是有效的钥簿账号库")?;
        let salt: [u8; 16] = salt.try_into().map_err(|_| READ)?;
        let key = crypto::derive(password, &salt)?;
        let value = crypto::open(&key, HEADER, check).map_err(|_| "主密码不正确或账号库已损坏")?;
        if value.as_slice() != HEADER.as_bytes() {
            return Err(READ);
        }
        Ok(Self {
            db,
            key,
            salt,
            damaged: 0,
        })
    }

    fn ensure_writable(&self) -> Result<()> {
        if self.damaged > 0 {
            return Err(READ_ONLY);
        }
        Ok(())
    }

    pub fn save_as(&mut self, path: &Path) -> Result<()> {
        self.ensure_writable()?;
        let file = initialize(path)?;
        self.db
            .backup(rusqlite::MAIN_DB, file.path(), None)
            .map_err(|_| WRITE)?;
        self.db = publish(file, path)?;
        Ok(())
    }

    pub fn list(&mut self) -> Result<Listing> {
        let listing = read_listing(&self.db, &self.key)?;
        if listing.damaged != self.damaged {
            self.db
                .pragma_update(None, "query_only", listing.damaged > 0)
                .map_err(|_| READ)?;
            self.damaged = listing.damaged;
        }
        Ok(listing)
    }

    pub fn recover_as(&mut self, path: &Path) -> Result<Listing> {
        if self.damaged == 0 {
            return Err("当前账号库无需恢复");
        }
        // Read both passes from one snapshot. Only keep IDs in memory between passes.
        let source = self.db.transaction().map_err(|_| READ)?;
        let mut emails = HashSet::new();
        let mut count = 0;
        let damaged = scan(&source, &self.key, |a| {
            if a.kind == "email" {
                emails.insert(a.id.clone());
            }
            count += 1;
            Ok(())
        })?;
        if damaged != self.damaged {
            return Err(CONFLICT);
        }
        if count == 0 {
            return Err("没有可恢复的账号");
        }
        let file = new_database(path, &self.key, self.salt)?;
        {
            let mut target = connect(file.path())?;
            let tx = target.transaction().map_err(|_| WRITE)?;
            let skipped = scan(&source, &self.key, |mut a| {
                if !a.parent.is_empty() && !emails.contains(&a.parent) {
                    a.parent.clear();
                }
                write_record(&tx, &self.key, &a)
            })?;
            if skipped != damaged {
                return Err(READ);
            }
            filters::recover(&source, &tx, &self.key)?;
            templates::recover(&source, &tx, &self.key)?;
            tx.commit().map_err(|_| WRITE)?;
        }
        source.commit().map_err(|_| READ)?;
        let listing = read_listing(&connect(file.path())?, &self.key)?;
        if listing.damaged != 0 || listing.items.len() != count {
            return Err("新账号库校验失败，原库已保留");
        }
        self.db = publish(file, path)?;
        self.damaged = 0;
        Ok(listing)
    }

    pub fn get(&self, id: &str) -> Result<Account> {
        get(&self.db, &self.key, id)
    }

    pub fn current(&self, id: &str, revision: u64) -> Result<Account> {
        let account = self.get(id)?;
        if account.revision != revision {
            return Err(CONFLICT);
        }
        Ok(account)
    }

    pub fn save_edit(&mut self, edit: Edit) -> Result<String> {
        self.ensure_writable()?;
        let mut account = if edit.id.is_empty() {
            Account::default()
        } else {
            self.current(&edit.id, edit.revision)?
        };
        edit.apply(&mut account)?;
        // save rechecks the revision inside the write transaction.
        self.save(account)
    }

    pub fn save(&mut self, mut account: Account) -> Result<String> {
        self.ensure_writable()?;
        account.validate()?;
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| WRITE)?;
        if !account.parent.is_empty() && get(&tx, &self.key, &account.parent)?.kind != "email" {
            return Err("只能关联邮箱账号");
        }
        if account.id.is_empty() {
            account.id = Uuid::new_v4().to_string();
            account.revision = 0;
            account.created = Utc::now().to_rfc3339();
        } else {
            let old = get(&tx, &self.key, &account.id)?;
            if old.revision != account.revision || old.kind != account.kind {
                return Err(CONFLICT);
            }
            account.created = old.created.clone();
        }
        put(&tx, &self.key, &mut account)?;
        tx.commit().map_err(|_| WRITE)?;
        Ok(account.id.clone())
    }

    pub fn delete(&mut self, id: &str, revision: u64, linked: usize) -> Result<()> {
        self.ensure_writable()?;
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| WRITE)?;
        let target = get(&tx, &self.key, id)?;
        if target.revision != revision {
            return Err(CONFLICT);
        }
        let mut children = vec![];
        if target.kind == "email" {
            let damaged = scan(&tx, &self.key, |a| {
                if a.parent == id {
                    children.push(a.id.clone());
                }
                Ok(())
            })?;
            if damaged > 0 {
                return Err("部分账号无法读取，请重新打开账号库");
            }
        }
        if children.len() != linked {
            return Err(CONFLICT);
        }
        for child in children {
            let mut a = get(&tx, &self.key, &child)?;
            a.parent.clear();
            put(&tx, &self.key, &mut a)?;
        }
        tx.execute("DELETE FROM accounts WHERE id=?1", [id])
            .map_err(|_| WRITE)?;
        tx.commit().map_err(|_| WRITE)
    }
}

fn decode(key: &Key, id: &str, payload: Vec<u8>) -> Result<Account> {
    let plain = crypto::open(key, id, payload)?;
    let a: Account = serde_json::from_slice(&plain).map_err(|_| READ)?;
    if a.id != id {
        return Err(READ);
    }
    Ok(a)
}

fn read_listing(db: &Connection, key: &Key) -> Result<Listing> {
    let mut items = Vec::new();
    let damaged = scan(db, key, |a| {
        items.push(a.summary());
        Ok(())
    })?;
    Ok(Listing {
        items,
        damaged,
        filters: filters::list(db, key),
    })
}

// Only isolate invalid records. SQL, cursor and destination errors must abort the operation.
fn scan(db: &Connection, key: &Key, mut visit: impl FnMut(Account) -> Result<()>) -> Result<usize> {
    let mut damaged = 0;
    let mut stmt = db
        .prepare("SELECT id,payload FROM accounts")
        .map_err(|_| READ)?;
    let mut rows = stmt.query([]).map_err(|_| READ)?;
    while let Some(row) = rows.next().map_err(|_| READ)? {
        let record = match (row.get::<_, String>(0), row.get::<_, Vec<u8>>(1)) {
            (Ok(id), Ok(payload)) => decode(key, &id, payload),
            _ => Err(READ),
        };
        match record {
            Ok(account) => visit(account)?,
            Err(_) => damaged += 1,
        }
    }
    Ok(damaged)
}

fn get(db: &Connection, key: &Key, id: &str) -> Result<Account> {
    let payload = db
        .query_row("SELECT payload FROM accounts WHERE id=?1", [id], |r| {
            r.get(0)
        })
        .map_err(|_| "未找到账号，请刷新后重试")?;
    decode(key, id, payload)
}

fn put(db: &Connection, key: &Key, a: &mut Account) -> Result<()> {
    a.updated = Utc::now().to_rfc3339();
    a.revision += 1;
    write_record(db, key, a)
}

fn write_record(db: &Connection, key: &Key, a: &Account) -> Result<()> {
    let plain = Zeroizing::new(serde_json::to_vec(a).map_err(|_| WRITE)?);
    let payload = crypto::seal(key, &a.id, &plain)?;
    db.execute(
        "INSERT INTO accounts(id,payload) VALUES(?1,?2)
        ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
        params![a.id, payload],
    )
    .map_err(|_| WRITE)?;
    Ok(())
}
