# PWA 主屏幕启动修正 — 2026-12-09

用户在 iPhone 添加 GG 后，主屏幕启动跳入 Cloudflare Auth Broker，图标显示 G 占位。已移除独立预览的外层 Cloudflare 邮箱门禁，保留原 GG 账号/API 权限；没有修改正式官网、DNS、Supabase 或付款回调配置。

新的限时安装入口：https://vocal-price-cologne-occurred.trycloudflare.com/download/

预计到期：2026-12-09 23:44（马来西亚时间）。入口是不公开宣传的临时公网测试地址，任何持有链接者能浏览原有公开页面；真实私有资料仍依赖原 GG 授权。不要将其描述成仅指定邮箱可访问。

外部 HTTPS 自检通过：下载页、Manifest、Apple 图标、Android 图标、Service Worker、PWA start_url 均返回 200。

[iPhone WebKit／Android Chromium 检查](https://github.com/kaedota/gaminggenius/actions/runs/48321375244)通过：两种引擎实际访问新 HTTPS 地址，确认 GG 安装页、唯一 Manifest、standalone、Apple PNG 图标和 GG 启动页面；不再跳入外部邮箱认证域名。这是浏览器引擎模拟，iPhone 主屏幕安装与重启仍由用户真机验收。

用户需要删除旧域名的 GG 占位图标，在 Safari 打开新入口，看到 GG 页及彩色 Logo 后重新添加到主屏幕。Android 同样使用新入口重新安装 PWA；已下载 APK 不受此次修正影响。

GG 自身的登录、付款与限域 API 仍按之前的待验收状态，不宣称全部兼容。

正式 main 核对仍为 be18627caedf529bcc7c4edf0a84096d9e352dc9。回退：停止 preview workflow；本次没有生产部署可回退。

平台参考：[Apple Web Apps](https://developer.apple.com/videos/play/wwdc2023/10120/?time=884)、[WebKit Safari 17.2](https://webkit.org/blog/14787/webkit-features-in-safari-17-2/)。这些说明主屏幕 Web App 与浏览器的存储/作用域差异；具体本例以用户截图及修正后的实际 HTTPS 检查为证据。
