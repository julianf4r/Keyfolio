use super::*;
use account::{parse_totp, Account, Status};
use tempfile::tempdir;
const PASSWORD: &str = "correct horse 123";

fn example(kind: &str) -> Account {
    let mut a = Account::default();
    a.kind = kind.into();
    a.name = "Example".into();
    a.login = "alice@example.com".into();
    a.password = "example-private-pass".into();
    a.totp = "JBSWY3DPEHPK3PXP".into();
    a.codes = "sample-backup-codes".into();
    a.notes = "private notes".into();
    a
}

#[test]
fn encrypted_round_trip_and_lock() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("test.sqlite3");
    assert!(Vault::create(&path, "short").is_err());
    let mut v = Vault::create(&path, PASSWORD).unwrap();
    let mut a = example("email");
    a.statuses.push(Status {
        name: "验证".into(),
        note: "private status".into(),
        changed: "2020-01-01".into(),
        expires: String::new(),
    });
    let id = v.save(a).unwrap();
    let summary = serde_json::to_string(&v.list().unwrap()).unwrap();
    let disk = fs::read(&path).unwrap();
    for secret in [
        "example-private-pass",
        "JBSWY3DPEHPK3PXP",
        "sample-backup-codes",
        "private notes",
        "private status",
    ] {
        assert!(!summary.contains(secret));
        assert!(!disk.windows(secret.len()).any(|b| b == secret.as_bytes()));
    }
    assert!(!String::from_utf8_lossy(&disk).contains("alice@example.com"));
    assert!(v.save_as(&path).is_err());
    let second = dir.path().join("second.db");
    v.save_as(&second).unwrap();
    v.delete(&id, 1, 0).unwrap();
    drop(v);
    assert!(Vault::unlock(&path, "incorrect").is_err());
    let reopened = Vault::unlock(&path, PASSWORD).unwrap();
    assert_eq!(reopened.get(&id).unwrap().password, "example-private-pass");
    assert!(Vault::unlock(&second, PASSWORD)
        .unwrap()
        .list()
        .unwrap()
        .items
        .is_empty());
    let session = Session(Mutex::new(Some(reopened)));
    session.0.lock().unwrap().take();
    assert!(session.with(|v| v.list()).is_err());
}

#[test]
fn relation_and_revision_checks() {
    let dir = tempdir().unwrap();
    let mut v = Vault::create(&dir.path().join("a"), PASSWORD).unwrap();
    let id = v.save(example("email")).unwrap();
    let mut a = example("platform");
    a.parent = id.clone();
    let child = v.save(a).unwrap();
    let mut bad = example("platform");
    bad.parent = child.clone();
    assert!(v.save(bad).is_err());
    let stale = v.get(&child).unwrap();
    assert!(v.delete(&id, 1, 0).is_err());
    assert_eq!(v.list().unwrap().items.len(), 2);
    v.delete(&id, 1, 1).unwrap();
    assert!(v.get(&child).unwrap().parent.is_empty());
    assert!(v.save(stale).is_err());
    assert!(v.delete(&child, 1, 0).is_err());
    assert_eq!(v.list().unwrap().items.len(), 1);
}

#[test]
fn status_validation() {
    let mut a = example("email");
    let s = Status {
        name: "待验证".into(),
        note: "".into(),
        changed: "2024-02-29".into(),
        expires: "2024-03-01".into(),
    };
    a.statuses = vec![s.clone(), s];
    assert!(a.validate().is_err());
    a.statuses[1].name = "已冻结".into();
    assert!(a.validate().is_ok());
    a.statuses[1].expires = "2024-02-28".into();
    assert!(a.validate().is_err());
    a.statuses[1].expires = "2024-02-30".into();
    assert!(a.validate().is_err());
}

#[test]
fn authenticated_encryption() {
    let key = crypto::Key::default();
    let mut data = crypto::seal(&key, "a", b"secret").unwrap();
    assert_ne!(data, crypto::seal(&key, "a", b"secret").unwrap());
    assert!(crypto::open(&key, "b", data.clone()).is_err());
    data[12] ^= 1;
    assert!(crypto::open(&key, "a", data).is_err());
}

#[test]
fn rfc_6238_vectors() {
    let secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    assert_eq!(parse_totp(secret).unwrap().generate(59), "287082");
    let uri = format!("otpauth://totp/Test?secret={secret}&digits=8");
    let totp = parse_totp(&uri).unwrap();
    assert_eq!(totp.generate(59), "94287082");
    assert_eq!(totp.generate(1111111109), "07081804");
    assert!(parse_totp(&format!("{uri}&period=0")).is_err());
    assert!(parse_totp("not a valid key!").is_err());
}

