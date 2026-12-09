# PWA 正式上线前验收 — 2026-12-09

## 状态

正式官网尚未部署 App 改动。用户已授权「验收后上线」，不需要重复索取发布许可；目前未满足收款与真机验收条件，不能把隔离模拟通过等同于正式上线完成。

## 已完成

- 永久安装页候选：/download/，中英文、设备识别、Android 系统安装提示及不支持时的真实引导、iPhone 分享添加三步说明、安装后不重复提示、电脑二维码。
- Android 优先 PWA；Debug APK 保留内部测试，不作为正式下载。没有引入付费服务。
- 官方 Logo 的四个 PNG 图标已保存到分支源码；正式 QR 指向 https://gaminggenius.my/download/。
- 测试二维码会在每次临时入口建立后生成，并验证编码的地址为该次可用的 HTTPS 地址，不能提前发正式二维码。
- 修复登录初始化期间提交按钮提前可用的问题；沿用既有账号与 Supabase 登录，未重构账号或权限。
- 11 项缓存／安装逻辑测试通过。
- 既有 recharge-service 的 22 项本地隔离测试通过，覆盖本金赠额分离、错误金额、重复回调、原 UID 重试与异常收据。该证据不是供应商线上验收。
- [手机浏览器隔离验收](https://github.com/kaedota/gaminggenius/actions/runs/48328822007)成功：iPhone WebKit／Android Chromium 共 12 个场景结果。使用实际前端，模拟 Supabase、短信、Billplz 和 PosPal；覆盖登录、退出、预约跳转、伪造 paid 参数、已付款未分配、错误 TAC、首次至少 RM100、断网相同 request_id 重试、付款确认后显示余额。
- 正式后台只读检查：邮箱／Google provider enabled；预约目录 11 台／机位记录、时区 Asia/Kuala_Lumpur；未登录会员与订单读取请求拒绝。
- 临时 HTTPS 在两种手机引擎检查：页面、Manifest、Apple 图标和 start_url 均通过，不再跳 Cloudflare 邮箱页。

## 仍需完成

1. Billplz Sandbox 账号／商户、Sandbox Collection 和 X Signature 配置。现有源码只发现正式 billplz.com，Gmail 搜索未找到 Sandbox 记录。右侧已打开 Sandbox 登录，但未登录，不能断言账号存在或不存在。密钥只在服务端／后台配置，不发聊天、不放前端或仓库。
2. 使用供应商 Sandbox 测试成功／失败／取消、签名／重复回调、金额不符及真实手机的银行返回。测试不得调用正式 PosPal 加值；供应商若没有测试账本，必须将加值适配器隔离，不能以增加真实储值余额当作免费测试。
3. 用户在实体 iPhone／Android 中验证真实 Google／邮箱登录和退出，以及 PWA 与外部银行页面的往返行为。浏览器引擎模拟不覆盖 iOS 主屏幕容器／Safari View Controller。
4. 所有以上条件通过后，发布到既有 gaminggenius.my 并核对 /download/、图标、二维码、预约与收款回归；发布前保留不可变基线和撤回步骤。

## 测试隔离说明

前四次业务浏览器 fixture 未被接受为验收结果：Service Worker 可绕过 Playwright 请求拦截，导致测试账号的无效登录请求未被 mock 捕获。随后业务 fixture 显式关闭 Service Worker、断言捕获 auth token 请求；SW 本身用独立缓存／断网测试覆盖。没有创建真实账号、短信、充值账单、预约或会员加值，验收成功以修正后的第 5 次 run 为准。

## 现行测试二维码

当前链接：https://paragraph-responsibility-cheers-auction.trycloudflare.com/download/

测试有效至约 2026-12-10 00:14（马来西亚时间），不能当作永久官网安装地址。

## 回滚与限制

所有改动仍在 feature/gg-mobile-app。main 仍为 be18627caedf529bcc7c4edf0a84096d9e352dc9。没有修改正式数据库、Billplz 密钥、PosPal、机位或员工权限。停止临时 preview workflow 可关闭测试网址；正式发行时只撤回此次安装文件／元数据，SW 缓存按 gg-app-static- 前缀处理，不清除会员业务存储。
