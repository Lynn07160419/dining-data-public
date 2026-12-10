# 预构建发布规则

## 生产机不承担构建

`39.96.206.228` 同时承载多个网站，食堂生产服务只运行已经构建完成的产物。禁止在该服务器（包括 `/tmp`、发布暂存目录）运行 `npm run build`、`npm test`、`npx vinext build`、`vite build` 或其他重型打包任务。不要以增加 swap、后台运行或降低进程优先级代替构建隔离。

本地新增两道检查：

1. `npm run build` 在启动打包器前运行 `build/build-safety.mjs`，`npm test` 同样经过此检查。
2. `vite.config.ts` 在 build 模式执行相同检查，覆盖直接调用 `vinext build` / `vite build` 的路径；`vinext start` 不受影响。

检查遇到以下任一情况就中止：存在食堂生产 systemd 服务、显式标记 `INFO_HUB_BUILD_HOST=production`、生产数据目录环境变量、正式或发布暂存目录，或构建环境内存不足。构建环境至少需要 4 GiB 内存，Linux 至少保留 2 GiB 可用内存；容器按 cgroup 限额和余量收窄，不把 swap 当作内存。这些门槛是本项目的最低拦截值，不是内存峰值保证。不得设置跳过检查的变量；CI 标记不会绕过检查。

这些检查是仓库内的防误操作措施，不是系统沙箱。显式禁用配置、修改脚本或运行服务器上的旧代码仍可能绕过它们。部署时须一起更新并核对保护脚本、package.json 与 Vite 配置。

默认构建面向正式站使用的 Node.js。只有需要构建独立 Cloudflare Worker 时才设置 `INFO_HUB_BUILD_TARGET=cloudflare`；不要将 Worker 产物用于本机 Node 服务。

## 恢复发布时的流程

发布中断后须由用户明确恢复，不自动重试。

1. 在本地或独立 Linux CI 中安装匹配依赖，完成构建、自动测试、类型检查和浏览器验收。优先使用与正式机 Node 主版本、Linux 架构匹配的 CI；若使用 Mac 产物，必须先在独立 Linux 环境验证运行兼容性。
2. 打包完整 `dist/`、匹配源码及依赖清单，并记录源码提交、构建环境、测试结果和逐文件 SHA-256。不得上传本地 `node_modules`、环境文件、数据库或凭据。**只有源码或编译中断产生的不完整 `dist/` 不能发布。**
3. 生产机只解压与核对预构建产物，复用已确认匹配的 Linux 依赖。依赖发生变化时，先在独立 Linux 构建环境准备并验证，不能直接覆盖正在运行的依赖。
4. 检查服务状态和资源余量，备份匹配代码、配置与数据库，仅在切换窗口停止 `info-hub`；不启动构建、全量测试、其他服务的重启或整机重启。
5. 切换后只做轻量 HTTP/API 冒烟检查、浏览器验收与数据库只读完整性核对。失败时回滚代码和匹配依赖，不还原旧数据库覆盖用户新内容。

现有 `/dining/` 的 Nginx 资源路径规则继续保留，详见《个人服务器部署方案.md》。任何后续资源限制或 CI 自动发布配置须单独确认；这里没有新增自动部署任务。

新版 Node 构建的脚本和样式使用 `/_next/`。在食堂专用的 `/dining/` location 中，保留现有规则并增加 `sub_filter '/_next/' '/dining/_next/';`，将 `text/x-component` 加入现有 `sub_filter_types`。修改前备份配置，验证 `nginx -t` 后再 reload；上线时检查 HTML、JS、CSS 与 RSC 中的资源路径只带一次 `/dining/`。

仓库的 `Verify and package Linux release` 工作流可由用户或发布者手动触发：它在 Ubuntu 22.04、Node 24.20.0 下运行检查并生成带校验值的 Linux 发布包，不含生产数据库、凭据，也不会连接或自动部署到服务器。依赖变化时，可使用其中与构建匹配的 Linux `node_modules`；回滚时须连同旧代码恢复旧依赖。

## 仅验证本地保护

```bash
npm run test:safety
INFO_HUB_BUILD_HOST=production npm run build
```

第二条应立即以 `[BUILD_BLOCKED]` 退出，不启动打包。测试生产环境拦截只使用本地环境变量，不连接真实服务器。
