# 專案交接 (`hongkong-mahjong`)

## 目標與使用情境
獨立靜態 Web App「香港／廣東麻將 (`hongkong-mahjong`)」，為麻將類遊戲家族第四款（對齊母版 `taiwan-mahjong`）。完整支援香港／廣東 13 張麻將規則（0/1/3 番起糊、8/10/13 番封頂、全銃／半銃、包自摸、十三么／九子連環例牌）、純內嵌 SVG 牌面、桌機單頁雙欄、手機 `390×844` 滿版牌桌搭底部 4 分頁、Mental Poker SRA 加密牌牆與純休閒零賭博定性。

## 使用者已確認的偏好、專案例外及原因
- 使用者全權授權自主開工、通過 6 道品質驗收、完成本地 `git commit`，並嘗試 `gh` 建庫推送與啟用 GitHub Pages（若遇 GitHub 建庫速率冷卻則保留本地 commit 並於本檔留一鍵補推指令）。
- 專案例外：`offline.html` 保留 R042 `moreAppsLink`（`https://peterkuo.github.io/webApps/`）與意見許願箱連結（`https://peterkuo.github.io/webApps/feedback/?app=hongkong-mahjong...`）；`p2p-net.js` 僅於連網版載入。

## 檔案分工、資料保存、版本與快取機制
- `mahjong-tiles.js`：標準 144 張 `uid: 0..143` 編碼＋純 SVG 牌面（附角落索引開關，複用母版）
- `mental-poker.js`：257-bit SRA 加密牌牆（複用母版已修正之 `plan.publicStock[cursor]` 索引）
- `p2p-net.js`：零 CDN WebRTC / BroadcastChannel P2P 通道（前綴 `taione-hkmj-`，排除於 `offline.html`）
- `hkmj-core.js`：完整香港／廣東 13 張規則引擎、完整番數互斥表、全銃／半銃 2^番 計分、包自摸（十二落抬／大三元／大四喜／清一色）、8 題香港做牌／十三么／防守題庫、`HONGKONG-MAHJONG-RECORD v1`
- `hkmj-ai.js`：視野隔離 `makePublicView`、13 張 Pareto 向聽＋十三么向聽、進張、預計番數、2-ply 聽牌寬度搜尋、起糊番數感知、現物／筋牌／壁牌＋清混一色／雙龍包牌警報、L1–L6 AI 與 `◎ 評估`
- `app.js` / `style.css` / `index.html` / `locales.js`：18 語系（含 `zh-HK → zh-TW` 與 RTL `ar`）、4 套護眼桌布、兩段式點選防誤觸、手機雙排 7+7 手牌
- 本機儲存鍵：`hongkong-mahjong:state:v1`（`schemaVersion: 1`，單／多人戰績分離）
- 版號：`v001`（`version.js`）
- `sw.js` 離線快取所有本機資源（不含 `history/`）

## 單檔離線版產生與驗收、授權和素材來源
- `node tools/offline.mjs` 產生 `offline.html`（內嵌完整 MIT 授權與離線腳本，排除 `site.js`、`download.js`、`versions.js`、`p2p-net.js`）。
- 全站 SVG 牌面與 `icons/app-{180,192,512}.png`（翡翠綠＋紅圓心港風圖騰）皆由純程式碼產生，MIT License © 2026 TaiOne。

## 本機預覽、測試、建置及發布指令
```powershell
node tools/prepare-preview.mjs
node tools/preview.mjs
node ..\webapp-kit\tools\stability-lint.mjs hongkong-mahjong
node --test tools/verify.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs --deals 32
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node tools/test-e2e-edge.mjs
```

