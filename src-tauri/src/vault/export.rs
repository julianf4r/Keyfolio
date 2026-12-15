use super::{get, initialize, publish_file, Vault, CONFLICT, READ, WRITE};
use crate::{account::parse_totp, Result};
use keepass::{config::KdfConfig, db::fields, Database, DatabaseKey};
use serde::Deserialize;
use std::{collections::HashSet, path::Path};

#[derive(Deserialize)]
pub struct ExportGroup {
    pub name: String,
    pub accounts: Vec<ExportAccount>,
}

#[derive(Deserialize)]
pub struct ExportAccount {
    pub id: String,
    pub revision: u64,
}

fn check_xml(value: &str) -> Result<()> {
    if value.chars().any(|c| !matches!(c, '\t' | '\n' | '\r' | ' '..='\u{d7ff}' | '\u{e000}'..='\u{fffd}' | '\u{10000}'..)) {
        return Err("名称或账号名包含 KDBX 不支持的字符");
    }
    Ok(())
}

impl Vault {
    // The UI supplies group and entry order using the same collation as the list.
    // Read all secrets from one snapshot and reject stale or duplicate selections.
    fn export_database(&mut self, groups: &[ExportGroup]) -> Result<Database> {
        if groups.is_empty()
            || groups
                .iter()
                .any(|g| g.name.trim().is_empty() || g.accounts.is_empty())
        {
            return Err("没有可导出的账号");
        }
        let mut db = Database::new();
        db.config.kdf_config = KdfConfig::Argon2id {
            iterations: 3,
            memory: 64 * 1024 * 1024,
            parallelism: 1,
            version: Default::default(),
        };
        db.meta.database_name = Some("Keyfolio".into());
        db.meta
            .memory_protection
            .get_or_insert_default()
            .protect_notes = true;
        let mut root = db.root_mut();
        root.name = "Keyfolio".into();
        let mut seen = HashSet::new();
        let tx = self.db.transaction().map_err(|_| READ)?;
        for selection in groups {
            check_xml(&selection.name)?;
            let mut group = root.add_group();
            group.name.clone_from(&selection.name);
            for row in &selection.accounts {
                let account = get(&tx, &self.key, &row.id)?;
                if account.revision != row.revision || !seen.insert(&row.id) {
                    return Err(CONFLICT);
                }
                check_xml(&account.name)?;
                check_xml(&account.login)?;
                let mut entry = group.add_entry();
                entry.set_unprotected(fields::TITLE, &account.name);
                entry.set_unprotected(fields::USERNAME, &account.login);
                entry.set_protected(fields::PASSWORD, &account.password);
                if !account.codes.is_empty() {
                    entry.set_protected(fields::NOTES, &account.codes);
                }
                if !account.totp.is_empty() {
                    let otp =
                        parse_totp(&account.totp).map_err(|_| "账号的 TOTP 配置无效，无法导出")?;
                    let algorithm = match otp.algorithm {
                        totp_rs::Algorithm::SHA1 => "HMAC-SHA-1",
                        totp_rs::Algorithm::SHA256 => "HMAC-SHA-256",
                        totp_rs::Algorithm::SHA512 => "HMAC-SHA-512",
                    };
                    entry.set_protected("TimeOtp-Secret-Base32", otp.get_secret_base32());
                    entry.set_unprotected("TimeOtp-Length", otp.digits.to_string());
                    entry.set_unprotected("TimeOtp-Period", otp.step.to_string());
                    entry.set_unprotected("TimeOtp-Algorithm", algorithm);
                }
            }
        }
        tx.commit().map_err(|_| READ)?;
        Ok(db)
    }

    pub fn export_kdbx(
        &mut self,
        path: &Path,
        groups: &[ExportGroup],
        password: &str,
    ) -> Result<()> {
        let mut file = initialize(path)?;
        let db = self.export_database(groups)?;
        // Even an empty password must be present as a KeePass password key.
        db.save(
            file.as_file_mut(),
            DatabaseKey::new().with_password(password),
        )
        .map_err(|_| "无法写入 KDBX 文件，请检查目录权限和磁盘空间")?;
        file.as_file().sync_all().map_err(|_| WRITE)?;
        publish_file(file, path)
    }
}
