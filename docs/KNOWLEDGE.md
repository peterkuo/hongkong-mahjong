# Hong Kong Mahjong (`hongkong-mahjong`) 專案知識庫

> 最後更新：2026-12-25｜所屬家族：麻將類遊戲第四款（對齊母版 `taiwan-mahjong`）｜跨同類經驗另見 `../webapp-kit/docs/KNOWLEDGE-MAHJONG.md`。

## 🎯 第一層：願景、憲法與真人原話（神聖不可動）

- **專案願景**：打造道地、高可讀、零伺服器、零外連 CDN、純休閒零賭博的免費香港／廣東 13 張麻將 Web App，完整覆蓋起糊／封頂番數、全銃／半銃、包自摸、十三么／九子連環例牌與 257-bit SRA 加密牌牆。
- **憲法依據**：完整條文見 `../webapp-kit/docs/MAHJONG-GAME-SPEC.md`（10 大強制項目＋6 道品質驗收）。
- **關鍵授權原話**：2026-12-25 使用者全權授權自主開工、通過 6 道品質驗收、完成本地 `git commit`，並嘗試 `gh` 建庫推送與啟用 GitHub Pages（若遇速率冷卻則保留本地 commit 並於 `docs/HANDOFF.md` 留一鍵補推指令）。

## 💡 第二層：給人看的技術真相與決策依據

- **2^番 全銃／半銃整數零誤差計分**：設 `basePts` 恆為 4 的倍數（4 / 8 / 16 / 32，預設 `8`），`tableScore = basePts * 2^cappedFan`；全銃制放銃者付 `tableScore`，半銃制放銃者付 `tableScore/2`、其餘兩家各付 `tableScore/4`，自摸每家付 `tableScore/2`（包自摸則由包牌者獨付 `3 * tableScore/2`），保證 100% 整數且絕對零和。
- **起糊番數與 AI 校準洞見**：在香港 `3 番起糊` 且 `2^fan` 計分下，過度加重做牌權重（如無腦追混一色）或過度早棄和，會讓 AI 慢到輸給純牌效 `L3`；實測採用「速度優先＋`L6` 2-ply 聽牌寬度搜尋＋溫和番數引導＋針對 3 副副露大牌警報才棄和」，即可在 128 局 Duplicate 校準下取得 `L6 vs 3×L3: +17.5 pts/hand`（靠低放銃與高番效率反超純狂吃 `L3`！）。
- **德文顯示名稱與目錄驗證**：`tools/directory-names.json` 會阻擋與專案 ID `hongkong-mahjong` 正規化後完全相等的字串，故德文統一使用 `Hongkong-Mahjong (13 Steine)`。

## ⭐ 第三層：核心決策與踩坑解法

1. **清么九／字一色／大四喜門清 `+1` 互斥修正**：原寫法 `if (isMenqing && !isKankanhu && !isNineGates)` 在清么九門清時誤排除了 `menqing`（`10` 而非 `11`）；改為追蹤 `kankanhuCounted` 布林旗標，僅在實際計入坎坎糊或九子連環時才免計門清（被 Gate 1 差分測試攔截修正）。
2. **純一色＋平糊＝8 番**：4 副全順子清一色依香港規則正確疊加 `qingyise (7) + pinghu (1) = 8` 番。
3. **Node `vm` 跨 realm 陣列斷言**：`test-mutation.mjs` 對 `vm.runInNewContext` 回傳的陣列須包 `Array.from(...)` 再呼叫 `assert.deepEqual`，避免 prototype mismatch 假警報。
4. **手機 13～14 張雙排 7+7 手牌**：`390×844` 下 14 張分兩排各 7 張，每張寬 `44px` 綽綽有餘且 0px 水平溢出。

## 📥 第四層：近期收件區（待壓縮）

- 2026-12-25：完成 v001 完整實作與 6 道品質驗收，並將 `createRepository` 速率冷卻狀態記錄於 `docs/HANDOFF.md`。

- 2026-12-30｜莊家為東，三骰只定開牆。正花依門風編號計番。依使用者選擇，本桌花糊預設關閉，無花牌時強制關閉。開啟後七花可選自摸三番或繼續打，八花採本桌八番。閒家起手七花須等本人首摸前，摸補、槓補及放棄後再補均保留續行位置。參考[香港麻雀總例的選用花糊](https://static1.squarespace.com/static/69fb2e71e03eda79b41ed536/t/6a735a3d189a197d3a88a1ff/1785944637696/HKMA_Rules_Bilingual_2026_MegaMahj.pdf#page=31)與[三骰開牆](https://www.redmahjong.com/hongkong-mahjong-rules.shtml)。
- 2026-12-30｜開局使用 deferDeal 保留未切牌牆。訪客和觀戰者沒有完整牌牆，開門前離房須取消本機計時並重開單人局。回歸測試見 tools/points.test.mjs 和 tools/test-e2e-edge.mjs。

- 2026-12-30｜開門箭頭用 opening.side 相對於 viewingSeat 計算，跨牆後的 firstSeat 僅供起牌提示。圈風和門風刻槓各一番，雙風兩番。明細依牌面列出本家正花。局況測例在 tools/test-e2e-edge.mjs。

- 2026-12-30｜以 phase === ended 決定暗槓是否亮牌。局中避免從 SVG 標籤、data-meld-type、紀錄、匯出與 AI 公開視圖提前得知他家牌種。核心保留真實牌供結算。測例用九萬暗槓、八萬明槓及七萬加槓，核對流局前後的牌面和匯出。 回歸測試見 tools/test-e2e-edge.mjs。

- 2026-12-30｜手機搶牌遮擋（共規提案 R272）。讓座位 3 起莊，seed / 首棄 UID 為 65 / 12，座位 0 等待搶牌。可額外將牌河填密做版面壓力測試。逐鈕以 elementFromPoint 檢查內側九點，再點按 吃與二次選組、碰、過。保留兩段出牌。牌河或風位可能在 DOM 有按鈕且無水平溢出時攔截觸控。

- 2026-12-30｜執行 `node tools/test-e2e-edge.mjs --rivers` 可重測密集牌河與搶牌觸控。用上方搶牌案例另填入每家最多 17 張棄牌測版面，檢查四區無捲動或裁切、單一開門標記、按鈕九點命中與吃與選組、碰、過。出牌以實體 UID 為準，點同牌面另一張必須只換選。縮放需重算中央區與兩側可用寬度，避免只隱藏捲軸而漏牌。

- 2026-12-30｜放大出牌被前一組副露蓋住。兩個提示平時都是 pointer-events: none，直接用 elementFromPoint 會略過兩者。用 `node tools/test-e2e-edge.mjs --rivers` 驗收，僅在檢查顯示順序時暫時讓兩者參與命中測試，結束立即還原。清除 activeCallout 時要一起清 freshMeldRef，避免舊牌組一直發亮。

- 2026-12-31｜用 `node tools/test-e2e-edge.mjs --wins` 驗證結算及攤牌。從實際結算資料讀取胡牌 UID，0 也是有效牌號，不用排序後的末張猜測。用 UID 精確移動自摸牌，放槍則補入贏家缺的那張，同一 UID 多人胡只顯示一個來源。舊牌譜無識別碼就不顯示放大牌。花糊標示實際花牌，包牌責任不作為放槍來源。
