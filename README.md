# Werewolf Arena｜10人凹嗚狼人殺

一款向台灣《娛樂百分百》凹嗚狼人殺致敬的全端 **10 人制暗黑奇幻狼人殺網頁遊戲**，結合即時線上多人連線（Socket.IO）、單人 10 席 AI 邏輯推演（10 種獨立 AI 性格 + 信念推理引擎）、3D 塔羅翻牌揭示、四大經典／進階 10 人板子與細部規則模組自訂。

---

## 核心特色

- **嚴格 10 人制與四大經典板子**：所有板子嚴格校驗最終場上 10 席進場，無重複唯一神職。
- **單人 AI 對戰 × 線上多人同桌混編**：
  - 支援 **1 名真人 + 9 名高智商性格 AI** 一鍵開局，也可建立 **6 位數房間代碼** 邀請好友同桌，真人未滿 10 人時可自動或手動由 AI 補滿 10 席。
  - 內建斷線重連憑證（`sessionStorage` + `reconnectToken`），斷線逾寬限期後自動由 AI 接管，重連後無縫取回控制權。
  - 出局後支援 **加速觀戰模式**，快速觀看剩餘玩家邏輯對決與終局復盤。
- **自主思考 AI 玩家與四層資訊隔離（零固定人設）**：
  - 徹底移除固定人格標籤與固定話術模板，每位 AI 皆透過四層嚴格隔離上下文（公開狀態 / 個人私密 / 狼隊密語 / 專屬 `AIMemory` 記憶庫）自主盤點發言矛盾、投票站邊與夜死線索。
  - 支援動態修正觀點（記錄 `beliefShifts` 並於發言中自然解釋為何改變判斷）、依局勢決定發言模式與長短，絕不偷看未授權底牌。
- **暗黑哥德奇幻視覺、主持人全程語音與 AI 語音發言系統**：
  - **事件驅動主持人播報引擎（`HostNarrationEngine`）**：全程以專屬主持人聲線語音引導天黑閉眼、依板子與存活角色動態睜眼行動（絕不播報不存在或被盜賊埋掉的角色）、天亮死訊、警長競選、逐位換麥、投票與終局結果，並透過獨立語音佇列與遊戲狀態機鎖步同步。
  - **AI 真人語音發言同步**：整合四層 TTS 語音架構（Edge 神經語音 10 種中性聲線 → 選用 OpenAI TTS → 離線 macOS 原生語音 → 瀏覽器 `SpeechSynthesis` 退化），AI 思考、同步字幕、頭像發光波形進度條、暫停／繼續／重聽／跳過發言皆與狀態機精準同步。
- **完整復盤與歷史戰績**：
  - 終局結算揭曉 10 席真實底牌、MVP 評分、盜賊埋牌真相、警徽流向、完整票型與逐日大事記，並自動寫入本地戰績檔案供隨時回顧。

---

## 四大 10 人板子介紹

| 板子 | 名稱 | 難度 | 陣容配置（最終 10 人） | 核心亮點 |
| :--- | :--- | :---: | :--- | :--- |
| **Board A** | **經典預女獵守** | ★★☆☆☆ 新手入門 | 3 狼人 vs 預言家・女巫・獵人・守衛 + 3 平民 | 標準 10 人屠邊平衡局，專注純粹驗人、救毒、護衛與盤邏輯 |
| **Board B** | **凹嗚警長盜賊局** | ★★★☆☆ 經典進階 | **12 牌池抽 10**：黑狼王・2 狼人・預言家・女巫・獵人・傻瓜・4 平民・盜賊 | 完整還原凹嗚 10 人警長盜賊局，開局盜賊二選一埋底牌 + 首日警長競選 |
| **Board C** | **白狼王特色局** | ★★★★☆ 高階博弈 | 白狼王・2 狼人 vs 預言家・女巫・獵人・守衛 + 3 平民 | 白狼王白天／警上隨時主動自爆強行帶神並直接入夜，壓迫感十足 |
| **Board D** | **進階混合局・騎士魅影** | ★★★★★ 極限燒腦 | 狼美人・黑狼王・1 狼人 vs 預言家・女巫・騎士・守衛 + 3 平民 | 狼美人魅惑殉情 + 黑狼王出局帶人 + 騎士白天翻牌一劍決鬥 |

