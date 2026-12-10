# 饭桶北大

## 本地质量检查

```bash
npm run typecheck
npm run lint
npm test
npm audit
```

类型检查分别覆盖浏览器应用及 Cloudflare Worker／D1 模板，避免两种运行环境的全局类型相互冲突；ESLint 同时检查 `build/` 中的源码。`work/` 中的本地备份和部署快照、`dist/` 等生成文件不参与检查。Worker 类型依赖与当前 Wrangler 的 workerd 版本配套；升级 Wrangler 时应一并核对类型版本。

安全修复对间接依赖 `fflate` 和 `@esbuild-kit/core-utils` 的 `esbuild` 使用了锁定覆盖；更新上游依赖后应复查覆盖是否仍然必要，并验证迁移生成工具。

以上命令在本地运行，不连接或修改线上转盘和笔记。`npm test` 会重新构建本地 `dist/`；生产服务器仍禁止执行构建，发布流程见 [预构建发布规则](deploy/README.md)。

## 简约改版（2026-12-08，本地未发布）

视觉集中在 `app/refresh.css`（最后加载，复用原有颜色变量）。原则：不用线条和边框分组，只用留白、浅底和很轻的阴影；标题统一用无衬线字体；一种强调色；状态颜色与地图图例一致。

- 顶栏一行：logo · 查食堂 / 吃什么 / 转盘 · 时间入口。电脑上顶栏吸顶；手机上三个功能移到底部导航，在“查食堂”上再点一次会回到顶部并聚焦搜索框。
- 日期和时间收进“今天 16:25 ›”入口，点开弹窗修改；手动指定时显示“指定”。
- 大搜索框在最上面；下面一排标签：校区、“离我最近”（开启时请求定位，可“只看开餐中”）、“校外游客可进”。原“游客就餐”页改为这个筛选开关，原“排序与定位”菜单改为“离我最近”开关，更新 / 清除定位在提示行里。
- 食堂卡片无边框；名字前的圆点表示状态（酒红正在开餐 / 金色稍后 / 灰色其他）；营业时间一行文字，正在供应的一餐酒红加粗、下一餐金色字，不加底色，已标出时不再重复“17:00 开始晚餐”。
- “暂不可用”默认收起。转盘页去掉了多余的“收起”按钮。
- 地图标点改为“圆点＋短名”的小标签（如“学五”“二教北侧餐车”），圆点颜色同状态；只有标签会互相遮挡时才合并，合并标签列出前两家名称（`mapShortName`、`clusterOverlappingLabels` 位于 `app/dining-geo.ts`）。底图仍用 OpenStreetMap 标准瓦片，前端降低饱和度，深色模式下反转为深色。
- 天地图：在 `public/assets/dining-map-settings.json` 的 `tianditu.key` 填入天地图“浏览器端”密钥（32 位）后，地图自动改用天地图矢量底图 `vec_w` + 中文注记 `cva_w`（坐标 CGCS2000，与现有 WGS84 点位一致，无需转换）；`approval` 可填天地图要求展示的审图号。密钥留空或格式不对时继续使用 OpenStreetMap；天地图在第一张底图加载成功前连续失败 6 次（密钥被拒、白名单不符或网络不通）时，自动改用 OpenStreetMap。白名单只接受 IP 或域名，不接受 `localhost`：本地调试天地图请用 `npm run dev -- --host 127.0.0.1` 并打开 `http://127.0.0.1:5173`。浏览器端密钥会出现在公开的配置文件和请求里，须在天地图控制台把白名单限制为本站域名 / IP 和本地开发地址。

## 吃什么：食堂和校外点餐

“吃什么”内可切换“吃食堂 / 吃外面的”。食堂推荐继续结合校区、楼栋、窗口和营业时间；“吃外面的”推荐 120 个用餐类别，如川渝火锅、东北菜、麻辣烫和寿司。原有 7,032 种食物、8,894 个具体版本及其来源保留，不在校外推荐网页上展示。