#[test]
fn isolated_damage_preserves_other_accounts() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("source.db");
    let mut v = Vault::create(&path, PASSWORD).unwrap();
    let first = v.save(example("email")).unwrap();
    let broken = v.save(example("email")).unwrap();
    let mut child = example("platform");
    child.parent = broken.clone();
    let last = v.save(child).unwrap();
    let mut linked = example("platform");
    linked.parent = first.clone();
    let linked = v.save(linked).unwrap();
    let before = v.get(&last).unwrap();
    let filter = v.save_filter(sample_filter("recover me")).unwrap();
    let template = v.save_note_template(note_template("recover me")).unwrap();
    drop(v);
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute(
        "UPDATE accounts SET payload=zeroblob(length(payload)) WHERE id=?1",
        [&broken],
    )
    .unwrap();
    drop(db);
    let mut v = Vault::unlock(&path, PASSWORD).unwrap();
    let original = fs::read(&path).unwrap();
    let list = v.list().unwrap();
    assert_eq!(list.damaged, 1);
    assert_eq!(list.items.len(), 3);
    assert!(v.get(&broken).is_err());
    assert!(v.get(&first).is_ok());
    assert_eq!(v.get(&last).unwrap().parent, broken);
    assert!(v.save(example("platform")).is_err());
    assert!(v.save_filter(sample_filter("blocked")).is_err());
    assert!(v.save_note_template(note_template("blocked")).is_err());
    assert!(v
        .delete_note_template(&template.id, template.revision)
        .is_err());
    assert!(v.delete_filter(&filter.id, filter.revision).is_err());
    assert!(v.save(v.get(&first).unwrap()).is_err());
    assert!(v.delete(&last, 1, 0).is_err());
    let target = dir.path().join("recovered.db");
    assert!(v.save_as(&target).is_err());
    assert!(v.recover_as(&path).is_err());
    assert!(!target.exists());
    assert!(v.delete(&last, 1, 0).is_err());
    let list = v.recover_as(&target).unwrap();
    assert_eq!(list.filters.items[0].conditions, filter.conditions);
    assert_eq!(v.note_templates().unwrap().items[0].text, template.text);
    assert_eq!(list.damaged, 0);
    assert_eq!(list.items.len(), 3);
    assert!(v.get(&broken).is_err());
    assert_eq!(v.get(&linked).unwrap().parent, first);
    let after = v.get(&last).unwrap();
    assert!(after.parent.is_empty());
    assert_eq!(after.created, before.created);
    assert_eq!(after.updated, before.updated);
    assert_eq!(after.revision, before.revision);
    assert_eq!(after.password, before.password);
    assert_eq!(after.totp, before.totp);
    assert!(!String::from_utf8_lossy(&fs::read(&target).unwrap()).contains(&before.password));
    assert!(v.recover_as(&dir.path().join("again.db")).is_err());
    v.save(example("email")).unwrap();
    drop(v);
    let mut recovered = Vault::unlock(&target, PASSWORD).unwrap();
    assert_eq!(recovered.list().unwrap().items.len(), 4);
    assert_eq!(recovered.get(&last).unwrap().codes, before.codes);
    assert_eq!(fs::read(&path).unwrap(), original);
}

#[test]
fn all_unreadable_is_not_an_empty_writable_vault() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("source.db");
    let mut v = Vault::create(&path, PASSWORD).unwrap();
    let first = v.save(example("email")).unwrap();
    v.save(example("platform")).unwrap();
    drop(v);
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute(
        "UPDATE accounts SET payload = CASE WHEN id=?1 THEN x'01' ELSE 'invalid' END",
        [&first],
    )
    .unwrap();
    drop(db);
    assert!(Vault::unlock(&path, "incorrect").is_err());
    let mut v = Vault::unlock(&path, PASSWORD).unwrap();
    let list = v.list().unwrap();
    assert_eq!(list.damaged, 2);
    assert!(list.items.is_empty());
    assert!(v.save(example("email")).is_err());
    let target = dir.path().join("empty.db");
    assert!(v.recover_as(&target).is_err());
    assert!(!target.exists());
}

#[test]
fn structural_errors_still_abort_loading() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("source.db");
    drop(Vault::create(&path, PASSWORD).unwrap());
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute_batch("DROP TABLE accounts").unwrap();
    assert!(Vault::unlock(&path, PASSWORD).unwrap().list().is_err());
    db.execute_batch("UPDATE vault SET verifier=zeroblob(64)")
        .unwrap();
    assert!(Vault::unlock(&path, PASSWORD).is_err());
}

