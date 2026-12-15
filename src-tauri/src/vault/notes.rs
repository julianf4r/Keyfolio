use super::{scan, Account, Connection, Key, Result};
use crate::account::Status;
use chrono::{DateTime, Local};
use std::collections::HashMap;
use totp_rs::TOTP;

const INVALID: &str = "备注模板中有无法识别的占位符";

pub(super) struct Template<'a> {
    prefix: &'a str,
    parts: Vec<(&'a str, &'a str)>,
    emails: HashMap<String, String>,
    platforms: HashMap<String, Vec<String>>,
}

fn date(s: &str) -> String {
    DateTime::parse_from_rfc3339(s)
        .map(|dt| {
            dt.with_timezone(&Local)
                .format("%Y-%m-%d %H:%M")
                .to_string()
        })
        .unwrap_or_else(|_| s.to_owned())
}

fn status_lines(statuses: &[Status], field: fn(&Status) -> &str) -> String {
    statuses
        .iter()
        .filter(|s| !field(s).is_empty())
        .map(|s| format!("{}：{}", s.name, field(s)))
        .collect::<Vec<_>>()
        .join("\n")
}

impl<'a> Template<'a> {
    pub(super) fn prepare(text: &'a str, db: &Connection, key: &Key) -> Result<Self> {
        let mut pieces = text.split("{{");
        let prefix = pieces.next().unwrap_or_default();
        if prefix.contains("}}") {
            return Err(INVALID);
        }
        let mut parts = Vec::new();
        for piece in pieces {
            let (field, suffix) = piece.split_once("}}").ok_or(INVALID)?;
            if suffix.contains("}}") {
                return Err(INVALID);
            }
            parts.push((field.trim(), suffix));
        }
        let mut emails = HashMap::new();
        let mut platforms = HashMap::<String, Vec<String>>::new();
        let need_email = parts.iter().any(|(f, _)| *f == "关联邮箱");
        let need_platform = parts.iter().any(|(f, _)| *f == "关联平台");
        if need_email || need_platform {
            scan(db, key, |a| {
                if need_email && a.kind == "email" {
                    emails.insert(a.id.clone(), a.login.clone());
                }
                if need_platform && a.kind == "platform" && !a.parent.is_empty() {
                    platforms
                        .entry(a.parent.clone())
                        .or_default()
                        .push(a.name.clone());
                }
                Ok(())
            })?;
            for names in platforms.values_mut() {
                names.sort();
            }
        }
        Ok(Self {
            prefix,
            parts,
            emails,
            platforms,
        })
    }

    pub(super) fn render(&self, a: &Account, group: &str, otp: Option<&TOTP>) -> Result<String> {
        let mut result = self.prefix.to_owned();
        let login = a.login_status.as_ref();
        let distribution = a.distribution_status.as_ref();
        // Append values directly. Text in an account field is never itself a template.
        for &(field, suffix) in &self.parts {
            let value = match field {
                "名称" => a.name.as_str(),
                "账号名" => &a.login,
                "服务类型" => {
                    a.service
                        .as_deref()
                        .unwrap_or(if group == "未设置" { "" } else { group })
                }
                "账号类别" => {
                    if a.kind == "email" {
                        "邮箱账号"
                    } else {
                        "平台账号"
                    }
                }
                "图标" => {
                    if a.icon.starts_with("data:") {
                        "自定义图片"
                    } else {
                        &a.icon
                    }
                }
                "备注" => &a.notes,
                "添加日期" => &date(&a.created),
                "更新日期" => &date(&a.updated),
                "密码" => &a.password,
                "TOTP密钥" => &otp.map(TOTP::get_secret_base32).unwrap_or_default(),
                "备用码" => &a.codes,
                "辅助电话" => &a.phone,
                "辅助邮箱" => &a.recovery,
                "关联邮箱" => self.emails.get(&a.parent).map_or("", String::as_str),
                "关联平台" => &self
                    .platforms
                    .get(&a.id)
                    .map(|names| names.join("、"))
                    .unwrap_or_default(),
                "登录状态" => login.map_or("", |s| s.name.as_str()),
                "登录状态备注" => login.map_or("", |s| s.note.as_str()),
                "登录更改日期" => login.map_or("", |s| s.changed.as_str()),
                "分发状态" => distribution.map_or("", |s| s.name.as_str()),
                "分发状态备注" => distribution.map_or("", |s| s.note.as_str()),
                "分发更改日期" => distribution.map_or("", |s| s.changed.as_str()),
                "分发到期日期" => distribution.map_or("", |s| s.expires.as_str()),
                "自定义状态" => &a
                    .statuses
                    .iter()
                    .map(|s| s.name.as_str())
                    .collect::<Vec<_>>()
                    .join("、"),
                "自定义状态备注" => &status_lines(&a.statuses, |s| &s.note),
                "自定义更改日期" => &status_lines(&a.statuses, |s| &s.changed),
                "自定义到期日期" => &status_lines(&a.statuses, |s| &s.expires),
                _ => return Err(INVALID),
            };
            result.push_str(value);
            result.push_str(suffix);
        }
        Ok(result)
    }
}