类别的代表性体验单独维护，不覆盖具体菜品标签。系统只问冷热、甜咸、浓淡、汤汁和辣度等偏好，不让用户选择菜系或店的类别。每答一题，只排除已知与所选偏好冲突的类别；常见的两种点法都支持时，以及标签无法判断时，类别继续保留。明确匹配的类别优先展示。每题最多 4 个选项，允许多选、跳过和提前看结果，最多 15 题；没有能区分候选的问题时直接展示结果。类别说明描述典型体验，并非商家在售信息。

两种模式使用同一套暖色视觉和选项样式；切换保留答题进度，校外模式隐藏校区、食堂营业日期及地图控件。“修改偏好”支持直接修改某一题和重新开始；修改后保留其他已选偏好，并按新组合重新筛选。重新开始不清除收藏，可撤销。

类别数据在首次进入时由 Web Worker 读取 `outside-categories.json`。类别收藏、选过的类别和问答进度保存在浏览器的 `pku-outside-category-v3`，不写入公共转盘或服务器。升级时保留 v2 的问答进度，把原先独立的辣度选择并入口味题，并保留收藏和历史；旧记录不删除。旧的 `pku-outside-food-v1` 保留；旧收藏名称与类别完全相同时才迁移，不从菜名推测菜系。类别喜欢与选择分别计一次，重新进入“猜你想吃”时根据当前偏好筛选并排序。

120 个类别及代表性标签由 `build/build-outside-categories.py` 维护，运行脚本生成 `public/assets/outside-categories.json`。用餐节奏的判断保存在 `build/outside-category-meal-pace.json`：按主要用餐形式区分快速解决和从容吃一顿，不推测预算、人数或实际等待时间；两种形式都常见的类别保留两边。冷热或甜咸均有常见点法的类别，使用各自独立的点法画像；筛选时须同一个画像同时符合各项偏好。缺乏稳定特征时保留空标签，在筛选和问题选项计数时按该维度的所有选项均可处理，不因标签为空而降低当次偏好的排序；历史喜好相似度仍只使用已知标签。类别清单及算法有自动测试，检查明确冲突的排除、未知标签的保留、每类可达、多选及修改早期答案后的处理。

菜库、食堂标签和校外类别的固定文件名资源使用 `cache: "no-store"` 读取，避免静态服务器的一年缓存使旧浏览器漏掉更新。读取成功后在页面内存中复用，不因切换模式或逐题选择重复下载。

更新校外静态数据及对照用例：

```bash
python3 build/export-outside-foods.py <今天吃什么项目路径>
```

导出只读取源项目数据，不复制完整食谱或源数据库。来源及许可见 [校外食物数据说明](docs/outside-food-sources.md)。

## 分批加载与地图预热（2026-12-03）

食堂列表先由服务端呈现。首次搜索或打开食堂推荐时，菜库以压缩 NDJSON 流分批读取：3,128 条记录，收到的匹配结果先显示，后续继续补齐；完整菜单到达后才启用近似匹配。清空搜索或切换视图不会取消后台下载；中途失败仍保留已显示结果，可以重试。食堂推荐可以先选楼栋，完整数据到达后再开始计算，避免载入过程清除收藏或更换正在回答的问题。

食堂偏好数据由约 211 KB 压缩到 38 KB。校外推荐按需加载独立的类别资料，不下载旧菜品菜单。

地图入口接近视口且首屏资源加载完成后，在浏览器空闲时并行准备 Leaflet 与地图配置，并预先建立底图连接；省流量和 2G 网络不做自动预热。悬停、键盘聚焦或点击入口可提前准备。只下载实际查看的底图，不预抓未查看校区；地图收起后保留实例、视角及已载入瓦片。首次打开直接使用目标位置，缩放结束后再请求新瓦片；菜品流增加标点时不打断当前地图视角，开餐状态更新只刷新变化的文字。

