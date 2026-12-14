use crate::Result;
use argon2::{Algorithm, Argon2, Params, Version};
use rand::{rngs::OsRng, RngCore};
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM};
use zeroize::Zeroizing;

pub type Key = Zeroizing<[u8; 32]>;

pub fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    OsRng
        .try_fill_bytes(&mut bytes)
        .map_err(|_| "系统随机数不可用")?;
    Ok(bytes)
}

pub fn derive(password: &str, salt: &[u8]) -> Result<Key> {
    let mut key = Key::default();
    let params = Params::new(65536, 3, 1, Some(32)).map_err(|_| "密钥参数无效")?;
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, key.as_mut())
        .map_err(|_| "无法派生密钥")?;
    Ok(key)
}

fn cipher(key: &Key) -> Result<LessSafeKey> {
    UnboundKey::new(&AES_256_GCM, key.as_ref())
        .map(LessSafeKey::new)
        .map_err(|_| "密钥无效")
}

pub fn seal(key: &Key, context: &str, bytes: &[u8]) -> Result<Vec<u8>> {
    let nonce = random::<12>()?;
    let mut payload = Zeroizing::new(bytes.to_vec());
    cipher(key)?
        .seal_in_place_append_tag(
            Nonce::assume_unique_for_key(nonce),
            Aad::from(context.as_bytes()),
            &mut *payload,
        )
        .map_err(|_| "加密失败")?;
    Ok([nonce.as_slice(), &payload].concat())
}

pub fn open(key: &Key, context: &str, bytes: Vec<u8>) -> Result<Zeroizing<Vec<u8>>> {
    let mut buf = Zeroizing::new(bytes);
    let nonce = buf.get(..12).ok_or("数据不完整")?;
    let nonce = Nonce::try_assume_unique_for_key(nonce).map_err(|_| "加密数据无效")?;
    let plain = cipher(key)?
        .open_in_place(nonce, Aad::from(context.as_bytes()), &mut buf[12..])
        .map_err(|_| "数据校验失败")?;
    Ok(Zeroizing::new(plain.to_vec()))
}