#[test]
fn damage_after_open_blocks_partial_unlink_and_is_reported_on_reload() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("source.db");
    let mut v = Vault::create(&path, PASSWORD).unwrap();
    let email = v.save(example("email")).unwrap();
    let mut child = example("platform");
    child.parent = email.clone();
    let child = v.save(child).unwrap();
    let broken = v.save(example("platform")).unwrap();
    assert_eq!(v.list().unwrap().damaged, 0);
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute("UPDATE accounts SET payload=x'01' WHERE id=?1", [&broken])
        .unwrap();
    assert!(v.delete(&email, 1, 1).is_err());
    assert!(v.get(&email).is_ok());
    assert_eq!(v.get(&child).unwrap().parent, email);
    assert_eq!(v.list().unwrap().damaged, 1);
    assert!(v.delete(&child, 1, 0).is_err());
}

#[test]
fn account_note_indicator_ignores_whitespace_without_exposing_notes() {
    let mut account = example("email");
    for (note, expected) in [("", false), ("  \n\t", false), (" private note ", true)] {
        account.notes = note.into();
        let detail = serde_json::to_value(account.detail()).unwrap();
        assert_eq!(detail["hasNotes"], expected);
        assert!(detail.get("notes").is_none());
    }
}

#[test]
fn status_summaries_distinguish_blank_notes_without_including_text() {
    let mut account = example("email");
    for note in ["", "  \n\t", " private status "] {
        account.statuses.push(Status {
            name: format!("status {}", account.statuses.len()),
            note: note.into(),
            changed: "2024-01-01".into(),
            expires: String::new(),
        });
    }
    let summary = serde_json::to_value(account.summary()).unwrap();
    for (i, expected) in [false, false, true].into_iter().enumerate() {
        let status = &summary["statuses"][i];
        assert_eq!(status["hasNote"], expected);
        assert!(status.get("note").is_none());
    }
    account.statuses[2].note.clear();
    let detail = serde_json::to_value(account.detail()).unwrap();
    assert_eq!(detail["statuses"][2]["hasNote"], false);
}

#[test]
fn detail_only_exposes_presence_and_field_access_checks_revision() {
    let dir = tempdir().unwrap();
    let mut vault = Vault::create(&dir.path().join("fields.db"), PASSWORD).unwrap();
    let mut record = example("email");
    record.phone = "5551234".into();
    record.recovery = "backup@example.com".into();
    record.codes = " first-code \r\n\n second-code ".into();
    record.statuses.push(Status {
        name: "验证".into(),
        note: "private status".into(),
        changed: "2024-01-01".into(),
        expires: String::new(),
    });
    let id = vault.save(record).unwrap();
    let account = vault.current(&id, 1).unwrap();
    let detail = serde_json::to_value(account.detail()).unwrap();
    for field in ["password", "totp", "codes", "phone", "recovery", "notes"] {
        assert!(detail.get(field).is_none());
    }
    for flag in [
        "hasPassword",
        "hasTotp",
        "hasCodes",
        "hasPhone",
        "hasRecovery",
        "hasNotes",
    ] {
        assert_eq!(detail[flag], true);
    }
    assert_eq!(detail["statuses"][0]["hasNote"], true);
    assert!(detail["statuses"][0].get("note").is_none());
    assert_eq!(detail["revision"], 1);
    assert_eq!(
        account.field(PrivateField::Password).unwrap(),
        "example-private-pass"
    );
    assert_eq!(account.field(PrivateField::Code(1)).unwrap(), "second-code");
    assert!(account.field(PrivateField::Code(2)).is_err());
    assert_eq!(
        account.field(PrivateField::StatusNote(0)).unwrap(),
        "private status"
    );
    assert!(account.field(PrivateField::StatusNote(1)).is_err());
    assert!(vault.current(&id, 0).is_err());
    assert!(vault.current("unknown", 1).is_err());
    assert!(serde_json::from_str::<PrivateField>("\"unknown\"").is_err());
}