`npm run build` 会自动运行 `build/export-progressive-assets.mjs`，从原始精简 JSON 生成 `dish-catalog.ndjson(.bin)`、`dish-preferences.bin` 和旧版 `outside-food-preview.json`（保留供历史验证）。本地更新数据后也可单独运行该脚本；这些派生文件应与源码及构建产物一起发布。不改食堂坐标、菜单记录、转盘随机规则或笔记数据库。

## 菜库维护：覆盖餐单，不按天替换

2026-12-07 补充：对照饭小北当天全部 50 页菜单和三餐筛选，新增 19 条菜品供应位置，保留 3,109 条原有记录与用户补录，并为 5 条已有记录补充餐次。菜单来源覆盖燕园和新燕园；不因某天未出现而删除已有菜品。

2026-12-04 补充：主菜库从 3,009 条扩充至 3,109 条，新增家园食堂四层愉火锅的 100 条记录，均有午餐、晚餐菜单证据；另为 258 条已有记录补充餐次。完整读取饭小北当天 50 页菜单及三餐筛选，保留全部原记录、ID、十佳信息和用户补录。愉火锅菜品对应其独立的 11:00—22:00 营业时间，不使用同层普通食堂的时间。

2026-12-03 补充：主菜库从 2,568 条扩充至 3,009 条供应位置记录，原记录全部保留。新增 440 条来自饭小北多日期菜单，另按用户补充加入艺园一层“黄焖鸡米饭”。未提供的窗口、餐次和价格不推断。

菜品查询与“吃什么”共用多日期菜单的并集。按“校区＋食堂＋楼层＋窗口＋菜名”去重，同名菜的不同供应地点分别保留。新抓到的菜只追加，餐次取已确认记录的并集，不因某天菜单未出现而删除；原有十佳信息、别名、用户补录及记录 ID 均保留。未重新取得菜单证据的旧历史资料不自动恢复。

日期与时间筛选继续计算食堂 / 楼层的营业状态，不将菜单日期当作菜品的在售判断，也不判断售罄。没有对应信息的字段不显示。

本地证据保存在 `work/exports/`，前端使用由 `public/assets/dish-catalog.json` 和 `public/assets/dish-preferences.json` 派生的精简静态资源。导出时必须明确指定同一份已合并主菜库，避免旧的单日快照覆盖已扩充的数据：

```bash
node build/merge-menu-union.mjs <原主菜库.json> <规范化补充记录.json> <合并主菜库.json>
node build/export-dish-catalog.mjs <合并主菜库.json>
node build/export-dish-preferences.mjs <合并主菜库.json>
npm test
```

合并脚本可重复执行，保留每条菜单证据的日期和来源；不会读写线上转盘或笔记数据库。

## 转盘界面

电脑端左侧转盘、右侧抽取结果，手机端上下排列。顶部功能导航固定在原来的网格列，不因校区筛选隐藏而跳到左边。主页只保留转盘和结果，右上方提供四个入口：

- 转盘内容：弹窗查看、编辑和删除已有菜品。
- 换一个转盘：进入同步码页面，可返回原转盘。
- 添加菜品：有编辑权限时打开表单；没有权限则先输入主人码，成功后继续添加。
- 主人模式：验证主人码后管理名称、署名和访客编辑权限。

弹窗支持 Esc、关闭按钮、点击背景退出；有未保存修改时先确认，保存期间不关闭。食堂下拉菜单置于弹窗内部，保留键盘与中文输入功能。抽取规则、价格选填、结果备注及开餐状态不变。网络失败保留同步码并显示中文重试入口，不清除临时断线时的已存同步码。

学五旧笔记中的“面食、西餐米粉、二层快餐”在读取时兼容为“面食、西餐米粉、快餐”，不批量改写数据库。

## 2026-12-02：菜品反向查询与交互更新

