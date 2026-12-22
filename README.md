# 沉没的街区 · 归航

**Tidal Archive**　计算机图形学课程项目 · Three.js · WebGL 2

潮水退了，钟楼的台阶还埋在泥里。外礁有一艘满载乘客的红帆船，船上的人正等着岸边的三盏灯。你可以沿着钟楼、引水拱廊和海图馆清理街巷，读完三份档案，最后到码头看船靠岸。

![归航夜景，红帆船驶向亮灯的港镇](docs/homecoming/harbor.jpg)

[操作指南](docs/玩法说明.md) · [图形学实现](docs/技术说明.md) · [验证记录](docs/验证记录.md) · [参考项目](#参考项目)

## 离线运行

1. 在仓库页选择 **Code → Download ZIP**，将压缩包解压到本地。
2. 用支持 WebGL 2 且启用硬件加速的 Edge 或 Chrome 打开根目录的 **`index.html`**。Windows 也可以双击 `打开作品.cmd`。
3. 首次运行需等待着色器编译。看到港镇后选择以下任一入口。直接体验无需 Node.js、网络或本地服务器。

| 入口 | 体验内容 | 建议操作 |
| --- | --- | --- |
| **开始清理** | 自由冲洗、清铲、筑堤和排水 | 在一片积水旁筑堤，再铲出缺口，观察水流怎样改变 |
| **观看归航** | 82 秒可交互放映 | 拖至 00:38，点“固定机位”，旋转视角检查拱廊背后的余泥 |
| **水与玻璃** | 26 秒实时材质特写 | 在 00:13 观察同一扇窗从白天过渡到夜晚，再看船尾泡沫逐渐散开 |

> **进度仅保存在当前页面。** 退出归航放映会恢复进入前的清理状态，刷新或关闭页面会丢失进度。画面卡顿时，可在“工具与画质”里开启省电模式。

## 实机画面与交互

### 引水拱廊的清理过程

| 退潮后 · 初始地表 | 放映第 38 秒 · 清理进度 62.9% |
| :---: | :---: |
| ![淤泥覆盖拱门和路灯底座](docs/homecoming/mud.jpg) | ![同一机位下露出地砖与拱门的街道](docs/homecoming/arcade.jpg) |

拱门前的石板已经露出来了，整区却只清了六成多。进度按全区有效格点的清除比例取平均，房屋背后的余泥也计入结果。页面向下取整显示 **62%**。在同一时刻按 `B` 切换清理前后，按 `M` 查看等值线和剖面。

![归航放映第 38 秒，固定机位检查泥厚等值线和东西剖面](docs/homecoming/inspection.jpg)

### 水面与玻璃

| 船尾波纹与泡沫 | 靠岸时的灯影 |
| :---: | :---: |
| ![俯视红帆船两侧的 V 形尾流](docs/homecoming/wake.jpg) | ![帆船靠近码头，灯影随波面变化](docs/homecoming/arrival.jpg) |
| **日间 · 窗面反射海平线** | **夜间 · 窗帘与室内灯光** |
| ![同一扇拱窗的日间环境反射](docs/homecoming/day.jpg) | ![同一扇拱窗夜间透出的灯罩和窗帘](docs/homecoming/night.jpg) |

海面大浪改变网格高度，细波扰动法线，让相邻位置反射到不同方向。船体沿预设曲线靠岸，船头与船尾采样同一组长波来估计俯仰。玻璃根据观察角度混合反射与透射，窗帘、灯和后墙的采样深度不同，移动镜头时会产生视差。

## 操作与完成条件

| 模式 | 按键或操作 | 功能 |
| --- | --- | --- |
| 手动 | `0`、左键拖动、右键拖动、滚轮 | 进入观察模式，旋转、平移、缩放。用工具时可按住 `Alt` 临时旋转 |
| 手动 | `1` 冲洗、`2` 清铲 | 按住左键拖动。冲洗会加水，清铲直接移除泥层 |
| 手动 | `3` 筑堤、`4` 抽水 | 抬高地面改变流向，或降低积水深度 |
| 手动 | `Ctrl + Z`、`H` | 撤销上一步、打开说明 |
| 手动与归航放映 | `M`、空格 | 切换泥厚显示、暂停或继续 |
| 归航放映 | `B`、固定机位 | 对照初始地表，或脱离预设镜头自由观察 |
| 放映与特写 | `←` / `→`、`Esc` | 逐秒查看、退出 |

选中右侧街区后，也可点 **连续清理此区**。程序先冲洗最厚的泥，再抽走最深的积水。全区进度达到 **97%** 且平均水深不超过 **0.10** 后，点 **收尾并完成此区**，系统清除余泥与积水并锁定地面。读完最后一份档案，红帆船就会向码头驶来。

## 核心实现

| 模块 | 实现要点 |
| --- | --- |
| [街区建模](src/town.js) | 用轮廓挤出构造五个拱洞。窗框、栏杆等重复构件按几何体和材质分组，用 `InstancedMesh` 批量绘制 |
| [交互](src/main.js) · [积水与泥层](src/hydrology.js) | 在 113 × 113 网格上以 1/30 秒为步长，按上下左右的水面正高差分配流量 |
| [场景同步](src/world.js) · [地表剖面](src/section.js) | CPU 更新泥面顶点和法线。固定铺装与泥层分开绘制，颜色与阴影共用泥层裁剪条件 |
| [水面](src/water.js) · [港口](src/harbor.js) | 镜像相机提供离屏反射，街面积水另用屏幕空间追踪。尾流在船体坐标中生成 |
| [玻璃](src/glazing.js) · [材质镜头](src/details.js) | 近处共面窗户共享反射图，其余窗面采样环境贴图。不同深度的室内层产生视差 |
| [回放采样](src/reel.js) · [放映控制](src/stage.js) | 单独求解一条清理路线，记录 233 帧网格状态并线性插值。状态数组约 17.0 MiB，暂停后仍能转动相机 |
| [声音](src/chimes.js) | 用多组频率与衰减包络合成钟声 |

场景和档案均为虚构。放映使用独立演示路线，不重演玩家的鼠标轨迹。清淤模型直接移除冲走的泥沙，未模拟下游沉积。船舶尾流为视觉近似，未求解船体与流场的双向作用。

## 本地开发与测试

使用 Node.js 18 或更新版本。在仓库根目录执行以下命令，首次安装需要网络或本地依赖缓存。

```sh
npm ci
npm test
npm run build
```

- 修改 [src/](src/) 中的 JavaScript 或 [web/](web/) 中的模板与样式。`web/index.html` 是构建模板。
- [构建脚本](scripts/build.cjs) 通过 esbuild 生成 `app.js`，再把脚本与样式内嵌到根目录 `index.html`。重新构建后打开该文件即可查看修改。
- [8 项自动测试](tests/) 覆盖清理约束、快照恢复、章节衔接、时间轴往返和材质特写机位。可按[验证记录](docs/验证记录.md)复查浏览器交互。

## 参考项目

以下 Three.js 官方示例用于技术对照。在线示例随官网更新，源码链接固定至与本项目一致的 **r180**。

| 在线 Demo | 技术主题 | 与本项目的联系 | r180 |
| --- | --- | --- | --- |
| [Ocean](https://threejs.org/examples/webgl_shaders_ocean.html) | 海面与天空 | 观察太阳位置对海面亮带的影响。归航版还在船体坐标中计算尾流，按深度筛选倒影。 | [源码](https://github.com/mrdoob/three.js/blob/r180/examples/webgl_shaders_ocean.html) |
| [GPGPU Water](https://threejs.org/examples/webgl_gpgpu_water.html) | 交互水面 | 对照鼠标扰动引起的水面变化。归航版在 CPU 上按四邻域分配积水，另用纹理将状态送至 GPU。 | [源码](https://github.com/mrdoob/three.js/blob/r180/examples/webgl_gpgpu_water.html) |
| [Physical Transmission](https://threejs.org/examples/webgl_materials_physical_transmission.html) | 材质透射 | 比较透射和厚度对透明材质的影响。归航版为窗面编写着色器，并按不同深度采样窗帘和灯。 | [源码](https://github.com/mrdoob/three.js/blob/r180/examples/webgl_materials_physical_transmission.html) |
| [Instancing Performance](https://threejs.org/examples/webgl_instancing_performance.html) | 实例化绘制 | 比较相同几何体的不同绘制方式。归航版按几何体和材质分组，复用窗框、栏杆等构件。 | [源码](https://github.com/mrdoob/three.js/blob/r180/examples/webgl_instancing_performance.html) |

项目使用 Three.js 0.180.0 及随库提供的 OrbitControls、Sky、GTAOPass、RoundedBoxGeometry 等组件。详见 [Three.js 文档](https://threejs.org/docs/) 与 [第三方许可](THIRD_PARTY_NOTICES.md)。

## 团队分工

- **王若楠**（202400130016）负责程序化建模、清理与积水算法、实时渲染及交互集成。
- **张馨月**（202400130152）负责功能验收、画面复核、问题记录、汇报编排与现场演示准备。

编程、测试、实机录制与汇报整理使用了 AI 辅助工具。[归航版实机画面](docs/homecoming/)与[原版汇报材料](docs/沉没的街区_项目汇报.pdf)分别保留，当前操作以本页为准。
