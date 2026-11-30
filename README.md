# 智途 VRP · 物流配送路径优化沙盘

[![Vue 3](https://img.shields.io/badge/Vue-3.5-42b883?logo=vuedotjs&logoColor=white)](https://vuejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-7-646cff?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06b6d4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![ECharts](https://img.shields.io/badge/ECharts-6-aa314d?logo=apacheecharts&logoColor=white)](https://echarts.apache.org/)
[![Vitest](https://img.shields.io/badge/Vitest-3-6e9f18?logo=vitest&logoColor=white)](https://vitest.dev/)

一款纯前端零后端依赖的 **带容量约束车辆路径规划（CVRP）交互式可视化沙盘**。内置高分屏 HTML5 Canvas 交互地图、Web Worker 后台并发求解引擎、**最近邻贪心（Nearest Neighbor）** 与 **平行 Clarke-Wright 节约里程法 + 单路径 2-Opt（Clarke-Wright + 2-Opt）** 双算法实时对比看板，支持桌面端调度台与移动端触控操作。

> **在线演示（Cloudflare Pages）**：[https://vrp-sandbox.pages.dev](https://vrp-sandbox.pages.dev)

---

## 界面实机预览

### 桌面端调度控制台（默认多聚类对比 & 载重超限告警）

| 桌面端默认双算法对比视图 | 载重收紧触发未分配节点红色告警 |
| :---: | :---: |
| ![桌面端默认对比视图](docs/screenshots/desktop-overview.png) | ![载重超限红色告警视图](docs/screenshots/desktop-overload-alert.png) |

### 移动端自适应视图（390px 宽屏：顶部固定画布 + 底部标签页）

<p align="center">
  <img src="docs/screenshots/mobile-view.png" alt="移动端自适应视图" width="340" />
</p>

---

## 核心功能清单

- **3 套内置城配预设 + 可复现随机路网生成**：覆盖「城市商超均匀配送（24 客户）」「郊区离散大单配送（18 客户）」「多聚类工业园区配送（36 客户）」以及 `15 ~ 50` 客户点 + 自定义随机种子（`Mulberry32`）生成器。
- **高分屏交互式 Canvas 画布（`0 ~ 1000` 逻辑坐标系）**：
  - 自动适配 `window.devicePixelRatio` 与容器尺寸，外置顶部图例/高亮条与底部比例尺，避免遮挡聚簇点位。
  - 同时兼容桌面鼠标与手机触控：点击空白新增客户点（默认需求 `1.5`）、拖拽移动仓库或客户节点、选中节点后在画布上方就地修改需求量或删除、支持 **20 步撤销 / 重做（`Ctrl+Z` / `Ctrl+Y`）** 与悬浮 Tooltip。
  - 支持「优化方案 / 基准方案 / 叠加对比」三种视图，以及基于 `requestAnimationFrame` 的货车沿路线巡航动画（支持倍速调节与暂停/重置）。
- **Web Worker 后台异步求解（150ms 防抖）**：无阻塞并发重算最近邻基线与优化方案，支持切换「**仅 CW** / **CW + 2-Opt** / **CW + 跨路径增强（Relocate + Swap）**」三档优化深度。
- **ECharts 量化看板与派车调度表**：4 张 KPI 降幅对比卡片、双轴柱状对比图、随当前视图联动的各车次装载/满载率柱状图（含限重标线，支持点击联动高亮路线）。
- **分类运力告警与数据导入导出**：单点超载（深红实线圈 + `!` 角标）与缺车/总运力不足（琥珀虚线圈）画布+侧栏双通道分类告警；支持带 **UTF-8 BOM** 的派车单 CSV 导出（Windows Excel 中文不乱码）及 JSON 算例导入导出。

---

## 算法原理

### 1. 成本与约束模型（CVRP）

在二维逻辑平面中给定 1 个配送中心（节点 $0$）与 $N$ 个客户点（需求量 $q_i$），在满足单车最大载重 $Q$ 与车队车辆上限 $K$ 的约束下，最小化总运输成本：

$$
\text{Cost}_{\text{route}} = C_{\text{fixed}} + C_{\text{km}} \cdot \sum_{(u,v) \in \text{route}} d(u, v) \cdot s
$$

其中 $C_{\text{fixed}}$ 为单车固定出车费，$C_{\text{km}}$ 为每公里运费，$s$ 为逻辑坐标到实际公里数的换算比例尺。

### 2. 平行 Clarke-Wright 节约里程法

初始假设每个客户由一辆专车单独往返配送；若将两条路径端点上的客户 $i$ 与 $j$ 合并到同一辆车顺路配送，可省去两段回仓边并新增直连边 $(i, j)$，其里程节约值为：

$$
S(i, j) = d(0, i) + d(0, j) - d(i, j)
$$

算法按 $S(i, j)$ 从大到小排序，在满足累计载重 $\sum q \le Q$ 的前提下平行合并路径端点，显著减少跨区绕行。

### 3. 单路径 2-Opt 局部搜索

对每条合并后的路径枚举不相邻边 $(v_{a-1}, v_a)$ 与 $(v_b, v_{b+1})$，当反转中间子路径 $[a, \dots, b]$ 使总距离严格缩短时执行交换，从而消除“8 字形”自交叉：

$$
d(v_{a-1}, v_b) + d(v_a, v_{b+1}) < d(v_{a-1}, v_a) + d(v_b, v_{b+1})
$$

### 4. 跨路径 1-0 Relocate + 1-1 Swap 局部搜索

在满足单车最大载重 $Q$ 约束下进一步突破单车划分边界，交替执行两类跨路径算子并复用 2-Opt 精修：

- **1-0 Relocate**：尝试将某辆车次中的单个客户迁移至另一辆车次的最佳插入位置；若能净降低总运费（包含腾空整车省下的固定出车费 $C_{\text{fixed}}$）或缩短总里程，则执行最优迁移。
- **1-1 Swap**：尝试交换两条不同车次间的各 1 个边界客户，寻找在不超载前提下使总配送里程严格缩短的最优交换。

---

## 指标口径与可行解说明

本沙盘在对比基准方案（Baseline）与优化方案（Optimized）时，引入了严格的**同口径校验机制**，避免部分解（Partial Solution）带来的误导性指标：

- **覆盖率优先**：所有方案均输出 `已服务客户数 / 总客户数` 及未分配客户明细，并按 `单点超载`（$d_i > Q$）与 `车数/总运力不足` 两类原因进行告警分流。
- **可比性条件**：设基准方案与优化方案的未分配客户集合分别为 $U_{\text{base}}$ 与 $U_{\text{opt}}$。仅当满足以下任一条件时，才计算里程与成本节省率：
  $$U_{\text{base}} = U_{\text{opt}} = \emptyset \quad \text{或} \quad U_{\text{base}} = U_{\text{opt}}$$
  当 $U_{\text{base}} \neq U_{\text{opt}}$ 时，两方案服务的客户子集不同，系统将禁用节省率计算并提示不可直接对比。
- **可复现实验**：支持自定义随机种子（Seed），确保相同参数下生成的随机客户点位与需求量完全一致。

---

## 实测降本对比（场景 3：多聚类工业园区配送）

测试条件：36 个厂区客户（分布在 4 大聚簇园区）、单车限重 `18`、可用车辆上限 `6` 辆、比例尺 `0.06 km/单位`、每公里运费 `¥5.0`、单车固定出车费 `¥220`。

| 核心评估指标 | 基准方案（最近邻贪心） | 优化方案（CW + 2-Opt） | 优化幅度 |
| :--- | :---: | :---: | :---: |
| **总配送里程** | `340.57 km` | `302.77 km` | **降低 11.1%（节省 37.80 km）** |
| **总配送成本** | `¥2582.9` | `¥2393.9` | **节省 7.3%（节省 ¥189.0）** |
| **派车数量** | `4 辆` | `4 辆` | 持平 |
| **平均满载率** | `92.6%` | `92.6%` | 持平 |

---

## 本地运行与构建

需要 **Node.js >= 20**：

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器
npm run dev

# 3. 运行 Vitest 单元测试（算法约束、画布换算与导入导出）
npm test

# 4. TypeScript 类型检查与生产打包
npm run build
```

---

## Cloudflare Pages 部署指南

本项目为纯静态前端应用（含内联打包的 Web Worker），可直接接入 Cloudflare Pages 零配置部署：

1. 将代码推送至 GitHub 仓库。
2. 登录 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** 并选择该仓库。
3. 在构建配置中填写：
   - **Framework preset**：`Vue`（或 `Vite`）
   - **Build command**：`npm run build`
   - **Build output directory**：`dist`
4. 点击 **Save and Deploy**，部署成功后即可通过分配的 `*.pages.dev` 域名（本项目已上线至 [https://vrp-sandbox.pages.dev](https://vrp-sandbox.pages.dev)）在线访问，后续推送至 `main` 分支将自动触发重新构建。

---

## 当前模型边界与 Roadmap

当前版本定位于**教学演示与路径优化算法沙盘**，采用平面欧氏距离乘比例尺估算里程，成本由“每公里运费 + 固定出车费”构成。后续向真实派车场景演进的规划如下：

- [ ] **真实路网矩阵**：支持导入外部道路里程矩阵与行驶时间矩阵（替代欧氏距离估算）。
- [ ] **时间窗约束（VRPTW）**：引入客户硬/软时间窗、装卸服务时长及迟到惩罚成本。
- [ ] **多车型与班次**：支持异构车队（不同载重、容积与费率）及司机工作时长/班次限制。