### 關鍵角色與進階規則說明

- **盜賊 12→10 機制（Board B）**：
  - 發牌器自 12 張牌池中保證將「盜賊」發給其中 1 席，其餘 9 席各發 1 張，剩餘 2 張底牌**保證不同時出現 2 張狼牌**。
  - 首夜前盜賊檢視 2 張底牌並二選一進場，另一張埋入牌底（本局不登場）；預設啟用「見狼必選狼」，確保場上恆為 3 狼 7 好人、共 10 席且零重複唯一神職。
- **黑狼王 vs 白狼王區別**：
  - **黑狼王（Board B / D）**：屬於被動出局技能——被白天投票放逐或夜間狼刀／開槍出局時可翻牌帶走一名存活玩家；**被女巫毒殺、騎士決鬥斬殺或白狼王帶走時無法發動**，亦不可主動自爆帶人。
  - **白狼王（Board C）**：屬於主動自爆技能——於警上發言、警上 PK 發言或白天發言期間，可主動翻牌自爆並指定帶走一名存活玩家，**立刻終止該天流程進入黑夜**（預設被帶走者無遺言且無法觸發獵人開槍）；若被正常投票放逐則無法觸發帶人。
- **騎士（Board D）**：
  - 整局限一次，於白天發言階段主動翻牌指定一名存活玩家決鬥：若目標為狼人陣營，該狼人立即出局並直接跳過投票進入黑夜；若目標為好人陣營，騎士立即以死謝罪出局、白天流程繼續。
- **狼美人（Board D）**：
  - 每晚於狼刀後選擇魅惑一名其他存活玩家（不可連續兩晚魅惑同一人）。只要狼美人出局（無論放逐、毒殺、開槍或決鬥），當下被魅惑的玩家將立即殉情出局。
- **傻瓜（Board B）**：
  - 白天投票放逐獲得最高票時，自動翻牌亮出傻瓜身分並**免疫放逐**，後續失去投票權但仍可正常發言，且持續計入存活神職（屠神條件下狼隊仍需於夜間擊殺或毒殺）。
- **警長系統（1.5 票權重）**：
  - 首日天亮進入警長競選（無人上警或全體上警皆導致警徽流失；單人上警直接當選；平票進入警上 PK，二度平票警徽流失）。
  - 警上發言期間候選人可隨時「退水」退出競選。
  - 警長於白天放逐投票擁有 **1.5 票權重** 與歸票發言位（尾置位）；警長出局時可選擇將警徽移交給存活玩家或撕毀警徽。
- **可自訂規則模組**：
  - 於「板子選擇大廳」與「多人等待室」皆可依需求微調：警長開關、屠邊／屠城勝利條件、見狼必選狼、女巫首夜自救／全程自救／不可自救、女巫同夜雙藥、同守同救奶穿、守衛連守、狼人空刀等細部規則。

---

## 本地啟動與部署

### 環境需求
- Node.js `v20+`（建議 `v22`）與 `npm`

### 1. 安裝依賴

```bash
npm install
```

### 2. 開發模式（前後端熱重載）

同時啟動 Express + Socket.IO 後端（預設 `http://localhost:3001`）與 Vite 前端開發伺服器（預設 `http://localhost:5173`，已設定 `/api` 與 `/socket.io` 代理）：

```bash
npm run dev
```

啟動後於瀏覽器開啟：`http://localhost:5173`

### 3. 正式建置與單埠啟動

建置前端靜態資源至 `dist/`，並由 Express 伺服器於單一埠口（預設 `3001`）同時提供靜態頁面、REST API 與 Socket.IO 連線：

```bash
npm run build
npm start
```

啟動後於瀏覽器開啟：`http://localhost:3001`

### 4. 執行自動化測試

```bash
npm test
```

### 線上多人連線說明