## GitHub 儲存庫、分支、Pages 來源、正式網址（待冷卻結束後一鍵補推）
- 狀態：**本地 `git init -b main` 與首次 commit 已完成；因 `webapp-kit/tools/gh-throttle.mjs` 顯示 `createRepository` 速率冷卻至 `2026-12-25T14:09:07Z`（台灣時間 22:09，源自先前 `iching-coins` secondary rate limit），遵守共用節流機制，暫緩建倉並保留本地 commit。**
- 預計儲存庫：`https://github.com/peterkuo/hongkong-mahjong`（`public`）
- 預計正式網址：`https://peterkuo.github.io/hongkong-mahjong/`
- **一鍵補推指令**（待 `2026-12-25T14:09:07Z` 後於 `C:\projects\webApp\hongkong-mahjong` 執行）：
```powershell
Set-Location C:\projects\webApp\hongkong-mahjong
node ..\webapp-kit\tools\gh-throttle.mjs status
gh repo create peterkuo/hongkong-mahjong --public --source=. --remote=origin --push
gh api -X POST repos/peterkuo/hongkong-mahjong/pages -f source[branch]=main -f source[path]=/
gh api -X PUT repos/peterkuo/hongkong-mahjong/pages -f https_enforced=true
node ..\webapp-kit\tools\publish-app.mjs hongkong-mahjong --publish --queue
```

## 已測項目與結果、實機待測項目
- 已測並全數通過：`stability-lint`（0 error / 0 warn）、`verify.mjs`（16/16）、6 道品質驗收全數 PASS（詳見 [AUDIT_REPORT.md](../AUDIT_REPORT.md)）。
- 實機待測項目：iPhone Safari / Android Chrome 真機加入主畫面、雙指縮放與長局舒適度、跨網路真實 WebRTC 連線（PeerJS 雲端信令）。

## 已知限制與下一步
- 線上 P2P 跨裝置目前依賴 PeerJS 免費公共信令伺服器（WebRTC DataChannel 本身零伺服器）；離線版停用線上對戰。
- 冷卻結束後執行上方一鍵補推指令，確認 Pages 上線 `200 OK` 並投遞 `webApps` 公開清單。

