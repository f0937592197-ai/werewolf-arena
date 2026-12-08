# 狼人殺競技場 (Werewolf Arena) 零成本雲端部署指南

本專案經過嚴格的「100% 零成本 (Zero-Cost)」架構設計，無需任何信用卡、無需付費資料庫，即可在全球網路上公開運行多人即時狼人殺對局。

---

## 零成本架構技術特點

1. **單一全端同源託管架構 (Monolithic Fullstack)**
   - 後端採用 Node.js + Express + Socket.IO 提供高效雙向即時通訊。
   - 前端 Vite React SPA 於建置時編譯為靜態檔案，直接由 Express 提供託管與 SPA Fallback 路由。
   - 完全不需要拆分前後端服務，省去額外雲端開銷與複雜的跨域配置。

2. **零成本 AI 推理引擎 (Built-in Zero-Cost AI)**
   - 內建狼人殺邏輯推理器、狀態機與情境發言範本，不依賴任何外部付費 LLM API。
   - 保留 Gemini API 選用擴充槽（若無提供則自動無縫啟用內建零成本引擎）。

3. **雙重無伺服器語音合成備援**
   - 伺服器端支援跨平台 Edge Neural TTS 語音串流。
   - 客戶端支援原生瀏覽器 Web Speech API 語音備援，全程無任何付費第三方語音費用。

4. **安全記憶體 / 檔案降級資料儲存**
   - 歷史對局資料儲存採用安全 try/catch 記憶體備援，在唯讀或容器重啟的臨時檔案系統下絕不崩潰。

---

## 為什麼首選 Render Free Web Service？

| 平台比較項目 | Render Free Web Service | Hugging Face Spaces | Fly.io / Railway / Heroku |
| :--- | :--- | :--- | :--- |
| **信用卡綁定** | **完全免綁信用卡** | 免綁信用卡 | 大多要求綁定信用卡或有試用期扣款風險 |
| **WebSocket / Socket.IO** | **原生支援**，長連線穩定 | 支援 WebSocket，但主要針對 AI/Gradio/Streamlit | 支援 |
| **部署相容性** | 支援原生 Node.js 與 Docker | 近期對個人免費新建 Docker Space 施加較多限制 | 需 CLI 工具或設定複雜 |
| **免費配額** | 每月 750 小時免費運行時間 | 免費 CPU 容器 (2 vCPU, 16GB) | 免費額度極少或需扣款點數 |
| **冷啟動機制** | 15 分鐘無連線自動休眠，新請求約 30~50 秒喚醒 | 48 小時休眠 | - |

Render 是目前個人開發者部署 Node.js + WebSocket 最穩定且完全零支出的最佳選擇。

---

## 快速 3 分鐘部署步驟 (GitHub + Render)

本機目前處於「Cloud-Ready」整備狀態（未登入個人 GitHub 或雲端帳號）。請依照以下步驟完成發佈：

### 步驟 1：將程式碼推送至你自己的 GitHub 儲存庫

1. 在 GitHub (https://github.com) 建立一個新的公開或私人儲存庫（例如 `werewolf-arena`）。
2. 在本地專案目錄執行：
   ```bash
   cd /Users/jeremy/gemini/werewolf-arena
   git add .
   git commit -m "feat: complete zero-cost cloud ready architecture"
   git branch -M main
   git remote add origin https://github.com/<你的GitHub帳號>/werewolf-arena.git
   git push -u origin main
   ```

### 步驟 2：登入 Render 並建立免費 Web Service

1. 進入 [Render 官網](https://render.com) 並透過 GitHub 帳號免費註冊/登入。
2. 點擊右上角 **New +** 按鈕，選擇 **Web Service**（或 **Blueprint**）。
   - **方式 A（使用 Blueprint 一鍵部署，推薦）**：
     - 選擇 **Blueprint**。
     - 連結你的 `werewolf-arena` 儲存庫。
     - Render 將會自動辨識根目錄的 `render.yaml`，確認方案為 **Free** 後點擊 **Apply**。
   - **方式 B（手動建立 Web Service）**：
     - 選擇 **Build and deploy from a Git repository** 並選擇該儲存庫。
     - **Name**: `werewolf-arena`（或自訂名稱）
     - **Region**: 選擇距離最近的地區（例如 `Singapore` 或 `Oregon`）
     - **Runtime**: `Node`
     - **Build Command**: `npm ci && npm run build`
     - **Start Command**: `npm start`
     - **Instance Type**: 選擇 **Free**（$0/month，512 MB RAM，0.1 CPU）
     - **Health Check Path**: `/api/health`
3. 點擊 **Create Web Service** 開始自動部署。

---

## 驗證部署是否成功

1. 等待約 2~3 分鐘，當 Render 部署日誌顯示 `[Werewolf Arena] Server listening on http://0.0.0.0:10000` 且狀態呈現綠色 `Live`。
2. 開啟 Render 提供的公開 HTTPS 網址（例如 `https://werewolf-arena.onrender.com`）。
3. 測試健康檢查端點：
   - 瀏覽器開啟 `https://<你的網址>/api/health`
   - 正確回傳範例：
     ```json
     {
       "ok": true,
       "status": "healthy",
       "uptimeSec": 42,
       "rooms": 0,
       "activeGames": 0,
       "tts": { "status": "ready", "provider": "edge-neural" },
       "aiMode": "builtin-zero-cost",
       "zeroCost": true
     }
     ```
4. 點擊「創建房間」，開啟無痕視窗或將網址分享給好友即可開始連線對局！

---

## 免費層冷啟動特性與連線強化注意事項

- **冷啟動 (Cold Start)**：Render 免費方案在 15 分鐘無網路流量進入時會自動進入休眠以節省資源。當第一位訪客載入網頁時，約需 30~50 秒喚醒容器。
- **客戶端重連機制**：`socketClient.ts` 內建自動退避與重試機制（`reconnectionAttempts: Infinity`, `timeout: 20000`），在伺服器冷啟動時前端介面會顯示「連線中」，容器啟動完畢後將自動建立 Socket.IO 連線並復原房間狀態，無需手動重新整理。

---

## 本地 Docker 測試（選用）

若需要在本機環境驗證 Docker 容器運作：
```bash
# 建置 Docker 映像檔
docker build -t werewolf-arena .

# 運行容器
docker run -d -p 3001:3001 --name werewolf-app werewolf-arena

# 檢查健康狀態
curl http://localhost:3001/api/health
```
