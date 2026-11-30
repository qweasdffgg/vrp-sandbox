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

- **3 套内置城配预设 + 随机路网生成**：覆盖「城市商超均匀配送（24 客户）」「郊区离散大单配送（18 客户）」「多聚类工业园区配送（36 客户）」以及 `15 ~ 50` 客户点随机生成器。
- **高分屏交互式 Canvas 画布（`0 ~ 1000` 逻辑坐标系）**：
  - 自动适配 `window.devicePixelRatio` 与容器尺寸，保持 1:1 比例不畸变。
  - 同时兼容桌面鼠标与手机触控：点击空白新增客户点（默认需求 `1.5`）、拖拽移动仓库或客户节点、点击选中修改需求量或删除、悬浮展示节点/车次详情 Tooltip。
  - 支持「优化方案 / 基准方案 / 叠加对比」三种视图，以及基于 `requestAnimationFrame` 的货车沿路线巡航动画（支持倍速调节与暂停/重置）。
- **Web Worker 后台异步求解（150ms 防抖）**：拖拽节点或拖动参数滑块时无阻塞并发重算两套算法，自动丢弃过期请求。
- **ECharts 量化看板与派车调度表**：4 张 KPI 降幅对比卡片、双轴柱状对比图、各车次装载/满载率柱状图（含限重标线，支持点击联动高亮路线）。
- **业务边界告警与数据导入导出**：单点超载或车辆上限不足时自动将无法配送客户归入 `unassignedNodeIds` 并高亮红色虚线圈；支持带 **UTF-8 BOM** 的派车单 CSV 导出（Windows Excel 中文不乱码）及 JSON 算例导入导出。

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

### 可行解判定与 KPI 对比规则

在带容量约束的车辆路径问题（CVRP）中，调度方案的评估遵循**“先看覆盖率，再看成本”**的原则：

1. **未分配原因分类**
   - **单点超载（Overload）**：单个客户的需求量大于当前单车最大载重，属于硬约束冲突。解决方式为调高单车限重，或在实际业务中拆分订单。
   - **运力不足（Fleet Limit）**：单个客户未超载，但受限于最大可用车辆数或剩余装载空间，无法纳入当前车队。解决方式为增加可用车辆数或调高单车限重。

2. **同口径可比性校验**
   - 仅当基准方案与优化方案**均完成 100% 配送**，或**两方案未分配的客户集合完全一致**时，页面才会计算并展示「里程节省%」与「成本节省%」。
   - 若两方案均只完成了部分配送，且服务的客户对象不同，直接相减计算节省率会产生误导（例如漏掉偏远客户导致里程虚低）。此时系统会自动隐藏节省比例，并标注“部分配送、暂不可直接对比”。

3. **随机种子复现**
   - 随机场景采用确定性伪随机数生成器（PRNG）。在相同场景参数与相同随机种子（Seed）下，生成的客户坐标与需求分布 100% 一致，便于算例分享与实验复现。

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