#[test]
fn partial_edits_preserve_hidden_fields_and_only_clear_explicit_values() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("edits.db");
    let mut vault = Vault::create(&path, PASSWORD).unwrap();
    let mut record = example("platform");
    record.phone = "5551234".into();
    record.recovery = "backup@example.com".into();
    for name in ["one", "two"] {
        record.statuses.push(Status {
            name: name.into(),
            note: format!("note {name}"),
            changed: "2024-01-01".into(),
            expires: String::new(),
        });
    }
    let id = vault.save(record).unwrap();
    let detail = |v: &Vault| serde_json::to_value(v.get(&id).unwrap().detail()).unwrap();
    let mut change = detail(&vault);
    change["name"] = "Updated".into();
    vault
        .save_edit(serde_json::from_value(change.clone()).unwrap())
        .unwrap();
    assert!(vault
        .save_edit(serde_json::from_value(change).unwrap())
        .is_err());
    let mut change = detail(&vault);
    change["statusChange"] = serde_json::json!({"index":0, "value": {
        "name":"one", "note":"updated note", "changed":"2024-01-02","expires":""
    }});
    vault
        .save_edit(serde_json::from_value(change).unwrap())
        .unwrap();
    let stored = vault.get(&id).unwrap();
    assert_eq!(stored.name, "Updated");
    assert_eq!(stored.statuses[0].note, "updated note");
    assert_eq!(stored.statuses[1].note, "note two");
    assert_eq!(stored.password, "example-private-pass");
    assert_eq!(stored.totp, "JBSWY3DPEHPK3PXP");
    assert_eq!(stored.codes, "sample-backup-codes");
    assert_eq!(stored.phone, "5551234");
    assert_eq!(stored.recovery, "backup@example.com");
    assert_eq!(stored.notes, "private notes");
    let mut change = detail(&vault);
    change["statusChange"] = serde_json::json!({"index":0,"value":null});
    vault
        .save_edit(serde_json::from_value(change).unwrap())
        .unwrap();
    let mut change = detail(&vault);
    change["password"] = "replacement".into();
    change["codes"] = "".into();
    change["totp"] = "".into();
    vault
        .save_edit(serde_json::from_value(change).unwrap())
        .unwrap();
    drop(vault);
    let stored = Vault::unlock(&path, PASSWORD).unwrap().get(&id).unwrap();
    assert_eq!(stored.password, "replacement");
    assert!(stored.codes.is_empty() && stored.totp.is_empty());
    assert_eq!(stored.statuses.len(), 1);
    assert_eq!(stored.statuses[0].note, "note two");
}

#[test]
fn old_records_and_independent_status_edits_round_trip() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("old.db");
    let mut vault = Vault::create(&path, PASSWORD).unwrap();
    let mut record = example("email");
    record.statuses.push(Status {
        name: "等待处理".into(),
        note: "custom note".into(),
        changed: "2024-01-01".into(),
        expires: "2024-01-12".into(),
    });
    // Unset fields are omitted, so this encrypted payload has the pre-upgrade shape.
    let legacy = serde_json::to_value(&record).unwrap();
    for key in ["loginStatus", "distributionStatus"] {
        assert!(legacy.get(key).is_none());
    }
    let id = vault.save(record).unwrap();
    drop(vault);
    let mut vault = Vault::unlock(&path, PASSWORD).unwrap();
    let listing = vault.list().unwrap();
    assert_eq!(listing.damaged, 0);
    let old = serde_json::to_value(&listing.items[0]).unwrap();
    assert!(old["loginStatus"].is_null() && old["distributionStatus"].is_null());
    let detail = |v: &Vault| serde_json::to_value(v.get(&id).unwrap().detail()).unwrap();
    let change = |v: &mut Vault, target: &str, value: serde_json::Value| {
        let mut edit = detail(v);
        edit["statusChange"] = serde_json::json!({"target":target,"index":null,"value":value});
        v.save_edit(serde_json::from_value(edit).unwrap()).unwrap();
    };
    change(
        &mut vault,
        "loginStatus",
        serde_json::json!({
            "name":"正常登录", "note":"secret login note", "changed":"2024-01-02", "expires":""
        }),
    );
    change(
        &mut vault,
        "distributionStatus",
        serde_json::json!({
            "name":"等待处理", "note":"secret distribution note", "changed":"2024-01-03","expires":"2024-01-05"
        }),
    );
    let mut edit = detail(&vault);
    assert_eq!(edit["loginStatus"]["hasNote"], true);
    assert_eq!(edit["distributionStatus"]["hasNote"], true);
    assert_eq!(edit["distributionStatus"]["expires"], "2024-01-05");
    assert_eq!(edit["statuses"], old["statuses"]);
    let summary = serde_json::to_string(&vault.list().unwrap()).unwrap();
    let disk = fs::read(&path).unwrap();
    for secret in ["secret login note", "secret distribution note"] {
        assert!(!summary.contains(secret));
        assert!(!edit.to_string().contains(secret));
        assert!(!disk.windows(secret.len()).any(|b| b == secret.as_bytes()));
    }
    edit["name"] = "Renamed".into();
    vault
        .save_edit(serde_json::from_value(edit).unwrap())
        .unwrap();
    drop(vault);
    let mut vault = Vault::unlock(&path, PASSWORD).unwrap();
    let restored = vault.get(&id).unwrap();
    assert_eq!(
        restored.field(PrivateField::LoginStatusNote).unwrap(),
        "secret login note"
    );
    assert_eq!(
        restored
            .field(PrivateField::DistributionStatusNote)
            .unwrap(),
        "secret distribution note"
    );
    assert_eq!(restored.statuses[0].note, "custom note");
    assert_eq!(restored.password, "example-private-pass");
    change(&mut vault, "loginStatus", serde_json::Value::Null);
    let cleared = detail(&vault);
    assert!(cleared["loginStatus"].is_null());
    assert_eq!(cleared["distributionStatus"]["name"], "等待处理");
    assert_eq!(cleared["statuses"], old["statuses"]);
}

