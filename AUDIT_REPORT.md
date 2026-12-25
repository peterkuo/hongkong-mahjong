# AUDIT_REPORT — Hong Kong Mahjong (`hongkong-mahjong`) v001

- **日期**：2026-12-25（Asia/Taipei）
- **定位**：麻將類遊戲家族第四款（香港／廣東 13 張麻將，對齊首款母版 `taiwan-mahjong`，純休閒零賭博、純內嵌 SVG、零外部 CDN）
- **靜態檢查 (`stability-lint.mjs`)**：`0 error(s), 0 warn(s)`
- **Web App 規範驗證 (`tools/verify.mjs`)**：`16/16 PASS`（18 語系＋`zh-HK → zh-TW` 偵測、RTL `ar`、無重複 `id`、禁「重做」／「讓子」、離線單檔 `offline.html` 完整授權＋R042＋許願箱白名單、`sw.js`、`preview.mjs` 放行清單、GoatCounter 隔離、JS 語法）

## 6 道強制品質驗收結果

| Gate | 檢查項目 | 結果 | 關鍵數據 |
| --- | --- | --- | --- |
| **1. 獨立 Reference Model 差分測試** | `tools/test-differential.mjs` | **PASS** | `1229 checks`（1200 組隨機 14 張胡牌／突變非胡牌＋完整香港番型：雞糊／平糊／門清／自摸／無花／正花／一台花／八仙過海／花不計起糊／雙東三元／對對糊／混一色／花么九／小三元／清一色／大三元／坎坎糊／小四喜／字一色／清么九／九子連環／大四喜／十三么／天糊／地糊／人糊／海底／槓上開花／搶槓／全銃 vs 半銃／包自摸／截胡 vs 一炮多響／吃限下家），`0 mismatches` |
| **2. Property-Based 與視野隔離** | `tools/test-properties.mjs` | **PASS** | `60 games`（4445 steps，涵蓋 4 套預設 144/136 張），牌數 100% 雙射守恆、2^番 零和計分守恆、Undo/Forward 對稱 `11` 次、AI 視野零牌牆／暗牌外洩、終局鎖定、牌譜往返還原一致 |
| **3. AI L1–L6 複式校準＋做牌回歸** | `tools/calibrate-levels.mjs --deals 32` | **PASS** | 128 局四家輪換 Duplicate（經典 3 番起糊制）：`L3 vs 3×L1: +28.5 pts/hand (wins 36 vs 3)`、`L4 vs 3×L2: +7.3 pts/hand (wins 25 vs 50)`、`L6 vs 3×L3: +17.5 pts/hand (wins 20 vs 81)`、香港做牌／十三么／防守題庫 `8/8` 全解 |
| **4. 定向 Mutation Testing** | `tools/test-mutation.mjs` | **PASS** | `12/12 P0/P1 mutants KILLED (100%)`（優先權仲裁、multiRon/截胡、3 番起糊門檻、封頂限制、半銃分攤、包自摸、十三么、清一色番數、正花、吃限下家、Undo 還原、AI 牌牆隔離） |
| **5. Mental Poker SRA 與搶牌對抗** | `tools/test-crypto-p2p.mjs` | **PASS** | 144 張／136 張（13 張起手發牌 `14+13+13+13`）257-bit SRA 洗牌、頭端摸牌＋尾端補牌、局後驗牌通過、竄改密文／偽造金鑰／質數不符攔截、搶牌承諾綁定與隱私、觀戰零外洩、重放／亂序封包攔截、優先權仲裁 |
| **6. 雙視窗 E2E 與全按鈕活性** | `tools/test-e2e-edge.mjs` | **PASS** | 實機無頭 Edge CDP：`1280×800` 單頁雙欄 `0px` 溢位、`390×844` 雙排 14 張手牌（7+7）＋4 分頁 `0px` 溢位、QR `<svg>` `180×180` 可見、兩段式點選出牌、Undo/Forward、`#ioDialog` 匯出與貼上還原、核心對話框全按鈕活性、損毀 `localStorage` 容錯、`de`/`ar` 語系 `0px` 溢位、雙分頁 `BroadcastChannel` P2P 同步、`offline.html` `file://` 可玩、`0 console/pageerror` |

## 本輪驗收抓出並修復的實質問題
1. **`hkmj-core.js`**：清么九／字一色／大四喜於門前清時，原本誤因 `isKankanhu` 為真而排除了 `menqing (+1)`；已改以 `kankanhuCounted` 判斷，確保僅在實際計入坎坎糊或九子連環時才免計門清（由 Gate 1 攔截修正）。
2. **`hkmj-ai.js`**：初版 `L6` 在 3 番起糊下過度提高做牌與早棄和權重（`L6 vs 3×L3: -7.7 pts/hand`）；重構為「速度優先＋`L6` 2-ply 聽牌寬度精算＋溫和番數引導＋針對 3 副副露大牌警報棄和」後，128 局 Duplicate 校準翻轉為 **`+17.5 pts/hand`**。
3. **`tools/directory-names.json` / `locales.js`**：德文標題 `"Hongkong-Mahjong"` 與專案 ID 正規化相同遭 `verify.mjs` 攔截；已調整為 `"Hongkong-Mahjong (13 Steine)"`。
4. **`tools/test-mutation.mjs`**：修正 Node `vm` 跨 realm 陣列比對改用 `Array.from(...)` 通過 `deepStrictEqual`。