1. **建立房間**：於主畫面點擊「線上多人連線」，設定房間名稱、公開／私人權限、10 人板子、AI 自動補位與思考節奏後建立房間。
2. **邀請好友**：在等待室點擊上方 **6 位數房間代碼** 複製並分享給好友；公開房間也會即時出現在大廳列表中。
3. **加入與準備**：好友輸入 6 位房間代碼或於大廳列表加入，點擊「準備就緒」；房主可針對空位手動增減 AI 或啟用「開局自動 AI 補滿 10 席」。
4. **區網 / 外網部署**：支援直接部署於任何 Node.js 主機或反向代理（Nginx / Render / Fly.io / Railway），確保代理層開啟 WebSocket Upgrade 轉發 `/socket.io` 即可多人跨裝置同桌遊玩。

---

## 環境變數配置

可複製 `.env.example` 建立 `.env` 進行選用配置（**所有外部金鑰皆為選填，不設定即可完整離線運作**）：

```bash
cp .env.example .env
```

| 變數名稱 | 必填 | 預設值 | 說明 |
| :--- | :---: | :--- | :--- |
| `PORT` | 否 | `3001` | 後端 Express + Socket.IO 監聽埠口 |
| `GEMINI_API_KEY` | 否 | *(空)* | 選用。填入 Google Gemini API Key 後，AI 發言將自動透過 Gemini 潤飾為更自然的台灣凹嗚狼人殺口語風格（4 秒逾時保護）；**未設定或請求失敗時無縫回退至內建離線邏輯推理對話引擎** |
| `GEMINI_MODEL` | 否 | `gemini-2.0-flash` | 選用。搭配 `GEMINI_API_KEY` 使用的 Gemini 模型名稱 |
| `TTS_PROVIDER` | 否 | *(自動)* | 選用。設為 `openai` 且提供 `OPENAI_API_KEY` 時優先使用 OpenAI `tts-1`；否則自動使用內建 Edge 神經語音／macOS 原生／瀏覽器語音 |
| `OPENAI_API_KEY` | 否 | *(空)* | 選用。搭配 `TTS_PROVIDER=openai` 啟用雲端 OpenAI TTS 語音合成 |
| `SUPABASE_URL` | 否 | *(空)* | 選用。預留供雲端部署時串接 Supabase PostgreSQL 持久化擴充 |
| `SUPABASE_ANON_KEY` | 否 | *(空)* | 選用。搭配 `SUPABASE_URL` 使用的公開金鑰 |

> **戰績儲存說明**：開箱即用內建本地 JSON 戰績儲存（`data/match-history.json`，由 `server/rooms/MatchStore.ts` 管理，保留最近 200 場對局紀錄並透過 `GET /api/history` 提供查詢），無需額外架設資料庫即可完整保存歷史復盤。

---

## 系統架構總覽

