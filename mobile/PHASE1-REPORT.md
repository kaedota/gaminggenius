# GG App Phase 1 — 内测交付与验收记录

日期：2026-12-09（马来西亚时间）。版本 0.1.0 / Internal Beta / my.gaminggenius.app。

## 当前结论

最终构建：[成功记录](https://github.com/kaedota/gaminggenius/actions/runs/48312014878)。[APK 小安装包](https://github.com/kaedota/gaminggenius/actions/runs/48312014878/artifacts/16291590903)；[完整 PWA 预览包](https://github.com/kaedota/gaminggenius/actions/runs/48312014878/artifacts/16291595905)。GitHub 附件保留至 2026-12-23，需登录有权限的 GitHub 账号下载。

实际 APK：2,613,582 bytes（约 2.49 MiB），ZIP 内路径 Gaming-Genius-0.1.0-internal-debug.apk。SHA256：3a3cfc40f6d88783757d4d9e8dcc05122f0d318288ff3e2a17e27d6b6cdfd354。APK 已由 GitHub 附件工具下载为可供用户下载的文件引用，但本机终端 DNS 无法连接文件服务器，因此未保存到本机磁盘；不能将源码目录当作已经存在的 APK 路径。

已生成并通过 Android 构建、Lint 和 APK v2 签名验证的 debug APK；PWA 源码与完整网站预览也已打包。尚未达到「所有功能已经在三种 App 上通过验收」的成功标准。正式网站、main、数据库、账号和收款配置没有部署变更。

Android 采用 AndroidX Custom Tabs 浏览器容器，沿用官网及浏览器的登录/银行跳转，不使用 Google 不支持的嵌入式 WebView。会保留浏览器工具栏；不能将其描述成完全原生 App。现有 sessionStorage 未更换，跨关闭/重新打开的会话行为必须真机验收。

## 分支及文件

开发分支：feature/gg-mobile-app。基线 main：be18627caedf529bcc7c4edf0a84096d9e352dc9。

新增：manifest.webmanifest、sw.js、mobile/、android/、download/、.github/workflows/mobile-beta.yml。图标由现有已核对官方 Logo 生成。prepare-pwa.mjs 仅为本地及 CI 预览的 HTML 插入 PWA 元数据；业务 JS、Supabase 函数/迁移及 main 没有改动。完整预览保留原仓库静态资源。

## 已验证

- 新增六项测试通过：缓存白名单、API/POST 不拦截、断网 503、在线透传、Manifest、无 WebView/多余权限。
- Chromium 手机 390×844、电脑 1440×900，共 18 个路由/尺寸组合：未发现横向溢出或 pageerror；断网回退通过。这是自动检查，不是人工逐页视觉验收。
- 既有本地测试 37 项中 27 通过/10 失败；加本次六项后为 43 项中 33 通过/10 失败。独立原始基线失败位置相同。旧 Halloween/Elmina/season 固定预期与本地缺少二进制素材造成的旧失败没有修改或冒报通过。
- Android CI assembleDebug、lintDebug、apksigner verify 通过。实际签名/版本/大小见最终 build-receipt.json；每次 CI 使用临时 debug key，不保证不同构建可覆盖安装。测试版本升级若签名不同需先卸载。

## 安装与测试入口

本地预览：在此目录执行 node mobile/serve.mjs，电脑打开 http://127.0.0.1:4173/download/。这不是手机可访问的公网地址。当前本地执行环境连 localhost 的自动 HTTP 读取也受到限制；CI 的同一预览已跑完浏览器检查，不宣称此电脑 UI 已通过。

Android：下载小 APK 附件 ZIP，解压 Gaming-Genius-0.1.0-internal-debug.apk，传到 Android 8+ 手机安装；临时允许该来源安装，安装后关闭来源权限，点击 OPEN GAMING GENIUS。APK 打开现有官网，不会修改账户/余额。

Android PWA：待独立 HTTPS 内测地址确认后，Chrome 打开 /download/ → Install / Add to Home screen。

iPhone/iPad：待 HTTPS 内测地址确认后，Safari → 分享 → 添加到主屏幕。Apple 图标和 Manifest 已准备；iOS 启动屏由系统决定，自定义原生启动屏未实现。

没有擅自部署独立 HTTPS 测试站，也没有生成不能在手机使用的 localhost QR。正式网站的 /download 尚未上线。不能把现有官网地址冒充已部署的 PWA 测试版本。

## 缓存、升级与安全

Service Worker 仅缓存通用断网页与四个图标；会员、儿童照片、后台、支付、余额、库存、预约等不写入本次新增缓存。断网返回 503 并提示不能确认交易成功、联网后核对原订单，不重复付款。现有网站/浏览器的缓存规则未被本次代码重构，不能据此声称已审计所有服务端响应头。

更新需用户明确确认；只有按下更新的标签页会刷新，其他标签页不会被强制刷新。没有增加数据库、会员系统、TAC、Push、裁判/叫号或新赛事功能。

## 未完成与限制

完整逐项验收清单在 compatibility-checklist.json；所有实际登录、充值、付款、相册权限、家长/员工权限及手机交互仍待验收，未测试项不标 Passed。没有真实交易、短信、设备开关或儿童资料变更。

未提供 Sandbox/Test Mode 配置，不能使用生产支付代替测试。仓库只包含部分已部署服务源码（主要 gg-camp），不是完整生产数据库/API 导出；没有完成全量线上后端权限审计。

APK 原生安装状态无法由网页可靠检测；网页只检测 PWA standalone。原生 APK 自动升级未实现，仅显示版本。外部浏览器的登录 cookie 与网页 sessionStorage 行为不同，不承诺关闭再开仍登录。

完整预览 ZIP 约 290 MB，主要为现有网站媒体；APK 大小以单独收据为准，二者不能混为一谈。

## 回滚

未部署生产，无需回滚经营系统。停止本地服务器、卸载 debug APK、只在内测浏览器注销本次 SW 并删除 gg-app-static- 前缀缓存即可。不要清空全部会员登录存储。丢弃 feature/gg-mobile-app 分支可撤回源码；未经 Owner 确认不合并 main、不更改 Pages 来源。

## 下一步需要的条件

1. Owner 确认独立 HTTPS 内测环境/域名及对应已有 OAuth 回调白名单，避免影响生产。
2. Android/iPhone 真机由本人操作登录、TAC、权限、付款返回等流程。
3. 提供隔离的支付 Sandbox/Test Mode，进行成功/失败/取消/重复通知验收。

源码方案依据：[Google OAuth 政策](https://developers.google.com/identity/protocols/oauth2/policies)、[Android Custom Tabs](https://developer.android.com/develop/ui/views/layout/webapps/overview-of-android-custom-tabs)。