#[test]
fn fixed_status_choices_and_dates_are_validated() {
    let mut a = example("platform");
    let status = |name: &str, expires: &str| Status {
        name: name.into(),
        note: String::new(),
        changed: "2024-01-01".into(),
        expires: expires.into(),
    };
    for name in ["正常登录", "无法登录", "已注销"] {
        a.login_status = Some(status(name, ""));
        assert!(a.validate().is_ok());
        a.login_status = Some(status(name, "2024-01-02"));
        assert!(a.validate().is_err());
    }
    a.login_status = Some(status("自用", ""));
    assert!(a.validate().is_err());
    a.login_status = None;
    for name in ["可分发", "自用", "不可用", "等待处理", "放弃", "已转交"] {
        a.distribution_status = Some(status(name, ""));
        assert!(a.validate().is_ok());
        a.distribution_status = Some(status(name, "2024-01-01"));
        assert_eq!(a.validate().is_ok(), name == "等待处理");
    }
    a.distribution_status = Some(status("等待处理", "2023-12-31"));
    assert!(a.validate().is_err());
    a.distribution_status = Some(status("未知", ""));
    assert!(a.validate().is_err());
    a.distribution_status = Some(status("自用", ""));
    a.distribution_status.as_mut().unwrap().changed = "9999-01-01".into();
    assert!(a.validate().is_err());
}

#[test]
fn service_type_is_optional_on_old_records_and_survives_unrelated_edits() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("service.db");
    let mut vault = Vault::create(&path, PASSWORD).unwrap();
    let record = example("email");
    assert!(serde_json::to_value(&record)
        .unwrap()
        .get("service")
        .is_none());
    let id = vault.save(record).unwrap();
    let detail = |v: &Vault| serde_json::to_value(v.get(&id).unwrap().detail()).unwrap();
    assert!(detail(&vault)["service"].is_null());
    let mut edit = detail(&vault);
    edit["service"] = "  Private service  ".into();
    vault
        .save_edit(serde_json::from_value(edit).unwrap())
        .unwrap();
    let mut edit = detail(&vault);
    edit.as_object_mut().unwrap().remove("service");
    edit["name"] = "Gmail".into();
    vault
        .save_edit(serde_json::from_value(edit).unwrap())
        .unwrap();
    drop(vault);
    let mut vault = Vault::unlock(&path, PASSWORD).unwrap();
    assert_eq!(vault.list().unwrap().damaged, 0);
    assert_eq!(detail(&vault)["service"], "Private service");
    let mut edit = detail(&vault);
    edit["service"] = "".into();
    vault
        .save_edit(serde_json::from_value(edit).unwrap())
        .unwrap();
    assert_eq!(detail(&vault)["service"], "");
    assert_eq!(vault.get(&id).unwrap().password, "example-private-pass");
}

fn sample_filter(name: &str) -> SavedFilter {
    SavedFilter {
        id: String::new(),
        revision: 0,
        name: name.into(),
        conditions: serde_json::json!({
            "mode": "all",
            "groups": [
                {"mode": "any", "rules": [
                    {"field": "login", "op": "keyword", "value": "secret-filter-login"},
                    {"field": "platform", "op": "lacks", "value": "+Facebook"}
                ]},
                {"mode": "all", "rules": [
                    {"field": "status", "op": "has", "value": "+待处理", "expiry": "due"}
                ]}
            ]
        }),
    }
}

