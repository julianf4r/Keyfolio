<img src="public/mark.svg" alt="" width="64">

# 钥簿 Keyfolio

钥簿是一款本地桌面账号管理工具。

## 主要功能

- 管理密码、TOTP 密钥、备用码、辅助电话、辅助邮箱和备注，支持一键复制。
- 实时生成 TOTP 验证码，按指定长度和字符类型生成随机密码。
- 为同一账号添加多个状态，分别记录备注、更改日期和到期日期。到期当天起，应用内会显示提醒。
- 按关键词、账号类型、关联邮箱、状态和到期情况组合筛选。
- 支持内置和自定义图标，以及浅色、深色和跟随系统三种主题。

## 首次使用

首次启动时，设置至少 8 个字符的主密码来创建账号库。默认文件为应用数据目录下的 `Keyfolio.sqlite3`，也可以点击解锁页的文件名选择其他位置。

账号记录加密保存在本地 SQLite 数据库中。**忘记主密码将无法恢复数据。** 离开电脑前请手动锁定账号库，锁定后剪贴板中的内容不会自动清空。

## 本地开发

项目使用 Tauri 2、Vue 3、TypeScript 和 Rust。请先安装 Node.js、pnpm、Rust 及 [Tauri 系统依赖](https://v2.tauri.app/zh-cn/start/prerequisites/)。

```sh
pnpm install
pnpm tauri dev
```

运行 `pnpm tauri build` 构建桌面应用。