- 搜索框支持菜名、关键词及无直接结果时的近似匹配，使用 2,568 条精简主菜库；按校区、游客权限、时间与距离筛选。未知开餐状态不显示，也不判断售罄。
- “此刻”按北京时间自动更新，手动改日期或时间后暂停；日期清空、输入未完成时不触发无效查询。
- 地图折叠保留视角，状态更新复用标点；菜品与笔记严格绑定对应楼层时间，不借用其他楼层的开餐状态。
- 转盘可立即揭晓；减少动态效果时直接出结果。切盘可返回并保留本次草稿，删除就地确认，保存与权限操作在原处反馈。
- 统一轻量动效与系统深色主题。服务端、数据结构、访问码和线上笔记不改动。

精简菜库位于 `public/assets/dish-catalog.json`；使用 `node build/export-dish-catalog.mjs <主菜库路径>` 重新导出，不包含历史条目、评分与抓取详情。

## 食堂检索与地图

“饭桶北大”提供北大食堂与菜品查询。2026-11-23 新增以下前端功能：

- 按食堂、楼层、位置及常用拼音检索；优先显示精确包含的结果，没有命中时再进行近似匹配。例如“家圆”可匹配家园，“家园4”可检索四层。
- 用户主动授权浏览器定位后，按 WGS84 经纬度计算直线距离，并跨开餐状态、跨校区统一排序。位置只保存在页面内存中，不写入本站后台、Cookie 或浏览器存储；拒绝定位仍可检索。
- 地图与校区、日期时间、游客筛选及关键词联动。总览按校区合并标点，放大后显示餐厅；同一建筑的不同楼层共用落点，中关新园 2 号楼的三家餐厅共用建筑标点。点位弹窗可跳转至相应食堂的检索结果。
- 食堂卡片的地标按钮可打开单食堂地图，同一建筑里的其他餐厅不混入；已授权取得的位置会与该食堂一起显示。打开单食堂地图本身不会请求定位，需点“显示我的位置”才发起请求。
- “排序与定位”合并为网站自己的菜单，含开餐状态、离我最近、已有定位时的更新与清除操作；食堂和楼层也使用网站自己的下拉菜单。校区与功能导航共用等宽、52px 高的滑轨样式，支持点击与方向键，小屏上下排列。
- 各校区列表独立折叠。转盘内容、菜品编辑和主人权限通过独立弹窗进入，不改变全部笔记参与随机抽取的规则。
- 地图不在转盘界面呈现，不修改线上转盘和笔记数据。原独立 HTML 副本保留已有功能；本轮新增检索和地图功能位于正式应用。

实现位置：`app/dining-geo.ts`（点位、搜索与距离）、`app/dining-map.tsx`（地图）、`public/assets/dining-map-settings.json`（可独立更换的瓦片地址）。地图使用本地打包的 Leaflet 1.9.4，不调用 Nominatim 地址搜索接口。浏览器按需加载 OpenStreetMap 瓦片，保留地图署名与默认 HTTP 缓存，不提供批量下载或离线预取。

