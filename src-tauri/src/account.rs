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
    // Absent on older records. An explicit empty string means deliberately unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub service: Option<String>,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub login_status: Option<Status>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub distribution_status: Option<Status>,
    pub created: String,
    pub updated: String,
    pub revision: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StatusSummary {
    name: String,
    changed: String,
    expires: String,
    has_note: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    id: String,
    kind: String,
    icon: String,
    service: Option<String>,
    name: String,
    login: String,
    parent: String,
    statuses: Vec<StatusSummary>,
    login_status: Option<StatusSummary>,
    distribution_status: Option<StatusSummary>,
    created: String,
    updated: String,
    has_totp: bool,
    has_codes: bool,
    has_phone: bool,
    has_recovery: bool,
}

impl Status {
    fn summary(&self) -> StatusSummary {
        StatusSummary {
            name: self.name.clone(),
            changed: self.changed.clone(),
            expires: self.expires.clone(),
            has_note: !self.note.trim().is_empty(),
        }
    }

    fn validate_dates(&self, allow_expiry: bool) -> Result<()> {
        let changed = date(&self.changed)?;
        if changed > Local::now().date_naive() {
            return Err("更改日期不能晚于今天");
        }
        if !self.expires.is_empty() {
            if !allow_expiry {
                return Err("该状态不能设置到期日期");
            }
            if date(&self.expires)? < changed {
                return Err("到期日期不能早于更改日期");
            }
        }
        Ok(())
    }
}

impl Account {
    pub fn summary(&self) -> Summary {
        Summary {
            id: self.id.clone(),
            kind: self.kind.clone(),
            icon: self.icon.clone(),
            service: self.service.clone(),
            name: self.name.clone(),
            login: self.login.clone(),
            parent: self.parent.clone(),
            statuses: self.statuses.iter().map(Status::summary).collect(),
            login_status: self.login_status.as_ref().map(Status::summary),
            distribution_status: self.distribution_status.as_ref().map(Status::summary),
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
        if let Some(service) = &mut self.service {
            *service = service.trim().to_owned();
            if service.chars().count() > 50 || service.chars().any(char::is_control) {
                return Err("服务类型最多 50 个字符，不能包含控制字符");
            }
        }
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
            s.validate_dates(true)?;
        }
        if let Some(s) = &self.login_status {
            if !matches!(s.name.as_str(), "正常登录" | "无法登录" | "已注销") {
                return Err("登录状态无效");
            }
            s.validate_dates(false)?;
        }
        if let Some(s) = &self.distribution_status {
            if !matches!(
                s.name.as_str(),
                "可分发" | "自用" | "不可用" | "等待处理" | "放弃" | "已转交"
            ) {
                return Err("分发状态无效");
            }
            s.validate_dates(s.name == "等待处理")?;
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

// The database record never doubles as an IPC response or an edit request.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Detail {
    #[serde(flatten)]
    summary: Summary,
    revision: u64,
    has_password: bool,
    has_notes: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PrivateField {
    Password,
    Totp,
    Codes,
    Code(usize),
    Phone,
    Recovery,
    Notes,
    StatusNote(usize),
    LoginStatusNote,
    DistributionStatusNote,
}

impl Account {
    pub fn detail(&self) -> Detail {
        Detail {
            summary: self.summary(),
            revision: self.revision,
            has_password: !self.password.is_empty(),
            has_notes: !self.notes.trim().is_empty(),
        }
    }

    pub fn field(&self, field: PrivateField) -> Result<&str> {
        Ok(match field {
            PrivateField::Password => &self.password,
            PrivateField::Totp => &self.totp,
            PrivateField::Codes => &self.codes,
            PrivateField::Code(index) => self
                .codes
                .lines()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .nth(index)
                .ok_or("未找到备用码")?,
            PrivateField::Phone => &self.phone,
            PrivateField::Recovery => &self.recovery,
            PrivateField::Notes => &self.notes,
            PrivateField::LoginStatusNote => {
                &self.login_status.as_ref().ok_or("未设置登录状态")?.note
            }
            PrivateField::DistributionStatusNote => {
                &self
                    .distribution_status
                    .as_ref()
                    .ok_or("未设置分发状态")?
                    .note
            }
            PrivateField::StatusNote(index) => &self.statuses.get(index).ok_or("未找到状态")?.note,
        })
    }
}

#[derive(Deserialize, Zeroize, ZeroizeOnDrop)]
#[serde(rename_all = "camelCase")]
pub struct Edit {
    pub id: String,
    pub revision: u64,
    kind: String,
    service: Option<String>,
    icon: String,
    name: String,
    login: String,
    parent: String,
    // Omitted fields stay in Rust. An explicit empty string clears a field.
    password: Option<String>,
    totp: Option<String>,
    codes: Option<String>,
    phone: Option<String>,
    recovery: Option<String>,
    notes: Option<String>,
    status_change: Option<StatusChange>,
}

#[derive(Deserialize, Zeroize, ZeroizeOnDrop)]
#[serde(rename_all = "camelCase")]
enum FixedStatus {
    LoginStatus,
    DistributionStatus,
}

#[derive(Deserialize, Zeroize, ZeroizeOnDrop)]
struct StatusChange {
    target: Option<FixedStatus>,
    index: Option<usize>,
    value: Option<Status>,
}

impl Edit {
    pub fn apply(mut self, account: &mut Account) -> Result<()> {
        if let Some(mut change) = self.status_change.take() {
            match (&change.target, change.index, change.value.take()) {
                (Some(FixedStatus::LoginStatus), None, value) => account.login_status = value,
                (Some(FixedStatus::DistributionStatus), None, value) => {
                    account.distribution_status = value
                }
                (None, None, Some(status)) => account.statuses.push(status),
                (None, Some(i), Some(status)) if i < account.statuses.len() => {
                    account.statuses[i] = status
                }
                (None, Some(i), None) if i < account.statuses.len() => {
                    account.statuses.remove(i);
                }
                _ => return Err("未找到状态"),
            }
            return Ok(());
        }
        if self.service.is_some() {
            account.service = self.service.take();
        }
        account.kind = std::mem::take(&mut self.kind);
        account.name = std::mem::take(&mut self.name);
        account.login = std::mem::take(&mut self.login);
        account.icon = std::mem::take(&mut self.icon);
        account.parent = std::mem::take(&mut self.parent);
        for (target, replacement) in [
            (&mut account.password, self.password.take()),
            (&mut account.totp, self.totp.take()),
            (&mut account.codes, self.codes.take()),
            (&mut account.phone, self.phone.take()),
            (&mut account.recovery, self.recovery.take()),
            (&mut account.notes, self.notes.take()),
        ] {
            if let Some(value) = replacement {
                target.zeroize();
                *target = value;
            }
        }
        Ok(())
    }
}
