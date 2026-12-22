# 隔空射門

用 iPad 鏡頭玩的足球射門遊戲。把 iPad 立起來，退後 2–3 公尺，真的踢一腳，球就會飛出去。

**開始玩：** https://timemap26-sudo.github.io/soccer_live/

## 怎麼玩

1. 用 Safari 開啟網址，按「開啟相機，用腳踢」，允許使用相機。
2. iPad 直立放好，退到頭和腳都入鏡，站穩等倒數。
3. 看到「踢！」就踢空氣。**清空腳邊，不要踢真的球。**

| 你的動作 | 球的反應 |
| --- | --- |
| 腳往左或往右踢 | 射門方向 |
| 腳抬得多高 | 射門高度 |
| 踢得多快 | 球速 |
| 比賽結束後雙手高舉一秒 | 再來一場 |

- **PK 大戰**：5 球對決守門員，分新手、職業、傳奇。
- **60 秒打靶**：連續命中，分數最多乘 4，後段靶子會移動。
- 沒有相機也能玩：選「用手指滑動玩」。

太難觸發或太容易誤觸時，在相機設定畫面調整「踢球感應」。

## 隱私

身體追蹤在裝置上執行，影像不會上傳，也不會儲存。

## 開發

純靜態網頁，不需要建置。

```bash
python3 -m http.server 8000
```

```bash
node --test
```

| 檔案 | 內容 |
| --- | --- |
| `js/kick.js` | 從身體關節點判斷踢球動作 |
| `js/physics.js` | 球的飛行、門框、守門員 |
| `js/pose.js` | 相機與 MediaPipe 姿勢偵測 |
| `js/scene.js` | Three.js 球場 |
| `js/main.js` | 畫面流程、計分、輸入 |

網址加 `?cpu` 可以改用 CPU 做姿勢偵測，加 `?debug` 會開放 `window.__airkick`。

網站由 `gh-pages` 分支發布。

第三方元件：[Three.js](https://threejs.org)（MIT）、[MediaPipe](https://github.com/google-ai-edge/mediapipe)（Apache 2.0），都放在 `vendor/`。
