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

## 自动发布与验证

推送 Git 标签后，[构建工作流](.github/workflows/build.yml) 会分别生成 Windows AMD64 安装包（`.exe`）和 macOS ARM64 磁盘映像（`.dmg`）。两个平台的安装包都通过 GitHub 构建证明验证后，工作流会自动发布对应标签的 GitHub Release，附上两个安装包和各自的签名证明。

从 Release 下载所需的安装包和同平台的 `.sigstore.json` 文件，在下载目录用 [GitHub CLI](https://cli.github.com/manual/gh_attestation_verify) 复验。将示例中的安装包和证明文件名、仓库和标签替换为实际值。

```sh
gh attestation verify Keyfolio_0.1.0_aarch64.dmg --bundle Keyfolio-macos-arm64.sigstore.json --repo OWNER/REPO --signer-workflow OWNER/REPO/.github/workflows/build.yml --source-ref refs/tags/v0.1.0
```

[GitHub 构建证明](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations) 用于确认文件来源和完整性，无需配置开发者证书。私有和内部仓库需要 GitHub Enterprise Cloud。工作流未配置 Windows Authenticode 签名或 Apple Developer ID 签名与公证。
