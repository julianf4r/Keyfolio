# 钥簿 · 开发记录

## 2026-12-14 方案

目标是本地单人账号管理。先实现可验证的数据读写，再接入桌面交互。前端用 Vue 3、TypeScript、Lucide 和 pnpm，桌面端用 Tauri 2、Rust 和 SQLite。应用内不展示开发记录。

确认使用独立主密码、只手动锁定、平台账号可独立或关联一个邮箱。删除邮箱需确认并保留平台账号。状态可并存，只保留当前状态，按本地日期在应用内提醒。自定义路径采用新建或打开独立库，另存新库时不覆盖原库。防误删采用二次确认，首版不做批量导入导出。

1. [x] 数据层。建立库、验证密码、加密保存、重新打开、锁定、自定义路径与切换。
2. [x] 账号与状态。校验字段和关联，处理修改、删除、多状态并存及到期边界。
3. [x] 凭据工具。验证 TOTP 测试向量、密码生成约束和复制行为。
4. [x] 桌面交互。分类、查找筛选、列表、分层详情、编辑、状态管理、图标、主题和设置。
5. [x] 验收。运行单元测试、类型检查、生产构建和桌面打包。记录实际覆盖范围和待验证项。

### 交互约束

- 仅列出名称、账号名、图标和必要标记。只为当前选中项加载详情，长文本不撑开列表。切换账号、锁定后清除展开状态。
- 按类型、状态、到期、关联、验证方式和关键词组合筛选。允许从邮箱直接添加和查看平台账号。
- 提醒保留到状态处理完毕。记录添加和更新时间，不保存状态历史。
- 错误保留输入，删除前明确影响，切换数据库前检查文件。密码和密钥不记日志、不写前端持久化存储。

## 2026-12-14 实施结果

- 使用「钥簿」作为中文名称，macOS 应用包名为 Keyfolio。图标以带锁孔的书和书签为主题，矢量源文件位于 `public/mark.svg`。
- SQLite 中每个账号用独立随机 nonce 加密，账号 ID 作为附加认证数据。使用 Argon2id（64 MiB、3 次迭代、并行度 1）派生密钥，AES-256-GCM 保护整条账号记录。SQLite 结构、随机 ID、记录数量和密文长度可见。前端只持久保存主题及上次使用的文件路径。
- 主密码至少 8 个字符，无法找回。只手动锁定，锁定后释放数据库连接和派生密钥。复制会写入系统剪贴板，应用没有自动清空剪贴板。删除操作需要二次确认，没有回收站。
- 默认文件在应用数据目录的 `Keyfolio.sqlite3`。点击解锁页文件名可以新建或打开其他账号库。设置中的「另存并切换」保留原库，两份文件后续独立。外置盘不支持独占重命名时，改用独占创建新文件并复制，避免覆盖已有文件。
- 平台账号可以独立存在，也可以关联一个邮箱。删除邮箱时通过 SQLite 事务解除关联，记录版本和关联数量用于检测过期修改。测试中修复了删除已关联平台时误报冲突的问题。
- 到期提醒按本地日历日计算，从到期当天开始，按账号计数。删除或更新到期状态后重新计算。组合筛选会在同一个状态上匹配名称和期限。
- 默认 TOTP 为 SHA-1、6 位、30 秒，也能解析含参数的 otpauth 链接。随机密码支持 8 至 128 位、四类字符和排除易混淆字符。自定义图标读取 PNG、JPEG 或 WebP，缩放至 128 像素后随账号加密。已修复更换自定义图标覆盖已有名称的问题。
- 快捷键使用 ⌘ 或 Ctrl 加 F 搜索、N 新建、L 锁定。编辑窗口打开时暂停这些快捷键。

### 验证

| 检查 | 结果 |
| --- | --- |
| `pnpm test` | 4 项通过。覆盖日期、组合筛选和密码字符约束。 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 5 项通过。系统临时目录和外置盘各跑一次，覆盖重开、错误密码、篡改、另存、防覆盖、关联、版本、日期与 RFC 6238 样例。 |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | 通过。 |
| `pnpm build` 和 `node tests/desktop.mjs` | 类型检查与生产构建通过。独立无头 Chrome 使用内存模拟命令测试两种窗口尺寸、主题切换、录入、生成、复制请求、自定义图片、关联、状态编辑、筛选、删除确认和锁定。合并运行可用 `pnpm test:ui`，需要本机 Chrome，无需开发服务器。 |
| 原生集成抽查 | 在独立临时构建中使用隐藏的 macOS WebView 与临时数据库，实际执行建库、录入、生成 TOTP、关联、删除邮箱、锁定与重开。这次抽查不含后续名称复制和自定义图标修正，两者已用界面测试覆盖。 |
| `pnpm tauri build --bundles app` | Apple Silicon 应用包已构建，本机临时签名并通过 codesign 验证，未做 Apple 公证。 |

系统文件选择器、实际系统剪贴板读回、Windows 与 Linux 未实机验证。未做第三方安全审计。首版没有批量导入导出、状态历史、后台系统提醒或自动锁定。

加密设计参考 [OWASP 密码存储建议](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)及[加密存储建议](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html)。验证码样例来自 [RFC 6238 附录 B](https://www.rfc-editor.org/rfc/rfc6238#appendix-B)。

## 2026-12-14 预设图标来源

预设图标随应用离线打包，保存在 `src/assets/services/`。以下图标来自各发布者在 App Store 提供的应用图标（artworkUrl512）。

[Gmail](https://apps.apple.com/us/app/gmail-email-by-google/id422689480)、[Outlook](https://apps.apple.com/us/app/microsoft-outlook/id951937596)、[Proton Mail](https://apps.apple.com/us/app/encrypted-email-proton-mail/id979659905)、[Facebook](https://apps.apple.com/us/app/facebook/id284882215)、[Instagram](https://apps.apple.com/us/app/instagram/id389801252)、[X](https://apps.apple.com/us/app/x/id333903271)、[GitHub](https://apps.apple.com/us/app/github/id1477376905)、[Telegram](https://apps.apple.com/us/app/telegram-messenger/id686449807)、[LinkedIn](https://apps.apple.com/us/app/linkedin-community-network/id288429040)、[Google](https://apps.apple.com/us/app/google/id284815942)、[Discord](https://apps.apple.com/us/app/discord-talk-play-hang-out/id985746746)。

[Apple](https://www.apple.com/apple-touch-icon.png) 和 [iCloud](https://www.icloud.com/system/icloud.com/2642Build35/favicons/default-favicon-light-180x180.png) 使用官方网站的触屏图标。[Microsoft](https://learn.microsoft.com/en-us/entra/identity-platform/howto-add-branding-in-apps) 使用官方提供的独立四色标志。