## 補推與公開上架紀錄（2026-12-26）
- **GitHub 儲存庫**：[peterkuo/hongkong-mahjong](https://github.com/peterkuo/hongkong-mahjong)（public，`main`）
- **正式網址 / Pages**：[https://peterkuo.github.io/hongkong-mahjong/](https://peterkuo.github.io/hongkong-mahjong/)（`main` / `/` 已啟用）
- **交付版本**：`v001`（程式提交 `7fc545354d8171a59802627a144e6b62a29c9b1b`，純交接紀錄不升版）
- **公開目錄佇列**：已投遞進 `webapp-kit` `directory-queue`，待全批補推完成後合批同步至 `webApps`。

## 七點式靜態審查與 1,000 局壓測驗收（2026-12-26）
- **修復項目（6 項局部 Diff，未整檔重寫）**：
  1. **P2P 客端禁改空牌牆快照與補齊 `action_self`（`#12`）**：`app.js` 客端改以 `sendTo(hostPeerId)` 送出 `action_discard`/`action_claim`/`action_self` 並以 `p2pActionPending` 防連點，停用客端本機開新局。
  2. **單一真相 `sanitizeStateForPlayer`（`#8`）**：移至 `hkmj-core.js` 並同步歸零 `seed`、清空 `wall`/`undoStack`/`redoStack`/`processedReqIds`、修正根層 `lastDrawnUid` 遮罩誤植、過濾 `log` 他家 `draw.uid`、遮蔽他家 `pendingClaims`/`claimDeclarations` 及暗槓 `uids`。
  3. **P2P 亂序與單席重同步（`#9`）**：`app.js` 增 `syncSeq`、限定客端僅收房主 `sync_state` 且禁跑動作、房主拒絕動作時回送單席 Snapshot Resync；`p2p-net.js` 擋 `NaN`/`Infinity` 的 `seq`。
  4. **核心引擎冪等與宣告驗證（`#2/#3/#9`）**：`hkmj-core.js` 新增純 JSON `seq`/`controllerEpoch`/`processedReqIds`（並納入 `restoreSnapshot` 與 `exportRecordText`/`importRecordText`），`submitClaimDeclaration` 攔截重複宣告與非法偽造宣告。
  5. **吃／碰後禁誤報自摸（`#1/#5`）**：`getSelfActions`/`applySelfAction` 僅於 `lastDrawnUid` 存在於手牌時開放自摸。
  6. **集中式 `cleanup()` 與 `controllerEpoch`（`#3/#10`）**：`app.js` 新增 `cleanup()`（含 `beforeunload`）並在 `onPeerJoin`/`onPeerLeave` 遞增 `controllerEpoch`、取消舊 AI 計時器；`p2p-net.js` `close()` 清空 `seenMsgIds`/`lastSeqByPeer`/拒絕關閉計時器。
- **驗證結果**：
  - `node tools/state-test.mjs`：`PASS: [hongkong-mahjong] 1000 games, 0 errors`
  - `node tools/offline.mjs`：已重建離線單檔
  - `node --test tools/verify.mjs`：16/16 PASS
  - `node ..\webapp-kit\tools\stability-lint.mjs`：0 error(s), 0 warn(s)
  - `test-properties.mjs`（60 games / 4467 steps）、`test-mutation.mjs`（12/12 KILLED）、`test-crypto-p2p.mjs`、`test-differential.mjs`（1229 checks / 0 mismatches）、`test-e2e-edge.mjs`（桌機／手機 0px、4 分頁 P2P 隱私、離線 `file://`、0 errors）全數 PASS
- `[KNOWN_BUGS_CANDIDATE]` [資訊隔離漏濾日誌與種子] `sanitizeStateForPlayer` 若只遮蔽他家 `hand` 與清空 `wall`，卻遺漏 `seed`、根層 `lastDrawnUid`、`log` 他家摸牌 `uid` 或他家 `pendingClaims`/`claimDeclarations`，仍可還原牌序或偷窺暗牌 -> 出口層須採單一真相過濾函式同步歸零 `seed`、清空非自身 `lastDrawnUid`／`pendingClaims`／`claimDeclarations`／暗槓 `uids` 並剝離 `log` 中他家暗牌事件。

## 產品評審團 Top 3 與關鍵 Bug 修繕（`v002`，2026-12-26）
- **修繕項目**（依 `docs/REVIEW.md`，未更動 `hkmj-core.js` 與 `hkmj-ai.js` 核心演算法）：
  1. **結算 Review 死胡同閉環**：新增 `resultDismissed` 狀態避免重繪時強行蓋回結算框，於 `.hand-actions` 動態切換 `#nextHandInlineBtn`（下一局，延續莊家／連莊／分數與 P2P SRA）與 `#reopenResultBtn`（查看結算）。
  2. **重開鈕二次確認（R099）與 Undo 防重複加分**：牌局進行中點擊 `#newRoundBtn` / `#mNewBtn` 需於 2.8 秒內二次確認（紅底警示＋Top Layer Toast）；改以每局唯一 `currentRoundKey` 搭配 `committedRoundKeys` 去重，杜絕胡牌後 Undo 重胡灌水累計總分。
  3. **P2P 連線保護與 `#modeDialog` 假控件清理**：延續既修之 `isHumanSeat` 遠端座位隔離與 Host 廣播，補齊 P2P 下一局 `useCrypto` 旗標、誠實修正 `#p2pLobbyBox` 文案、在 `#modeDialog` 依模式切換動態隱藏／鎖定無效座位下拉並將進階細則收進 `<details>`，且防止在 P2P 房內誤按 `#applyModeBtn` 洗掉房間（切回單機時正確釋放 transport）。
  4. **手機首屏與視覺焦點／傳播升級（R100）**：將 `.mobile-quick-bar` 移出牌河與手牌夾層改置牌桌頂部、手機 `.act-btn`/`.tab-btn` 提升至 `44px` 熱區、主動作 `#discardBtn` 套用單一翡翠松綠強調色、桌角 `1m` 改白話（`牌號` / `1m ID`）、題庫答對補上解題理由與 `#puzzleNextBtn`（下一題）、結算分享窗新增精簡戰報卡片與 `#shareCopySummaryBtn`（複製戰報）；18 語系同步補齊。
- **驗證結果（`v002`）**：
  - `node tools/offline.mjs`：已重建離線單檔
  - `node --test tools/verify.mjs`：16/16 PASS
  - `node ..\webapp-kit\tools\stability-lint.mjs hongkong-mahjong`：0 error(s), 0 warn(s)
  - `node ..\webapp-kit\tools\stability-smoke.mjs hongkong-mahjong`：5/5 gates PASS
  - `node tools/test-e2e-edge.mjs`：桌機 `1280×800` / 手機 `390×844` 均 0px 溢出、P2P 4 分頁隱私、離線 `file://`、0 errors PASS
  - `node tools/test-crypto-p2p.mjs`：PASS

## 版面與互動規範對齊（2026-12-27）
- **對齊項目**（依最新修訂 `POKER-GAME-SPEC.md` / `MAHJONG-GAME-SPEC.md`，未更動 `version.js`、`hkmj-core.js`、`hkmj-ai.js`）：
  1. **桌機 `>= 960px` 左側 100% 全滿屏大牌桌**：採 CSS Grid ＋ `.workspace { display: contents }` 將 `.topbar` 收進右側欄（`308px–344px`）最上方（零重複 DOM `id`、不影響手機頂列）；修正 `@media (min-width: 960px)` 覆寫順序後，左側牌桌自適應放大牌面（`1280×800` 下手牌寬 `58px`、牌河 `29×39px`、副露 `23×31px`，0px 溢出）。
  2. **四家門風方位一致標示（18 語系）**：新增 `seatEast` / `seatSouth` / `seatWest` / `seatNorth` / `seatYou` 全 18 語系翻譯（並將 `zh-TW`/`zh-CN` 的 `north` 由「對家」統一為「北家」）；`seatDisplayName()` 改依實際門風 `(seat - dealerSeat + 4) % 4` 輸出並明確標示自身（如「東家（你）」/`East (You)`），同步覆蓋牌桌座位、計分板、牌譜紀錄、結算明細、模式設定與傳玩防偷窺遮罩，修正先前座位名稱與風位徽章不一致問題。
  3. **按鈕活性與消滅偽按鈕**：將評估面板右上角 `#evalStatusTag` 由 `<span>` 改為可點擊切換之 `<button aria-pressed>`；將 `#modeBadge` 改為 `<button>` 開啟 `#modeDialog`；並於 `.mj-svg` / `.risk-dot` 加上 `pointer-events: none` 確保點擊命中牌按鈕。
  4. **結算彈窗 `×` 關閉鍵**：於 `#roundResult .result-card` 右上角（支援 RTL `inset-inline-end`）新增 `#resultCloseBtn`，可先關閉結算覆蓋層檢視桌面殘餘牌面，再透過 `#reopenResultBtn` 或 `#nextHandInlineBtn` 接續。
- **驗證結果**：
  - `node tools/offline.mjs`：已重建離線單檔
  - `node --test tools/verify.mjs`：16/16 PASS
  - `node C:\projects\webApp\webapp-kit\tools\stability-lint.mjs C:\projects\webApp\hongkong-mahjong`：0 error(s), 0 warn(s)
  - `node tools/test-e2e-edge.mjs`：PASS（桌機 `1280×800` 左側全高牌桌、`tileW=58px`、topbar 收進右欄、0px 溢出；手機 `390×844` 0px 溢出；四家方位與計分／結算一致；`#evalStatusTag` `<button>` 可點切換；`#resultCloseBtn` `×` 可關閉；`de`/`ar` RTL、4 分頁 P2P 隱私、`offline.html` `file://`、0 console error；並修復 `finally` 內 `process.exit(0)` 吞掉例外之問題）

## Wave 2 規範對齊（`v006`，2026-12-27）
- 對齊 `MAHJONG-GAME-SPEC.md` 與 `taiwan-mahjong` `v006` 母版金絲雀（未更動 `hkmj-core.js` / `hkmj-ai.js`）：
  1. **`R163` 綠氈校準護眼主題**：於「？」外觀偏好新增背景與功能區護眼配色（6 組色票＋自訂 `<input type="color">`，相對亮度自動推導對比度 ≥ 7:1 文字），獨立於桌布／索引／節奏、即時生效、持久化至 `hongkong-mahjong:state:v1`、18 語系完整；深色模式下 34 張記牌矩陣、評估表、`.status-pill.on`、`.tai-tag.bao`、`.result-crypto` 與 `.app-toast` 全面 token 化，牌面 SVG 維持高對比象牙卡面。
  2. **P2P 連線大廳收斂至 `☰ 模式`**：單機首屏維持純淨無連線按鈕，`#p2pLobbyBox` 補「連線大廳」標題與 `#p2pInviteBtn` 一鍵邀請 / QR 按鈕，保留完整 SRA 加密洗牌與逐席隔離；移除 `#modeDialog` 重複外觀區塊（R141），將 `<select id="language">` 移入「？」外觀偏好消除 `header-language-select` 警告。
  3. **共通規範細節**：`[hidden] !important` 限縮 `@media screen`（R105）、`#appToast` 預設 `display: none` 錨定頂部安全區、`.room-input` 補 `flex-shrink: 0; max-width: 100%`、`.text-input`/`.share-url` 補 `min-width: 0`、升版 `v006` 並重建 `offline.html`；`test-e2e-edge.mjs` 補 CDP `setDownloadBehavior: deny`（R115）與連線大廳／R163 斷言。
- **驗證結果（`v006`）**：`stability-lint`（0 error / 0 warn）、`verify.mjs`（16/16）、`test-differential.mjs`（1229 checks / 0 mismatches）、`test-properties.mjs`（60 games / 4467 steps）、`test-crypto-p2p.mjs`、`test-mutation.mjs`（12/12 KILLED）、`state-test.mjs`（1000 games / 0 errors）、`stability-smoke`（8/8 gates）、`test-e2e-edge.mjs`（0px / errors=0）全數 PASS。

## v007 回歸檢查

自訂港麻底分並即時試算全銃、半銃與自摸。底分以 4 點為單位，保留整數分攤。風局依莊位顯示，連莊不進位。開房與牌譜保留本桌分值。新增連線抽位定莊、擲骰切牆、按墩發牌及牌譜紀錄。

## v008 回歸檢查

單人新場由四家等機率抽莊。新場和續局分流，連莊、輪莊、牌譜與指定題目依原局面。驗收需涵蓋玩家及 AI 起莊，固定手牌測試另載指定牌譜。

## 2026-12-29 · wave1 HONGKONG-MAHJONG-P1-001

單人前進至歷史末端才交回既有 scheduleAiIfNeeded 判斷下一手。保留中途回看，不改叫牌、出牌、棋力、同機或連線規則。 Chrome 桌機及手機尺寸離線檔、專案測試 16 項通過，靜態檢查無新增錯誤或警告。v009 僅本機預覽，未提交、未發布。

## 2026-12-29 · wave5 HONGKONG-MAHJONG-P2-001

已修正「難度校準未達專案設定條件」。Chrome 本機與離線版回測及專案驗證 16 項通過，靜態檢查無新增項目。v009 僅本機預覽，未提交、未發布。

## T5 靜態回測 · v009

已處理 clipboard-missing-execcommand、css-grid-unbounded-single-col、i18n-undefined-key、moreapps-id-nonstandard。Chrome 網頁與離線版、專案測試 16 項及 strict 通過。沿用本機候選，未提交、未發布。

## 2026-12-30 · v009 擲骰開局

- 沿用本機候選版，未提交、未發布，Actions 維持暫停。莊家為東，三骰只定開牆。正花依門風編號計番。依使用者選擇，本桌花糊預設關閉，無花牌時強制關閉。開啟後七花可選自摸三番或繼續打，八花採本桌八番。閒家起手七花須等本人首摸前，摸補、槓補及放棄後再補均保留續行位置。
- 真人手動擲，AI 自動。連線房主核對該手與指定座位。擲骰前不發手牌，略過動畫只影響自己的畫面。單機可直接略過。牌譜保留骰點與開門位置，舊牌譜不重擲。
- 已重建 offline.html。tools/verify.mjs 和 tools/points.test.mjs 通過，stability-lint 零錯誤與警告。Chrome 1280×800、390×844、離線單檔、同機四人加觀戰、觀戰者開局前離房後恢復單機牌牆均通過。另跑 tools/flower-win.test.mjs，六例通過。牌譜保留花糊選擇。舊分享碼預設關閉。未測實體手機與跨裝置 WebRTC。
- 參考[香港麻雀總例的選用花糊](https://static1.squarespace.com/static/69fb2e71e03eda79b41ed536/t/6a735a3d189a197d3a88a1ff/1785944637696/HKMA_Rules_Bilingual_2026_MegaMahj.pdf#page=31)與[三骰開牆](https://www.redmahjong.com/hongkong-mahjong-rules.shtml)。
- 六道驗收通過，AI 強度測試每組輪換 128 手，牌題 8/8。另跑 tools/state-test.mjs，1,000 局零錯誤。

## 2026-12-30 · v009 牌桌局況

- 圈風和門風刻槓各一番，雙風兩番。明細依牌面列出本家正花。牌桌常駐開門方位與加番提示，點整列可查明細。舊譜無骰點則開門未知。矮橫向視窗手牌改為單列。
- 本機候選，未提交或發布，Actions 維持暫停。已重建離線檔。六道驗收、stability-lint、桌機與手機尺寸、離線版、同瀏覽器四人加觀戰通過。未測實體手機或跨裝置 WebRTC。

## 2026-12-30 · v009 暗槓驗牌

- 牌桌與動作提示一律蓋住暗槓四張，紀錄只寫暗槓。胡牌或流局後，桌面與驗牌畫面都亮四張，紀錄可顯示牌名。明槓及加槓照常公開。有暗槓時到本手結束前暫停匯出完整牌譜，仍可匯入。另修正他家與觀戰快照的暗槓牌種及紀錄遮蔽。
- 本次授權提交 v009 至 main 並發布至 https://peterkuo.github.io/hongkong-mahjong/ ，封存 v008，Actions 維持暫停。桌機、手機尺寸、離線版與同瀏覽器四人加觀戰通過。未測實體手機或跨裝置 WebRTC。

## 2026-12-30 · v010 手機搶牌

- 真人回報小螢幕的搶牌按鈕被牌遮擋。限制牌河繪製範圍、獨立保留動作列與至少 44px 觸控區；短螢幕搶牌時暫收次要操作，短橫向手牌分區顯示。未改牌例、AI 或搶牌仲裁。
- 已重建離線檔。本機 Chrome 觸控模擬驗證吃與二次選組、碰、過，核對副露、輪到自己和兩段出牌。網頁 320×568、360×640、375×667、390×844、568×320、844×390、1280×800；離線檔 360×640、844×390。未測實體手機及跨機連線。本次授權提交 v010 至 main 並發布至 https://peterkuo.github.io/hongkong-mahjong/ ，封存 v009。自訂 Actions 維持暫停。

## 2026-12-30 · v011 精簡牌桌

- 左上角改用「東風二」等短標籤，點按可看詳情。「開門」跟隨實際開門座位，舊牌譜缺開門資訊時不推算。移除獨立打出按鈕，同張手牌點兩次出牌，改點另一張只換選。保留可選花糊的操作。
- 四家牌河共用自適應牌寬，短橫向分開牌河與手牌。手機搶牌時將放大牌置於中央，載入牌譜清除前局提示。未變更玩法、計分或 AI。
- 已重建 offline.html。六道驗收、單元測試與密集牌河測試通過。Chrome 模擬手機直橫向及桌面，含 320×568、568×320、1280×720，也測試離線檔及同機五分頁連線。未測實體手機或跨機連線。本次授權提交 v011 至 main 並發布至 https://peterkuo.github.io/hongkong-mahjong/ ，封存 v010。自訂 Actions 維持暫停。

## 2026-12-30 · v012 最新出牌置頂

- 出牌時收起前一次副露的放大提示及發光效果，保留已副露的牌組。放大出牌和牌河最新未被取走的牌均優先於副露提示，搶牌按鈕仍能操作。未改玩法及計分。
- 重建離線檔。驗收涵蓋 Chrome 模擬觸控，吃（兩種選組）和碰後立即點同張牌兩次，檢查牌面九點、舊提示、實際副露及按鈕。未測實體手機。本次授權提交 v012 至 main 並發布至 https://peterkuo.github.io/hongkong-mahjong/ ，封存 v011。自訂 Actions 維持暫停。

## 2026-12-31 · v013 結算顯示胡牌與來源

- 結算上方放大實際胡牌，區分自摸、放槍、搶槓及一炮多響。攤牌時把該張牌移到手牌末端加金框，紀錄同步補牌名與來源。花糊標示實際花牌，包牌責任不作為放槍來源。
- 已重建離線單檔，靜態檢查、單元測試與 --wins 測試通過。Chrome 模擬網頁 1280×800、390×844、320×568 和離線版 390×844。使用合成結算牌譜驗證顯示，未測實體手機。一般瀏覽器回歸測試通過，未修改計分或牌例。本次授權提交 v013 至 main 並發布至 https://peterkuo.github.io/hongkong-mahjong/ ，封存 v012。自訂 Actions 維持暫停。
