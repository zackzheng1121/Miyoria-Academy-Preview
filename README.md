# Miyoria Academy：全員集合 — Web Distribution

本 Repository 為《Miyoria Academy：全員集合》之官方瀏覽器版本發布站（GitHub Pages）。

- **線上遊玩網址：** https://zackzheng1121.github.io/Miyoria-Academy-Preview/
- **主遊戲原始碼 Repo：** `zackzheng1121/Miyoria-Academy`（Private）
- **對應主遊戲分支與 Commit：** `feat/swart-full-production` @ `22ee9502e0f9641b2a1d2371e1fa9753f5a17201`（詳見 [`build-info.json`](build-info.json)）
- **遊戲引擎與渲染器：** PrismatiXEngine `v0.1.0-rc.7`（WebAssembly / WebGL2）

## 內容與同步原則

1. 本站檔案完全由主遊戲專案執行 `prismatix publish web --project game` 產出，**不另行分叉劇本、角色或音訊資料**。
2. 包含完整五章、三結局繁體中文劇本、11 首原創無縫循環 BGM ＋ 10 種原創 SFX ＋ 環境音、10 畫面繁中 UI 與 11 位正式去背動漫立繪（無骷髏佔位圖）。
3. 瀏覽器端功能由 PrismatiX Web Player 原生提供：載入進度、點擊開始啟用音訊、桌面／手機響應式畫布、全螢幕、IndexedDB 存檔與 `.pxwebsave` 匯入／匯出、Service Worker 離線快取與版本更新重載提示。

## 第三方授權與來源聲明

- 字型：Noto Sans TC Bold（SIL OFL-1.1，見 `Notices/`）
- 引擎與執行期授權：見 `Notices/WEB-RUNTIME.txt`、`RuntimeSource.tar.gz`、`FriBidiSource.tar.gz`
- 原創配樂音色：FluidR3_GM.sf2（MIT License）