正式站整页的 `Referrer-Policy: same-origin` 保持不变；仅地图瓦片图片指定 `strict-origin-when-cross-origin`，以满足 [OSM 瓦片使用规则](https://operations.osmfoundation.org/policies/tiles/) 的站点来源要求。

点位覆盖 24 处食堂 / 餐厅 / 面包房和 5 个餐车点位。坐标为建筑物或公开 POI 的位置；燕园 4 辆餐车根据用户提供的楼宇方位作附近标注。距离不是步行路线长度。

点位核对资料：

- [OpenStreetMap](https://www.openstreetmap.org/copyright)：2026-11-23 的建筑与 POI 数据，具体对象编号保留在 `DINING_PLACES`；派生位置数据遵循 ODbL 1.0。
- [校方燕园地图](https://math.pku.edu.cn/docs/2026-03/20260310093250361146.pdf)：会议手册第 7 页的校园平面图，用于中关新园楼号和建筑位置交叉核对。
- [总务部 2026 年 5 月校园地图](https://zwb.pku.edu.cn/images/2026-05/21ed897ec0514be5896caf6540013ecc.jpg)：交叉核对燕园食堂建筑分布。餐厅所在楼栋及楼层沿用用户指定的新版官方介绍，不用较早平面图覆盖更新后的信息。
- [北京大学生命科学学院建筑介绍](https://www.bio.pku.edu.cn/homes/Index/news_img_jz/68/68.html)：金光生命科学大楼即理科四号楼；与 OSM 的 Sinar Mas Life Sciences Building 对照。
- [新校区管理委员会联系方式](https://www.cpc.pku.edu.cn/info/1006/1015.htm)：马池口新燕园与十三陵昌平校区分开；后者对应 200 号校区。

2026-11-23 再次从 OpenStreetMap 官方 API 获取四个校区的当前对象数据，逐一核对全部 29 个点位的对象编号、名称与建筑范围。25 个固定建筑或公开 POI 点与对象中心一致（坐标舍入差小于 0.02 米），燕园 4 个餐车点分别在所述楼宇北、东、西、南侧附近；本次未改动坐标。禾园仍可能在底图标注为旧名“快乐食间”，网页名称沿用已确认的新名称。建筑中心不是入口坐标，餐车标注不是实时位置；底图由 OSM 在线提供，按正常 HTTP 缓存更新。

正式站部署到现有 ECS 的 `/dining/`，保留 `/var/lib/info-hub` 的转盘、笔记、访问码和密钥。生产机不再运行构建或包含构建的测试；在本地或独立 Linux CI 生成并验证完整产物后再上传。不能把 Mac 的 `node_modules` 或本地数据库上传覆盖生产环境，依赖变更也需先在独立环境验证。具体流程与构建保护见 [预构建发布规则](deploy/README.md)。构建保护脚本与配置应随匹配源码一起部署，不能只更新 `dist/`。

## 视觉系统

正式应用的视觉参数集中在 `app/globals.css` 的 `:root`：暖白底、酒红重点色、1120px 内容宽度、12px 表单圆角。日期、检索和编辑控件统一为 48px 高，两组导航滑轨均为 52px 高；列表使用排版和细分隔线分层，不添加卡片外框、装饰性序号或大字水印。标题、食堂名称、开餐时间、备注依次区分层级；使用饭勺配“饭桶北大”的字标，保留线稿碗与减少动态效果支持。

宽屏将标题与日期查询并排，手机端使用带无障碍名称的“回到此刻”图标按钮。转盘仍先展示随机功能与默认折叠的内容，再展示编辑和主人权限；没有改动开餐数据、随机规则、权限或存储。`app/web-select.tsx` 的菜单向上展开时按实际内容高度定位，避免分组和字体调整后出现位置偏差。

### 手机端（2026-11-24）

680px 以下使用专门的手机布局：logo 与标题合为紧凑的品牌行，检索与排序并排，保留两组等宽、52px 高的滑轨。查询标签保留无障碍名称。食堂楼层在名称下方呈现，餐别和时间上下对齐排列，完整保留营业日期说明及备注；地图入口、折叠按钮和菜单选项扩大点击区域。转盘主按钮为 52px 高，菜品列表的编辑操作移至内容下方，食堂与档口表单各占整行。表单字号不低于 16px，页面不禁用缩放，并考虑屏幕安全边距；自定义菜单跟随 visualViewport 的变化重新定位。桌面布局与线上数据不受这些手机样式影响。

手机地图后续修复：缩放按钮移到地图上方，避免覆盖餐厅弹窗；关闭按钮、食堂标点、聚合标点与转盘小按钮均至少为 44×44px，横屏也保持触控尺寸。弹窗根据地图实际宽高限制内容范围，长列表可在弹窗内滚动，并为标点预留空间。监听地图容器尺寸变化，横竖屏切换时重新计算总览与标牌，已打开的餐厅详情会重新适配。仅调整显示和交互，不改地点坐标、开餐时间、转盘与笔记数据。

A clean full-stack starter running on
[vinext](https://github.com/cloudflare/vinext), with optional Cloudflare D1 and
Drizzle support.

## Prerequisites

- Node.js `>=22.13.0`

## Quick Start

```bash
npm install
npm run dev
npm run build
```

This starter does not use `wrangler.jsonc`.

## Included Shape

- edit site code under `app/`
- `.openai/hosting.json` declares optional Sites D1 and R2 bindings
- `vite.config.ts` simulates declared bindings for local development
- `db/schema.ts` starts intentionally empty
- `examples/d1/` contains an optional D1 example surface
- `drizzle.config.ts` supports local migration generation when needed

## Workspace Auth Headers

OpenAI workspace sites can read the current user's email from
`oai-authenticated-user-email`.

SIWC-authenticated workspace sites may also receive
`oai-authenticated-user-full-name` when the user's SIWC profile has a non-empty
`name` claim. The full-name value is percent-encoded UTF-8 and is accompanied by
`oai-authenticated-user-full-name-encoding: percent-encoded-utf-8`.

Treat the full name as optional and fall back to email when it is absent:

```tsx
import { headers } from "next/headers";

export default async function Home() {
  const requestHeaders = await headers();
  const email = requestHeaders.get("oai-authenticated-user-email");
  const encodedFullName = requestHeaders.get("oai-authenticated-user-full-name");
  const fullName =
    encodedFullName &&
    requestHeaders.get("oai-authenticated-user-full-name-encoding") ===
      "percent-encoded-utf-8"
      ? decodeURIComponent(encodedFullName)
      : null;

  const displayName = fullName ?? email;
  // ...
}
```

## Optional Dispatch-Owned ChatGPT Sign-In

Import the ready-to-use helpers from `app/chatgpt-auth.ts` when the site needs
optional or required ChatGPT sign-in:

- Use `getChatGPTUser()` for optional signed-in UI.
- Use `requireChatGPTUser(returnTo)` for server-rendered pages that should send
  anonymous visitors through Sign in with ChatGPT.
- Use `chatGPTSignInPath(returnTo)` and `chatGPTSignOutPath(returnTo)` for
  browser links or actions.
- Pass a same-origin relative `returnTo` path for the destination after sign-in
  or sign-out. The helper validates and safely encodes it.
- Mark protected pages with `export const dynamic = "force-dynamic"` because
  they depend on per-request identity headers.

Dispatch owns `/signin-with-chatgpt`, `/signout-with-chatgpt`, `/callback`, the
OAuth cookies, and identity header injection. Do not implement app routes for
those reserved paths. Routes that do not import and call the helper remain
anonymous-compatible.

SIWC establishes identity only; it does not prove workspace membership. Use the
Sites hosting platform's access policy controls for workspace-wide restrictions,
or enforce explicit server-side membership or allowlist checks.

Use SIWC for account pages, user-specific dashboards, saved records, and write
actions tied to the current ChatGPT user. Leave public content anonymous.

## Useful Commands

- `npm run dev`: start local development
- `npm run build`: verify the vinext build output
- `npm test`: build the starter and verify its rendered loading skeleton
- `npm run test:safety`: verify the build safety gates without building or connecting to a server
- `npm run db:generate`: generate Drizzle migrations after schema changes

## Learn More

- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle D1 Guide](https://orm.drizzle.team/docs/get-started/d1-new)


## 开源版本

原创代码采用 [MIT](LICENSE)。地图服务 Key 留空，默认使用 OpenStreetMap；如需天地图，请配置你自己的浏览器端 Key。此仓库不包含原私有仓库的历史提交或构建制品。第三方材料参见 [开源说明](OPEN_SOURCE_NOTICE.md)。
