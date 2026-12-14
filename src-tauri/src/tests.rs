use super::*;
use account::{parse_totp, Status};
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
    assert_eq!(v.list().unwrap().len(), 2);
    v.delete(&id, 1, 1).unwrap();
    assert!(v.get(&child).unwrap().parent.is_empty());
    assert!(v.save(stale).is_err());
    assert!(v.delete(&child, 1, 0).is_err());
    assert_eq!(v.list().unwrap().len(), 1);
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
