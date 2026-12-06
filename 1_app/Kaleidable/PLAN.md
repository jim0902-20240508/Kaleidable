# 分享給他人

已完成：跨平台基礎、`1_dev.zip` 與 `install.py`（說明在 0_global 的 README.csv）。

## 安裝版
- 共用外殼放 `0_global/server/desktop/`：固定埠啟動預覽伺服器（不監看、不熱重載），以 pywebview 開窗並保留 localStorage。
- 單一實例：已在執行時把檔案路徑交給原本的視窗開新分頁。
- 安裝版的 `config-lists.json` 寫到系統的使用者資料夾；zip 與開發模式維持專案目錄。
- `src/platform/desktop/`：啟動程式、PyInstaller spec、各系統安裝檔設定；關聯副檔名讀「功能/面板」的 `openExtensions`。
- 產物：Windows 用 Inno Setup `.exe`（WebView2）、macOS 用 `.dmg`（WKWebView，需另接開檔事件）、Linux 用 `.deb`（Qt）。
- 埠號 `desktopPort` 放「功能/應用程式」，預設 8821。

## 發佈
- `.github/workflows/release.yml`：推送 `v*` 標籤後在三系統測試與打包，連同 `1_dev.zip` 上傳到 Release。
- 事前準備：提交兩個 repo（含 `0_global/server/release/dev_modules/`）、建立 Kaleidable 的 GitHub remote、確認 workflow 能讀 0_global、決定授權條款、檢查 git 歷史沒有私人內容。