```text
werewolf-arena/
├── shared/                        # 前後端共用單一真相來源 (Single Source of Truth)
│   ├── types.ts                   # 角色、階段、規則模組、ClientGameState、AIView 與 Socket 事件型別
│   ├── roles.ts                   # 12 個角色定義、陣營分類與玩法心法
│   └── boards.ts                  # 4 大 10 人板子配置與 12→10 盜賊牌池校驗
├── server/
│   ├── index.ts                   # Express REST API + Socket.IO 閘道 + 正式環境 dist/ 靜態託管
│   ├── engine/                    # 決定論式伺服器狀態機與規則引擎
│   │   ├── GameEngine.ts          # 完整 26 階段流程狀態機、投票／技能／遺言／警徽管線與超時防卡死
│   │   ├── BoardValidator.ts      # 10 席發牌校驗與盜賊無雙狼底牌保證
│   │   ├── NightResolver.ts       # 狼刀、守衛、女巫解藥／毒藥、同守同救奶穿、預言家與狼美人結算
│   │   ├── RoleEngine.ts          # 陣營判定與獵人／黑狼王／女巫自救／守衛／狼美人合法性檢查
│   │   ├── SheriffEngine.ts       # 警長報名判定與警下計票
│   │   ├── VotingResolver.ts      # 白天放逐計票（含警長 1.5 票權重與平票判定）
│   │   ├── VictoryEngine.ts       # 屠邊 / 屠城勝負判定
│   │   └── StateProjector.ts      # 依 playerId / seat 進行嚴格資訊隔離投影 (ClientGameState / AIView)
│   ├── host/                      # 事件驅動主持人語音播報引擎（依板子與活躍角色動態引導）
│   │   └── HostNarrationEngine.ts # 19 種主持事件、板子/盜賊適配、可擴充角色播報註冊表
│   ├── ai/                        # 獨立自主思考 AI 系統（無固定人設、四層權限隔離）
│   │   ├── AIController.ts        # 遊戲層級 AI 決策與記憶協調器
│   │   ├── AIMemory.ts            # 每位 AI 專屬記憶庫（假設、觀點修正軌跡、發言與投票歷史）
│   │   ├── AIContextBuilder.ts    # 四層隔離上下文建構器（Public / PlayerPrivate / TeamPrivate / Memory）
│   │   ├── AutonomousReasoner.ts  # 10 步驟自主局勢推理引擎與動態發言策略規劃
│   │   ├── AutonomousStrategy.ts  # 夜間行動、警長、投票與特殊技能局勢決策
│   │   ├── AutonomousDialogueEngine.ts # 依局勢與記憶生成非模板化長短發言 + 選用 Gemini 潤飾
│   │   └── aiNames.ts             # 純玩家暱稱庫（無任何性格參數）
│   └── rooms/                     # 多人房間與對局生命週期管理
│       ├── RoomManager.ts         # 6 碼房間建立／加入／重連／AI 席位切換／房主移交
│       ├── GameSessionManager.ts  # 綁定 GameEngine、AI 排程、階段倒數計時器與斷線 AI 接管
│       └── MatchStore.ts          # 本地 JSON 戰績儲存 (data/match-history.json)
├── src/                           # React 18 + Vite + TailwindCSS + Framer Motion 前端
│   ├── App.tsx                    # 視圖路由、Socket 事件監聽、自動重連與彈窗協作
│   ├── services/socketClient.ts   # 型別安全的 Socket.IO 客戶端封裝與 REST API 呼叫
│   ├── audio/soundEngine.ts       # Web Audio API 程序化暗黑音效合成器
│   ├── utils/gameLabels.ts        # 繁體中文階段標籤、死因說明、規則模組說明與快捷話術
│   └── components/                # 大廳、板子選擇、角色圖鑑、等待室、圓桌對局、行動列、側欄與結算復盤
└── tests/                         # Vitest 單元與整合測試（板子、夜間、警長投票、全流程 AI 局、AI 隔離與多人 Socket）
```

### API 與即時事件介面

- **REST Endpoints**：
  - `GET /api/health` — 伺服器健康狀態、線上房間數與進行中對局數
  - `GET /api/boards` — 取得 4 大 10 人板子完整設定
  - `GET /api/rooms` — 取得公開大廳房間列表
  - `GET /api/history` — 取得最近 30 場歷史戰績與復盤摘要
  - `GET /api/tts/status` — 查詢 TTS 引擎狀態、10 種 AI 聲線與 4 種主持人聲線清單
  - `GET /api/tts/:speechId` — 串流快取的語音音檔
  - `POST /api/tts/preview` — 於設定頁即時試聽指定 AI 聲線
  - `POST /api/tts/host-preview` — 於設定頁即時試聽指定主持人聲線
- **Socket.IO 即時事件**：
  - 房間控制：`room:create`、`room:join`、`room:reconnect`、`room:leave`、`room:dissolve`、`room:ready`、`room:updateSettings`、`room:toggleAISeat`、`room:startGame`、`room:restartGame`、`room:setFastWatch`、`room:setAISpeed`、`room:setHostVoice`
  - 對局操作：`game:thiefPick`、`game:nightAction`、`game:wolfChat`、`game:sheriffSignup`、`game:sheriffWithdraw`、`game:speak`、`game:endSpeech`、`game:vote`、`game:deathSkill`、`game:whiteWolfDestruct`、`game:knightDuel`
  - 語音狀態同步：`game:hostNarrationComplete`、`game:hostNarrationSkip`、`game:speechComplete`、`game:speechSkip`、`game:speechPause`
  - 伺服器推送：`room:updated`、`room:dissolved`、`game:state`、`game:phaseBanner`、`game:error`
