# 第三方组件声明

## 7paws

- 项目：https://github.com/7wdn/7paws
- 用途：提供 3D 桌面小猫渲染与动画，用作本项目悬浮球形态的桌宠形象。
- 使用文件：`src/renderer/public/vendor/7paws.js`、`src/renderer/public/vendor/three.min.js`
- 许可：MIT License
- 版权：Copyright (c) 2026 7wdn
- 许可证副本：`src/renderer/public/vendor/7paws.LICENSE.txt`

本项目保留了原作者的版权声明与 MIT 许可文本，符合其开源协议要求。

本项目对 `7paws.js` 做了少量本地适配：增加 `paused` 选项（展开待办卡片时暂停渲染以降低卡顿），补充 `getCoat`、`setShape` 两个 API 供设置界面读取内置花色与调节体型比例，放宽视线跟随斜率以避免屏幕远端过早饱和，按键盘配列宽度调整相机 FOV 让 98/104 配列的小鼠标保持可见，并新增 `setPointerTarget` 以在渲染循环中平滑插值视线；其余渲染与动画逻辑保持原样。

## uiohook-napi

- 项目：https://github.com/SnosMe/uiohook-napi
- 用途：系统级全局键盘监听，实现软件未聚焦时桌宠仍能跟随按键。
- 使用方式：`src/main/global-input.ts` 延迟加载原生插件，捕获 keydown/keyup 后通过 IPC 转发给桌宠渲染进程。
- 许可：MIT License（Copyright (c) 2020 Alexander Drozdov）
- 说明：该包内置的 `libuiohook` C 源码来自 https://github.com/kwhat/libuiohook （LGPL-3.0）。本项目以预编译 `.node` 形式动态加载，并已通过 `asarUnpack` 保持为可独立替换的文件；如需重新链接库版本，可按上述地址获取源码。

## xlsx (SheetJS)

- 项目：https://github.com/SheetJS/sheetjs
- 用途：读取 Excel 课表/排班表，并在导入前展开合并单元格。
- 许可：Apache-2.0