#[test]
fn filters_are_lazy_encrypted_and_versioned() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("legacy.db");
    let mut v = Vault::create(&path, PASSWORD).unwrap();
    let id = v.save(example("email")).unwrap();
    drop(v);
    let before = fs::read(&path).unwrap();
    let mut v = Vault::unlock(&path, PASSWORD).unwrap();
    assert!(v.list().unwrap().filters.items.is_empty());
    assert!(v.save_filter(sample_filter(" ")).is_err());
    let mut empty = sample_filter("empty");
    empty.conditions["groups"] = serde_json::json!([]);
    assert!(v.save_filter(empty).is_err());
    assert_eq!(fs::read(&path).unwrap(), before);
    let original = v.save_filter(sample_filter("  Private Filter  ")).unwrap();
    assert_eq!(original.name, "Private Filter");
    assert!(v.save_filter(sample_filter("private filter")).is_err());
    for secret in ["Private Filter", "secret-filter-login", "Facebook"] {
        assert!(!String::from_utf8_lossy(&fs::read(&path).unwrap()).contains(secret));
    }
    let copy = dir.path().join("copy.db");
    v.save_as(&copy).unwrap();
    let mut edit = v.list().unwrap().filters.items.remove(0);
    assert_eq!(edit.conditions, original.conditions);
    edit.name = "Updated".into();
    edit.conditions["mode"] = "any".into();
    let saved = v.save_filter(edit).unwrap();
    assert_eq!(saved.revision, 2);
    assert!(v.delete_filter(&original.id, original.revision).is_err());
    assert!(v.save_filter(original).is_err());
    drop(v);
    let mut v = Vault::unlock(&copy, PASSWORD).unwrap();
    let item = v.list().unwrap().filters.items.remove(0);
    assert_eq!(item.name, "Updated");
    assert_eq!(item.conditions, saved.conditions);
    v.delete_filter(&item.id, item.revision).unwrap();
    assert!(v.save_filter(item).is_err());
    assert!(v.list().unwrap().filters.items.is_empty());
    assert_eq!(v.get(&id).unwrap().revision, 1);
    let mut source = Vault::unlock(&path, PASSWORD).unwrap();
    assert_eq!(
        source.list().unwrap().filters.items[0].name,
        "Private Filter"
    );
}

#[test]
fn damaged_filter_is_isolated_from_accounts_and_other_filters() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("filters.db");
    let mut v = Vault::create(&path, PASSWORD).unwrap();
    v.save(example("email")).unwrap();
    let first = v.save_filter(sample_filter("first")).unwrap();
    let second = v.save_filter(sample_filter("second")).unwrap();
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute("UPDATE saved_filters SET payload=(SELECT payload FROM saved_filters WHERE id=?1) WHERE id=?2", [&first.id, &second.id]).unwrap();
    let list = v.list().unwrap();
    assert_eq!(list.damaged, 0);
    assert_eq!(list.items.len(), 1);
    assert!(list.filters.damaged);
    assert_eq!(list.filters.items.len(), 1);
    assert_eq!(list.filters.items[0].name, "first");
    assert!(v.delete_filter(&second.id, second.revision).is_err());
    v.save(example("email")).unwrap();
}

