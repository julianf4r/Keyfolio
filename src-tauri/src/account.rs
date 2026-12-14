use crate::Result;
use chrono::{Local, NaiveDate};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use totp_rs::{Secret, TOTP};
use zeroize::{Zeroize, ZeroizeOnDrop};

#[derive(Serialize, Deserialize, Clone, Zeroize, ZeroizeOnDrop)]
pub struct Status {
    pub name: String,
    pub note: String,
    pub changed: String,
    pub expires: String,
}

#[derive(Serialize, Deserialize, Default, Zeroize, ZeroizeOnDrop)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub kind: String,
    pub icon: String,
    pub name: String,
    pub login: String,
    pub password: String,
    pub totp: String,
    pub codes: String,
    pub phone: String,
    pub recovery: String,
    pub notes: String,
    pub parent: String,
    pub statuses: Vec<Status>,
    pub created: String,
    pub updated: String,
    pub revision: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    id: String,
    kind: String,
    icon: String,
    name: String,
    login: String,
    parent: String,
    statuses: Vec<Status>,
    created: String,
    updated: String,
    has_totp: bool,
    has_codes: bool,
    has_phone: bool,
    has_recovery: bool,
}

impl Account {
    pub fn summary(&self) -> Summary {
        let mut statuses = self.statuses.clone();
        for s in &mut statuses {
            s.note.zeroize();
        }
        Summary {
            id: self.id.clone(),
            kind: self.kind.clone(),
            icon: self.icon.clone(),
            name: self.name.clone(),
            login: self.login.clone(),
            parent: self.parent.clone(),
            statuses,
            created: self.created.clone(),
            updated: self.updated.clone(),
            has_totp: !self.totp.is_empty(),
            has_codes: !self.codes.is_empty(),
            has_phone: !self.phone.is_empty(),
            has_recovery: !self.recovery.is_empty(),
        }
    }

    pub fn validate(&mut self) -> Result<()> {
        self.name = self.name.trim().to_owned();
        self.login = self.login.trim().to_owned();
        self.totp = self.totp.trim().to_owned();
        if self.name.is_empty() || self.login.is_empty() {
            return Err("请填写名称和账号名");
        }
        if !matches!(self.kind.as_str(), "email" | "platform") {
            return Err("账号类型无效");
        }
        if self.kind == "email" {
            if !self.parent.is_empty() {
                return Err("邮箱无法关联到其他邮箱");
            }
            if !self
                .login
                .split_once('@')
                .is_some_and(|(a, b)| !a.is_empty() && !b.is_empty() && !b.contains('@'))
                || self.login.contains(char::is_whitespace)
            {
                return Err("请输入有效的邮箱地址");
            }
        }
        if self.icon.len() > 150_000 {
            return Err("图标过大");
        }
        if !self.totp.is_empty() {
            parse_totp(&self.totp)?;
        }
        let mut names = HashSet::new();
        for s in &mut self.statuses {
            s.name = s.name.trim().to_owned();
            if s.name.is_empty() || !names.insert(s.name.to_lowercase()) {
                return Err("状态名称不能为空或重复");
            }
            let changed = date(&s.changed)?;
            if changed > Local::now().date_naive() {
                return Err("更改日期不能晚于今天");
            }
            if !s.expires.is_empty() && date(&s.expires)? < changed {
                return Err("到期日期不能早于更改日期");
            }
        }
        Ok(())
    }
}

fn date(value: &str) -> Result<NaiveDate> {
    let d = NaiveDate::parse_from_str(value, "%Y-%m-%d").map_err(|_| "日期格式无效")?;
    if d.to_string() != value {
        return Err("日期格式无效");
    }
    Ok(d)
}

pub fn parse_totp(raw: &str) -> Result<TOTP> {
    const INVALID: &str = "请输入有效的 Base32 密钥或 otpauth://totp/ 链接";
    let otp = if raw.starts_with("otpauth://totp/") {
        TOTP::from_url_unchecked(raw).map_err(|_| INVALID)?
    } else {
        let cleaned = raw
            .trim_end_matches('=')
            .chars()
            .filter(|c| !c.is_whitespace() && *c != '-')
            .collect::<String>()
            .to_ascii_uppercase();
        if !matches!(cleaned.len() % 8, 0 | 2 | 4 | 5 | 7) {
            return Err(INVALID);
        }
        let secret = Secret::Encoded(cleaned).to_bytes().map_err(|_| INVALID)?;
        TOTP::new_unchecked(
            totp_rs::Algorithm::SHA1,
            6,
            1,
            30,
            secret,
            None,
            String::new(),
        )
    };
    if otp.secret.len() < 10 || !(6..=8).contains(&otp.digits) || !(1..=3600).contains(&otp.step) {
        return Err(INVALID);
    }
    Ok(otp)
}
