# 《狂奔费雷德》分步实施计划 (Implementation Plan)

基于已确认设计规范 [running-fred-design.md](../specs/running-fred-design.md)，按 **6 个里程碑阶段** 增量落地，每个阶段均有明确的交付物与实测验证门禁。

---

## Phase 1：工程脚手架与 Electron 桌面基础设施

- **目标**：搭建干净的 TypeScript + Vite + Three.js + Vitest + Electron 项目框架，验证 C 盘零污染缓存配置与 `tsc` / `vitest` / `vite build` 基础链路。
- **关键文件**：
  - `package.json`、`tsconfig.json`、`vite.config.ts`、`vitest.config.ts`、`.gitignore`、`.npmrc`
  - `electron/main.cjs`、`electron/preload.cjs`
  - `scripts/package-win.mjs`、`scripts/gen-icon.mjs`、`scripts/start.bat`
  - `index.html`、`src/style.css`、`src/main.ts`（最小启动壳）
- **验证门禁**：依赖安装成功、`npm run build` 零报错、`gen-icon.mjs` 生成桌面图标。

---

## Phase 2：Blender 5.3 MCP 3D 资产建模、动画烘焙与 GLB 导出

- **目标**：优先通过 **Blender MCP（`execute_blender_code` + `look`）** 操控本机 Blender 5.3 逐件制作精细卡通 3D 资产、做多视角与动作帧条视觉验收并导出 `public/models/*.glb`（同时保存可复现 `.py` 脚本与 `.blend` 工程）。
  > 前置提醒：动工进入本阶段时需确保本机 Blender 已打开并开启 MCP 插件连接；若未连接则先提示你开启，或经确认后用无头 `blender.exe --background --python` 执行同套脚本并渲染质检图验收。
- **资产批次**：
  1. `blender_assets/common.py`：兼容中文界面的 Principled BSDF 材质工具与 glTF 导出 helper。
  2. `blender_assets/build_fred.py` -> `public/models/fred.glb`：费雷德角色主体（大头橘毛呆毛、创可贴、白 T 蓝裤）+ 独立可拆部位 + 4 套附加皮肤挂件（海盗/忍者/朋克/骑士）+ 骨骼与 9 段动画（`Idle/Run/Jump/DoubleJump/Slide/WallRunL/WallRunR/Glide/Stumble`）；`look` 检查四视图与奔跑/滑铲/墙跑帧条。
  3. `blender_assets/build_grimmy.py` -> `public/models/grimmy.glb`：紫黑破烂斗篷骷髅死神与金属大镰刀 + `ChaseFloat` / `ScytheSlash` 动画；`look` 检查轮廓与挥镰帧条。
  4. `blender_assets/build_props.py` -> `skully.glb`、`sawblade.glb`、`mace.glb`、`beartrap.glb`、`glider.glb`；`look` 合影视觉验收。
- **验证门禁**：7 个 `.glb` 导出非空、文件体量合理（总计 < 4MB）、质检图轮廓/材质/动画经视觉确认无穿模或朝向错误。

---

## Phase 3：核心游戏引擎、物理状态机与单元测试 (TDD)

- **目标**：先搭建完全脱离 DOM/WebGL 的纯逻辑内核并用 Vitest 全覆盖测试，确保跑酷手感、碰撞公平性与经济存档零 Bug。
- **关键文件**：
  - `src/core/types.ts`、`constants.ts`、`eventBus.ts`、`storage.ts`、`gameLoop.ts`
  - `src/player/inputController.ts`、`parkourPhysics.ts`
  - `src/world/levelBlueprints.ts`、`trackGenerator.ts`（含 `validateSegmentReachability`）
  - `src/entities/grimmyChaser.ts`
  - `tests/parkourPhysics.test.ts`、`trackReachability.test.ts`、`grimmyAndDeath.test.ts`、`economyStorage.test.ts`
- **验证门禁**：`npm run test` 所有单元测试 100% 通过。

---

## Phase 4：Three.js 3D 渲染管线、三世界场景、机关与双尺度惨死演出

- **目标**：接入 Phase 2 导出的全部 `.glb` 资产，构建三大世界视觉氛围、全部致命机关动画、死神追击表现与 5 类惨死布娃娃/粒子系统。
- **关键文件**：
  - `src/assets/modelLoader.ts`（含程序化降级兜底）、`textures.ts`
  - `src/player/fredAvatar.ts`（`AnimationMixer` 丝滑过渡、5 套皮肤挂件显隐与材质切换、肢体实时世界变换采样）
  - `src/world/worldThemes.ts`、`trapFactory.ts`、`collectibles.ts`
  - `src/entities/deathSystem.ts`（慢动作 + 镜头环绕特写 + 分部位刚体碰撞反弹 + 卡通红墨 / 温和积木星星粒子双模式）
  - `src/audio/soundEngine.ts`（三世界差异化节奏合成 BGM + 完整动作/机关/惨死音效）
- **验证门禁**：`tsc --noEmit` 与 `vite build` 零警告错误，浏览器开发态验证 3 个世界均可流畅奔跑、切换皮肤与触发惨死/温和模式。

---

## Phase 5：卡通哥特 UI、3D 实时换装商店与总编排整合

- **目标**：完成全部交互界面与流畅游戏循环体验，确保打开即爽玩。
- **关键文件**：
  - `src/ui/deathQuotes.ts`、`hudController.ts`、`menuController.ts`
  - `src/game/RunningFredGame.ts`、`src/main.ts`、`index.html`、`src/style.css`
- **功能清单**：
  - 主菜单 3D 实时展示台（费雷德待机抖腿 + 死神背景压迫感 + 一键换肤旋转预览）
  - 冒险模式选关面板（3 世界 × 5 关、星级与解锁状态展示）+ 无尽模式 3 世界入口
  - 商店面板（6 项技能 Lv0~Lv3 升级 + 5 套皮肤购买/装备）
  - 局内精简 HUD（距离、速度、银/金骷髅币、护盾/弹簧充能、死神迫近条、温和模式快捷开关 `G`、静音开关 `M`）
  - 结算页（死因喜剧标语、本局骷髅币结算、`R/Space` 极速重开、返回商店/选关）

---

## Phase 6：全链路测试、实机截图验收与 Windows 桌面打包

- **目标**：严格按事实核验底线执行全套验证与 Windows 桌面端封装。
- **验证步骤**：
  1. 运行 `npm run test` 与 `npm run build` 确认全绿；
  2. 运行 Electron 自动化冒烟测试（`--fred-smoke --fred-shot=...`），检查 WebGL2、7 个 `.glb` 加载、零 console error、FPS 及捕获实机运行截图；
  3. 视觉审查主菜单 3D 展示台、三大世界实机画面、商店换装与温和/暗黑切换，修复发现的任何视觉或交互瑕疵；
  4. 运行 `npm run dist:win` 生成 Windows x64 NSIS 安装包并验证可运行产物存在且无误。