#[test]
fn kdbx_round_trip_and_selection() {
    use keepass::{db::fields, Database, DatabaseKey, DatabaseVersion};
    use vault::export::ExportAccount;
    let dir = tempdir().unwrap();
    let mut v = Vault::create(&dir.path().join("source.db"), PASSWORD).unwrap();
    let mut add = |name: &str, totp: &str| {
        let mut a = example("platform");
        a.name = name.into();
        a.password = " <p&ss> 密码 ".into();
        a.codes = "first-code\nsecond-code".into();
        a.totp = totp.into();
        if totp.is_empty() {
            a.codes.clear();
            a.password.clear();
        }
        let id = v.save(a).unwrap();
        ExportAccount { id, revision: 1 }
    };
    let b = add("Beta", "");
    let a = add("Alpha", "jbsw y3dp-ehpk3pxp");
    let c = add(
        "测试 & 示例",
        "otpauth://totp/Demo?secret=JBSWY3DPEHPK3PXP&algorithm=SHA256&digits=8&period=45",
    );
    add("excluded", "");
    let groups = [
        ExportGroup {
            name: "Facebook".into(),
            accounts: vec![a, b],
        },
        ExportGroup {
            name: "自定义".into(),
            accounts: vec![c],
        },
    ];
    for (filename, password) in [("test.kdbx", "Demo pass"), ("blank.kdbx", "")] {
        let path = dir.path().join(filename);
        v.export_kdbx(&path, &groups, password, "{{备用码}}")
            .unwrap();
        let bytes = fs::read(&path).unwrap();
        assert_eq!(&bytes[8..12], &[1, 0, 4, 0]);
        let open = |p| Database::open(&mut bytes.as_slice(), DatabaseKey::new().with_password(p));
        assert!(open("wrong").is_err());
        let db = open(password).unwrap();
        assert_eq!(db.config.version, DatabaseVersion::KDB4(1));
        let root = db.root();
        assert_eq!(root.entries().count(), 0);
        assert_eq!(root.groups().count(), 2);
        let group = root.group_by_name("Facebook").unwrap();
        let entries: Vec<_> = group.entries().collect();
        assert_eq!(entries.len(), 2);
        let first = &entries[0];
        assert_eq!(first.get_title(), Some("Alpha"));
        assert_eq!(first.get_username(), Some("alice@example.com"));
        assert_eq!(first.get_password(), Some(" <p&ss> 密码 "));
        assert_eq!(first.get(fields::NOTES), Some("first-code\nsecond-code"));
        assert_eq!(first.get("TimeOtp-Secret-Base32"), Some("JBSWY3DPEHPK3PXP"));
        assert_eq!(first.get("TimeOtp-Algorithm"), Some("HMAC-SHA-1"));
        for key in [fields::PASSWORD, fields::NOTES, "TimeOtp-Secret-Base32"] {
            assert!(first.fields[key].is_protected());
        }
        assert_eq!(entries[1].get_title(), Some("Beta"));
        assert!(entries[1].get("TimeOtp-Secret-Base32").is_none());
        assert!(entries[1].get_password().unwrap_or_default().is_empty());
        assert!(entries[1].get(fields::NOTES).is_none());
        let custom = root.group_by_name("自定义").unwrap();
        assert_eq!(custom.entries().count(), 1);
        let item = custom.entry_by_name("测试 & 示例").unwrap();
        assert_eq!(item.get("TimeOtp-Algorithm"), Some("HMAC-SHA-256"));
        assert_eq!(item.get("TimeOtp-Length"), Some("8"));
        assert_eq!(item.get("TimeOtp-Period"), Some("45"));
    }
    assert_eq!(v.list().unwrap().items.len(), 4);
}

#[test]
fn kdbx_export_fails_without_overwriting_or_leaving_partial_files() {
    use vault::export::ExportAccount;
    let dir = tempdir().unwrap();
    let mut v = Vault::create(&dir.path().join("test.db"), PASSWORD).unwrap();
    let id = v.save(example("email")).unwrap();
    let mut groups = [ExportGroup {
        name: "Gmail".into(),
        accounts: vec![ExportAccount {
            id: id.clone(),
            revision: 1,
        }],
    }];
    let path = dir.path().join("export.kdbx");
    assert!(v.export_kdbx(&path, &[], "", "").is_err());
    groups[0].accounts.push(ExportAccount {
        id: id.clone(),
        revision: 1,
    });
    assert!(v.export_kdbx(&path, &groups, "", "{{备用码}}").is_err());
    groups[0].accounts.pop();
    v.save(v.get(&id).unwrap()).unwrap();
    assert!(v.export_kdbx(&path, &groups, "", "{{备用码}}").is_err());
    assert!(!path.exists());
    groups[0].accounts[0].revision = 2;
    fs::write(&path, b"existing").unwrap();
    assert!(v.export_kdbx(&path, &groups, "", "{{备用码}}").is_err());
    assert_eq!(fs::read(&path).unwrap(), b"existing");
}

fn note_template(name: &str) -> NoteTemplate {
    NoteTemplate {
        id: String::new(),
        revision: 0,
        name: name.into(),
        text: "Private template {{账号名}}".into(),
    }
}

#[test]
fn encrypted_note_templates_are_lazy_isolated_and_revision_checked() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("old.db");
    let mut v = Vault::create(&path, PASSWORD).unwrap();
    v.save(example("email")).unwrap();
    let original = fs::read(&path).unwrap();
    assert!(v.note_templates().unwrap().items.is_empty());
    assert!(v.save_note_template(note_template("  ")).is_err());
    assert!(v.save_note_template(note_template("仅备用码")).is_err());
    assert_eq!(original, fs::read(&path).unwrap());
    let first = v.save_note_template(note_template("  Handover  ")).unwrap();
    assert!(v.save_note_template(note_template("handover")).is_err());
    let second = v.save_note_template(note_template("Other")).unwrap();
    let bytes = fs::read(&path).unwrap();
    for secret in ["Handover", "Private template", "{{账号名}}"] {
        assert!(!String::from_utf8_lossy(&bytes).contains(secret));
    }
    drop(v);
    let mut v = Vault::unlock(&path, PASSWORD).unwrap();
    let mut list = v.note_templates().unwrap();
    assert_eq!(list.items.len(), 2);
    let mut edit = list.items.remove(0);
    assert_eq!(edit.name, "Handover");
    edit.name = "Transfer".into();
    edit.text = "工作\n{{备注}}".into();
    let saved = v.save_note_template(edit).unwrap();
    assert_eq!(saved.revision, 2);
    assert!(v.delete_note_template(&first.id, first.revision).is_err());
    assert!(v.save_note_template(first).is_err());
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute("UPDATE note_templates SET payload=(SELECT payload FROM note_templates WHERE id=?1) WHERE id=?2", [&saved.id, &second.id]).unwrap();
    let list = v.note_templates().unwrap();
    assert!(list.damaged);
    assert_eq!(list.items.len(), 1);
    assert_eq!(list.items[0].text, saved.text);
    assert_eq!(v.list().unwrap().damaged, 0);
    v.delete_note_template(&saved.id, saved.revision).unwrap();
    assert!(v.note_templates().unwrap().items.is_empty());
    assert!(v.save_note_template(saved).is_err());
}

