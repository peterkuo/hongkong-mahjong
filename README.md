# Hong Kong Mahjong (`hongkong-mahjong`)

Free, ad-free, pure-HTML/SVG **Hong Kong & Cantonese 13-Tile Mahjong** web app (Mahjong Family #4, aligned with the `taiwan-mahjong` master template). Virtual chips only — zero real money, zero gambling, zero external CDNs.

## Features
- **Authentic Hong Kong 13-Tile Rules**: 144-tile (with flowers) or 136-tile (no flowers), wind rounds & seat winds, opening flower replacement from the dead wall, chow (next seat only), pong, ming/an/ka-kong (robbing the kong), and configurable draw streak.
- **Full HK Fan Scoring Table**: Configurable **0 / 1 / 3 fan minimum**, **8 / 10 / 13 fan cap**, **Full-shooter (全銃制) vs Half-shooter (半銃制)**, `flowerCountsForMinFan` toggle, **Bao Zimo (包自摸: 十二落抬 / 大三元 / 大四喜 / 清一色)**, **Multi-Ron vs head-bump**, and exponential `2^fan` zero-sum virtual chips.
  - Includes Chicken Hand (0), Common Hand / Pinghu (1), Concealed (1), Self-Draw (1), No Flower (1), Seat Flower (1), Flower Set (2), Eight Flowers (8), Dragons (1), Round/Seat Wind (1), All Triplets (3), Mixed One Suit (3), Mixed Terminals (4), Small 3 Dragons (5), Small 4 Winds (6), Pure One Suit (7), Big 3 Dragons (8), Four Concealed Triplets (8), All Honors (10), All Terminals (10), Nine Gates (10), Human Win (10), Big 4 Winds (13), Thirteen Orphans (13), Heavenly/Earthly Win (13), Last Tile / After Kong / Robbing the Kong (1).
- **Min-Fan-Aware Lv.1–6 AI + `◎ Eval`**: Strict information isolation, exact 13-tile Pareto shanten (+ Thirteen Orphans), ukeire, **projected fan**, 2-ply tenpai-width search (Lv.6), genbutsu/suji/kabe defense + open flush/dragon meld alarm.
- **4 Modes & Anti-Cheat P2P**: Solo vs AI, Pass & Play (anti-peek curtain), Online P2P (WebRTC / BroadcastChannel + up to 8 spectators) using **257-bit SRA Mental Poker** encryption over 136/144 tiles, and 8 curated HK puzzles.
- **Responsive Pure SVG & Offline HTML**: Desktop dual-pane (`1280×800`), mobile full-viewport 4-tab layout (`390×844`) with 2-row 7+7 hand & two-tap discard, 18 languages (incl. RTL `ar`), `#ioDialog` record export/paste restore, QR SVG share, and single-file `offline.html`.

## Install as App (PWA)
- **iPhone / iPad (Safari)**: Tap **Share** → **Add to Home Screen** → **Add**.
- **Android (Chrome)**: Open **⋮** menu → **Install** or **Add to Home screen**.

## Local Preview & Verification
```powershell
node tools/prepare-preview.mjs
node tools/preview.mjs
node --test tools/verify.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs --deals 32
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node tools/test-e2e-edge.mjs
```

## License
MIT License © 2026 TaiOne.
