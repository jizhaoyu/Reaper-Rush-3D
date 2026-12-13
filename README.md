# Reaper Rush 3D

死神紧追不舍。沿着古堡的长廊加速，滑过低梁，借墙跃过断桥，在下一道机关落下前冲向终点。

**[下载 Windows 64 位最新版](https://github.com/jizhaoyu/Reaper-Rush-3D/releases/latest)**

在发布页的 Assets 中任选一个 EXE。想直接试玩可下载 `Portable` 免安装版，需要安装向导和桌面快捷方式可选 `Setup` 安装版。两个版本都可以独立运行，无需安装 Node.js。

![古堡起跑时的角色、赛道与三种可拾取道具](docs/images/reaper-rush.png)

游戏使用 Three.js 和 TypeScript 开发，可在支持 WebGL 2 的浏览器中运行，也可通过 Electron 启动 Windows 桌面版。游戏内和早期开发文档沿用中文名《狂奔费雷德》。

## 玩法

- **冒险闯关**　探索惊悚古堡、危险洞窟、高空尖塔和秘境试炼，共 50 关。每个世界可在选关页切换 3 种场景风貌。
- **无尽模式**　随着速度提升，挑战自己的最远距离。开启「精简布景」可以隐藏路旁摆件和环境粒子。
- **每日挑战**　用统一技能挑战当天的固定路线，重试时可以追赶自己的最佳成绩。
- **角色与道具**　在商店试穿 5 套皮肤，在「拾取图鉴」查看 12 种赛道道具的效果。救援弹簧能在坠坑时救你一次，驱魂铃能震退死神。

| 蔷薇庭院 | 地下菌林 | 星环圣殿 |
| --- | --- | --- |
| ![蔷薇庭院](public/scenery/rose-garden.webp) | ![地下菌林](public/scenery/mushroom-grotto.webp) | ![星环圣殿](public/scenery/astral-temple.webp) |

## 本地运行

开发验证使用 Node.js 24 和 npm。克隆后在项目目录运行以下命令。

```sh
git clone https://github.com/jizhaoyu/Reaper-Rush-3D.git
cd Reaper-Rush-3D
npm ci
npm run dev
```

打开终端显示的本地地址，默认是 [http://127.0.0.1:5176](http://127.0.0.1:5176)。首次游玩可从主菜单进入「操作训练」。

| 操作 | 键盘 |
| --- | --- |
| 左右移动 | A / D 或 ← / → |
| 跳跃 | W、空格或 ↑ |
| 滑铲 | S、Shift 或 ↓ |
| 使用随身道具 | Q / E 或 1 / 2 |
| 暂停或继续 | Esc 或 P |

## 构建与测试

| 命令 | 用途 |
| --- | --- |
| `npm test` | 运行 Vitest 测试 |
| `npm run build` | 检查 TypeScript 并生成 `dist/` |
| `npm run preview` | 在本地预览构建结果 |
| `npm run desktop` | 构建并启动 Windows 桌面版 |
| `npm run dist:win` | 在 `release/` 生成 Windows x64 安装版和免安装版 |

Windows 打包脚本默认使用 `D:\DevEnv\cache`。电脑没有 D 盘时，请先修改 [打包脚本](scripts/package-win.mjs) 中的两个缓存目录。浏览器开发和运行游戏所需的模型、贴图与场景预览均已放在 [public](public/) 中，无需安装 Blender。

[blender_assets](blender_assets/) 提供建模、绑定、动画和导出脚本，以及配套贴图和参考图。生成的 Blender 工作文件、渲染输出和旧模型备份保留在本地。