#[test]
fn kdbx_custom_notes_are_per_account_non_recursive_and_preserve_empty_labels() {
    use keepass::{db::fields, Database, DatabaseKey};
    use vault::export::ExportAccount;
    let dir = tempdir().unwrap();
    let mut v = Vault::create(&dir.path().join("source.db"), PASSWORD).unwrap();
    let mut email = example("email");
    email.name = "邮箱".into();
    email.notes = "{{密码}}\n第二行".into();
    email.codes = "111\n222".into();
    let id = v.save(email).unwrap();
    let mut child = example("platform");
    child.parent = id.clone();
    child.name = "工作平台".into();
    child.phone = "123".into();
    child.login_status = Some(Status {
        name: "正常登录".into(),
        note: "已核对".into(),
        changed: "2024-03-12".into(),
        expires: String::new(),
    });
    for name in ["状态甲", "状态乙"] {
        child.statuses.push(Status {
            name: name.into(),
            note: "备注".into(),
            changed: "2024-03-13".into(),
            expires: String::new(),
        });
    }
    let platform = v.save(child).unwrap();
    let groups = [
        ExportGroup {
            name: "Gmail".into(),
            accounts: vec![ExportAccount { id, revision: 1 }],
        },
        ExportGroup {
            name: "Facebook".into(),
            accounts: vec![ExportAccount {
                id: platform,
                revision: 1,
            }],
        },
    ];
    let path = dir.path().join("custom.kdbx");
    for bad in ["{{未定义}}", "{{账号名", "备注}}"] {
        assert!(v.export_kdbx(&path, &groups, PASSWORD, bad).is_err());
        assert!(!path.exists());
    }
    let text = "{{ 服务类型 }} {{名称}}/{{名称}}\n电话：{{辅助电话}}\n{{关联邮箱}}{{关联平台}}\n{{登录状态}}{{登录状态备注}}{{自定义状态}}{{自定义状态备注}}\n{{备注}}\n{{备用码}}";
    v.export_kdbx(&path, &groups, PASSWORD, text).unwrap();
    let db = Database::open(
        &mut fs::File::open(&path).unwrap(),
        DatabaseKey::new().with_password(PASSWORD),
    )
    .unwrap();
    let root = db.root();
    let gmail = root.group_by_name("Gmail").unwrap();
    let e = gmail.entry_by_name("邮箱").unwrap();
    assert_eq!(
        e.get(fields::NOTES),
        Some("Gmail 邮箱/邮箱\n电话：\n工作平台\n\n{{密码}}\n第二行\n111\n222")
    );
    assert!(e.fields[fields::NOTES].is_protected());
    let facebook = root.group_by_name("Facebook").unwrap();
    let p = facebook.entry_by_name("工作平台").unwrap();
    assert_eq!(p.get(fields::NOTES), Some("Facebook 工作平台/工作平台\n电话：123\nalice@example.com\n正常登录已核对状态甲、状态乙状态甲：备注\n状态乙：备注\nprivate notes\nsample-backup-codes"));
    assert_eq!(p.get_password(), Some("example-private-pass"));
    assert!(p.get("TimeOtp-Secret-Base32").is_some());
    let fields: serde_json::Value =
        serde_json::from_str(include_str!("../../src/noteFields.json")).unwrap();
    let tokens = fields
        .as_object()
        .unwrap()
        .values()
        .flat_map(|g| g.as_object().unwrap().keys())
        .map(|name| format!("{{{{{name}}}}}"))
        .collect::<String>();
    v.export_kdbx(&dir.path().join("all.kdbx"), &groups, PASSWORD, &tokens)
        .unwrap();
}
