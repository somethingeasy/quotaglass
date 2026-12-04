# QuotaGlass · 额度玻璃

常驻 Windows 桌面的磨玻璃小组件，只看 **AI 额度**：DeepSeek 与 Grok。首页直接显示核心数据（不需要点击展开），低余额时弹出系统通知并让卡片变红。

| 数据源 | 展示 | 取数方式 |
| --- | --- | --- |
| DeepSeek | 充值余额(CNY)、累计消费、当日消费、当日 API 请求数、当日 Tokens、平均缓存命中率（+7 日趋势） | **用浏览器登录**（真实 Chrome / Edge）→ 读取控制台 token → 控制台内部 JSON 接口（纯 HTTP）；余额可用官方 API Key 兜底 |
| Grok | 套餐名/状态（Premium / Canceling）、每周包含用量 %（分项 Grok Bot / Cursor）、重置日期、套餐结束日期 | **推荐：在普通 Edge 里登录 grok.com，把 `sso`（及 `cf_clearance`）粘贴进应用**（可选：“用浏览器登录”，可能仍被 Cloudflare 拦截）→ 后台无头 Chrome / Edge 打开 grok.com/dashboard（DOM + 页内 `/rest/*` 双策略） |

Electron 45 + TypeScript + React 19 + framer-motion。UI 中文为主（内置 en）。每个 provider 都有 mock 模式。Provider 是插件式的（`src/main/providers/*.ts` 实现 `Provider` 后在 `providers/index.ts` 注册），以后要加别的额度来源可以直接加。

| 正常 | 低额度（DeepSeek 余额 < ¥10，Grok 周用量 > 80%） |
| --- | --- |
| ![](docs/img/01-home-standard-dark.png) | ![](docs/img/04-low-balance-alert-dark.png) |


**English:** see [README.en.md](README.en.md). License: [MIT](LICENSE).

---

## 5 分钟上手：自己生成并运行 exe（Windows 10 / 11）

> 你不需要懂开发。下面所有命令都在 **PowerShell** 里复制粘贴。

1. **装 Node.js 22+**（只需一次）：`winget install OpenJS.NodeJS.LTS`，装完**关掉并重新打开** PowerShell，用 `node -v` 确认是 v22 或更高。
2. **拿到源码**：解压 `quotaglass-src.zip`，或 `git clone https://github.com/somethingeasy/quotaglass.git`，然后 `cd` 进项目目录。
3. **先不打包，直接运行看看**（最快）：

   ```powershell
   npm ci
   npm run demo     # 演示模式：全部假数据，不需要任何账号
   npm start        # 正式运行（在设置里登录 DeepSeek / Grok）
   ```

4. **生成安装包 exe**：

   ```powershell
   .\scripts\build-windows.ps1
   # 或手动：npm ci ; npm run dist:win
   ```

   成功后得到 `release\QuotaGlass-Setup-0.1.0-x64.exe`，双击安装（SmartScreen：更多信息 → 仍要运行，因为没有代码签名）。想要免安装版：`npm run dist:win:portable`。
5. 安装后：右下角托盘找到图标；点首页卡片上的 **“用浏览器登录”**（或 齿轮 → DeepSeek / Grok 区块 → “用浏览器登录”），在弹出的 Chrome / Edge 窗口里登录；“低额度提醒”里可点“测试通知”。需要电脑上装有 Chrome 或 Edge（Windows 10/11 自带 Edge）。详见下一节。

常见问题：
* 构建报 `Cannot create symbolic link`：用**管理员身份**打开 PowerShell，或在 Windows 设置里开启“开发人员模式”，再运行一次。
* `npm` 找不到：重新打开 PowerShell（环境变量需要刷新）。
* 不想装任何东西：把项目推到 GitHub，在 Actions 页运行 `build-windows`，到 Artifacts 里下载 exe；打 `v*` 标签（如 `v0.1.0`）还会自动发布到 Releases，见下。

### 用 bundle 克隆到本机

交付物里的 `quotaglass.bundle` 是一个已含完整提交历史（`main` 分支，1 次提交）的 git 仓库文件，不需要任何账号或网络：

```powershell
git clone quotaglass.bundle quotaglass
cd quotaglass
```

之后按上面的步骤 `npm ci` 等即可。初始提交的作者是占位信息（`QuotaGlass Author <quotaglass@example.invalid>`），你想用自己的身份：

```powershell
git config user.name "你的名字" ; git config user.email "you@example.com"
git commit --amend --reset-author --no-edit     # 把初始提交的作者改成你
```

克隆出来的 `origin` 指向 bundle 文件本身，推送到 GitHub 前先删掉：`git remote remove origin`，然后按下一节用 `gh repo create` 或 `git remote add origin …` 推送。

### 发布到 GitHub（开源）

```powershell
# 若用上面的 bundle 克隆，仓库已初始化并带有初始提交，跳过这三行；只有直接解压源码包且没有 .git 时才需要：
# git init -b main ; git add . ; git commit -m "Initial commit: QuotaGlass"
gh repo create quotaglass --public --source . --remote origin --push   # 需要先 gh auth login
# 没有 gh：在 github.com 新建空仓库 quotaglass，然后
# git remote add origin https://github.com/<你的用户名>/quotaglass.git ; git push -u origin main
```

发版：`git tag v0.1.0 ; git push origin v0.1.0`，GitHub Actions（`windows-latest`）会自动构建并把 `QuotaGlass-Setup-*.exe` 与便携版附到 Releases 页面，其他人可直接下载。`package.json` 里的仓库地址按 `somethingeasy/quotaglass` 写的，用别的账号或仓库名请一并修改。

---

## 登录：为什么改成“用浏览器登录”

**问题**：grok.com 在 Cloudflare 后面。应用内嵌的 Electron 窗口会被 Cloudflare 的“Verifying you are human”卡住（一直转圈或反复验证，见 `media/quotaglass/refs/ref-grok-cloudflare-block.png`），登不进去。DeepSeek 控制台没有这个问题（已有用户实测内嵌窗口登录成功）。

> **Grok 推荐做法（粘贴 Cookie）**：Cloudflare 对“由程序启动、带调试端口的浏览器”不一定放行（实测有用户看到 “Sorry, you have been blocked”）。最稳的是：用**普通的 Edge**（不经过本应用）打开 grok.com 并登录 → F12 → 应用（Application）→ Cookie → `https://grok.com` → 复制 `sso` 的值（有 `cf_clearance` 也复制）→ 设置 → Grok → 粘贴（每行 `sso=值`，或只粘贴 sso 的值；用“复制为 cURL”还能连同 User-Agent 一起保存）。下面的“用浏览器登录”是**可选尝试**，可能仍被 Cloudflare 拦截。

**可选做法**：登录改在**你电脑上真实的 Chrome / Edge** 里完成，人机验证由真实浏览器通过：

1. 点 **“用浏览器登录”**（首页卡片、或 设置 → DeepSeek / Grok 区块）。
2. 应用按 Edge → Chrome → Brave 的顺序找已安装的浏览器（设置里可手填 `chrome.exe` / `msedge.exe` 路径），**自己启动它**：独立的**持久用户目录**（`<应用数据目录>\browser-profiles\grok|deepseek`，登录用的 Cookie 与历史会保留，“退出登录”时删除；**不加**任何隐藏自动化的参数，实测 `--disable-blink-features=AutomationControlled` 会让 Edge 弹出“不受支持的命令行标志”黄条，并让 Cloudflare 直接拦截）+ `--remote-debugging-port=0`（仅本机回环、端口随机、只在这个窗口存活期间存在），直接打开 grok.com / platform.deepseek.com 的登录页。你什么都不用手动配置。
3. 你在那个窗口里登录、通过人机验证。应用通过 Chrome DevTools Protocol 轮询：
   * **DeepSeek**：读该页 `localStorage.userToken`；
   * **Grok**：读浏览器的 Cookie（`Storage.getCookies`，**包含 HttpOnly** 的 `sso`、`cf_clearance`）和真实的 User-Agent（`Browser.getVersion`）。
4. 一读到登录态，应用就**关闭那个浏览器窗口**（用户目录保留，退出登录时删除）；Token / Cookie / UA 用 `safeStorage`（Windows DPAPI）加密保存。设置页状态：**未登录 → 登录中… → 已登录**；之后如果 Cloudflare 或服务端不再认这个会话，显示 **会话已过期，需重新登录**（点同一个按钮即可）。

| 登录中（真实 Chrome 由应用启动） | 设置页：登录区块 |
| --- | --- |
| ![](docs/img/13-browser-login-in-progress.png) | ![](docs/img/12-settings-web-login.png) |

**刷新数据时**：
* DeepSeek：只用保存的 token 发 HTTPS 请求，**不需要浏览器**。
* Grok：在后台启动一个**无头**的同一个 Chrome / Edge（临时目录，注入保存的 Cookie，User-Agent 与登录时一致，因为 Cloudflare 的 `cf_clearance` 与 UA/IP 绑定），打开 grok.com/dashboard 读取。碰到人机验证页或被重定向到登录页 → 标为“会话已过期”，让你重新用浏览器登录。只有在找不到浏览器或浏览器起不来时，才退回隐藏的 Electron 窗口。

**诚实的限制**：
* 临时用户目录意味着**读不到你平时浏览器里已登录的账号**：Chrome 136 起，默认用户目录不再接受 `--remote-debugging-port`，所以只能用独立目录，要在弹出的窗口里重新登录一次（但你的日常浏览器数据完全不会被读取或改动）。公司策略若禁用远程调试，这条路会失败，请用备用方式。
* `cf_clearance` 通常有时效且与 IP/UA 绑定，**无头刷新能否一直不被 Cloudflare 再次验证，没有用真实 grok.com 验证过**。若经常出现“会话已过期”，说明 Cloudflare 对无头浏览器更严，请反馈。
* 没装 Chrome / Edge：设置页会明确提示，登录按钮置灰，点首页卡片上的登录会直接跳到设置页；仍可用下面的备用方式。

### 备用方式 A：从浏览器复制粘贴（自动识别）

设置页每个区块的 **“备用方式”** 展开后：点 **“在默认浏览器打开登录页”**，登录后按提示复制，粘贴到文本框，应用**实时识别并给出提示**，点“导入”后加密保存：

| 服务 | 复制什么 | 识别 |
| --- | --- | --- |
| Grok（推荐） | 普通 Edge 登录 grok.com → F12 → 应用 → Cookie → 复制 `sso`（及 `cf_clearance`）的值，每行 `sso=值`；或：打开 grok.com/dashboard → F12 → 网络（Network）→ 刷新 → 右键第一条 dashboard 请求 → 复制 → **复制为 cURL**（也可只粘贴 `Cookie:` 请求头，或 Cookie 导出的 JSON） | 需包含 `sso`；若有 `cf_clearance` 与 `user-agent` 会一并保存（提示“含 Cloudflare 验证”） |
| DeepSeek | F12 → 应用（Application）→ 本地存储 → platform.deepseek.com → `userToken` 的值（或带 `Authorization: Bearer …` 的请求） | 只显示长度和末 4 位，不回显 |

| 粘贴后自动识别 | 没找到 Chrome / Edge 时 | 会话过期时 |
| --- | --- | --- |
| ![](docs/img/14-settings-paste-fallback-detected.png) | ![](docs/img/19-settings-no-browser-warning.png) | ![](docs/img/16-settings-session-expired.png) |

| 浏览器登录后（Grok 卡片，替身数据） | 设置页已登录 | 首页：会话过期 |
| --- | --- | --- |
| ![](docs/img/15-home-grok-signed-in-via-browser.png) | ![](docs/img/17-settings-grok-signed-in.png) | ![](docs/img/18-home-session-expired.png) |

### 备用方式 B：内嵌窗口（最后兜底）

“备用方式 → 用内嵌窗口登录”保留了旧的应用内登录窗口。**Grok 的内嵌窗口可能被 Cloudflare 拦住**，界面上有同样的警告；仅在没有任何浏览器时作为最后手段。

> 演示说明：`media/quotaglass/quotaglass-v3-interaction-demo.mp4` 与截图里的“登录页”是 `scripts/fake-site.mjs` 起的**本机替身页面**（页面顶部有黄色提示条），**不是真实的 grok.com / DeepSeek**，目的是让“应用启动真实 Chrome → 用户点登录 → 读取 HttpOnly Cookie / localStorage → 关闭浏览器 → 加密保存 → 无头刷新”整条链路在没有账号的环境里真实跑通。演示里 DeepSeek 用的是假 token，所以随后被真实的 DeepSeek 接口拒绝（卡片显示“Authorization Failed / 会话已过期”）；Grok 那次故意只导入 `sso`、没有 `cf_clearance`，替身页返回 Cloudflare 风格的验证页，于是进入“会话已过期”。这两个状态正是真实环境里会出现的失败路径。

---

## 先读这里：哪些没有经过真实环境验证

作者没有 DeepSeek / Grok 的真实账号，**也没有 Windows 实机**（所有 Windows 代码都是按 Electron / electron-builder 文档写的，在 Linux 上做了单元测试、类型检查和交叉打包，但安装包从未在 Windows 上运行过）。

### 需要你在真实 Windows 上确认

| 项目 | 说明 |
| --- | --- |
| 安装包能否运行 | NSIS 安装包在 Linux + wine 下交叉构建成功（文件头、内容、asar 里的 `tray.ico` 已核对），**没有在 Windows 上安装/启动过**。未签名，SmartScreen 会提示“未知发布者”，点 更多信息 → 仍要运行。 |
| 亚克力 / 云母材质与圆角 | 用 Electron `backgroundMaterial`（Windows 11 22H2+，build ≥ 22621）。有材质时窗口必须不透明背景（`transparent:false`）。为保住 Win11 的系统圆角与阴影，有材质时窗口保持 `resizable:true`，用 `will-resize` 事件阻止缩放——这是我基于“无边框 + 不可缩放会丢 WS_THICKFRAME 从而丢圆角”的推断，**未实机验证**；若圆角/阴影不对，设置里把窗口材质改成“半透明”。 |
| Windows 10 | 自动降级为“半透明”（CSS 毛玻璃，无系统材质），逻辑有单测，**外观未实机看过**。 |
| 系统通知 | 用 Electron `Notification`，`app.setAppUserModelId('app.quotaglass')` 与 electron-builder 的 `appId` 一致（单测校验二者相等），NSIS 安装会创建带 AUMID 的开始菜单快捷方式。**必须用安装版**测试；`npm run dev`/未安装时 Windows 通常不显示 toast。也要确认 Windows“专注助手/勿扰”没有拦截。 |
| “贴桌面”（实验性） | 失去焦点后通过 PowerShell 调 `SetWindowPos(HWND_BOTTOM)` 沉到所有窗口之下。HWND 取自 `getNativeWindowHandle()`。**未验证**；Win+D 显示桌面、虚拟桌面切换时的行为未知。 |
| 开机自启 | `app.setLoginItemSettings({ openAtLogin, path, args:['--hidden'] })`，便携版用 `PORTABLE_EXECUTABLE_FILE` 作为路径（单测覆盖路径选择）；真实登录项是否生效、是否静默启动**未验证**。 |
| 托盘 | 使用多尺寸彩色 `tray.ico`（深/浅任务栏都能看清）。点击/双击/右键菜单行为未在 Windows 上验证。 |
| safeStorage（DPAPI） | 调用方式与其它平台相同（`safeStorage.isEncryptionAvailable()` 后加解密），未在 Windows 上实机验证。 |
| **浏览器登录：启动 Chrome / Edge 并用 CDP 读取** | 在 Linux + Chrome 157 上实测通过（见下）。Windows 上的**浏览器查找路径**（`Program Files`、`Program Files (x86)`、`%LOCALAPPDATA%` 下的 Chrome / Edge / Brave）、`msedge.exe` 对同一组参数（`--user-data-dir`、`--remote-debugging-port=0`、`--headless=new`）的行为、`%TEMP%` 下 `DevToolsActivePort` 的读取、杀毒/公司策略是否拦截远程调试端口、关闭后临时目录能否被删干净，**都没有在 Windows 上验证**。 |
| 关窗口后的清理 | 登录成功、取消、超时、应用退出都会关闭浏览器并删除 `quotaglass-profile-*`；Windows 上文件占用时重试 6 次后放弃（可能残留在 `%TEMP%`，可手动删除）。未实机验证。 |

### 需要你用真实账号确认

| 路径 | 状态 |
| --- | --- |
| DeepSeek 控制台接口：`/api/v0/users/get_user_summary`、`/api/v0/usage/by_api_key/cost`、`.../amount`（`start,end,tz=28800`，Bearer = `localStorage.userToken`） | 对真实 `platform.deepseek.com` 发无登录请求确认**这些端点存在**，无效 Token 返回 HTTP 200 + 业务码 `40001/40002/40003`（已映射为“请重新登录”）。**成功响应的字段结构来自前端推断与社区样例，未用真实登录态验证**；解析器容错，解析不出时报 `parse` 并提示“可能改版”。 |
| 读取 `localStorage.userToken` | **内嵌窗口读取已被用户实测成功**；浏览器路径读的是同一个键（本机替身页验证了读取机制）。若 DeepSeek 改了存放位置，登录会一直“登录中”，可用备用方式粘贴。 |
| Grok 页面：DOM 文本解析与 `/rest/subscriptions`、`/rest/grok/credits` | **全部未用真实账号验证。** DOM 解析按你提供的截图（英文界面）与 fixtures 写成；`/rest/*` 字段来自社区样例。请把 grok.com 语言保持为 English。DOM 与接口互补，任一成功即可显示。 |
| **Cloudflare 对 Electron 内嵌窗口** | 用户实测会一直卡在人机验证，所以 Grok 默认改用真实浏览器登录。 |
| **Cloudflare 对后台无头 Chrome 刷新** | **未用真实 grok.com 验证**：无头刷新带着登录时的 Cookie（含 `cf_clearance`）和同一个 UA，但 Cloudflare 可能因 IP/指纹变化再次出验证，此时应用显示“会话已过期”，需要重新登录。 |
| 备用粘贴方式的格式 | 解析器有单元测试（cURL bash/cmd 转义、Cookie 头、Cookie JSON、Bearer、localStorage JSON），但各浏览器 DevTools 的实际复制格式没有逐一在 Windows 上试过。 |
| 第三方登录弹窗（X 账号登录等） | 未验证：已允许弹窗在应用内打开，兼容性取决于对方。 |

### 已验证（Linux）

94 个单元测试通过（解析器、告警状态机、设置迁移、平台辅助函数、打包配置一致性、浏览器查找、粘贴识别、抓取逻辑、**真实 Chrome 157 经 CDP 的集成测试**）；`tsc --noEmit`、`npm run build` 通过；demo 模式下的全部 UI 状态实际渲染并截图。

浏览器登录链路在 Linux 上用**真实 Chrome 157 + 本机替身站点**端到端跑通：应用点击登录 → 启动真实 Chrome 窗口 → 替身页登录 → 读到 HttpOnly 的 `sso` / `cf_clearance` Cookie 与 `localStorage` token → 浏览器关闭、临时目录删除 → 无头 Chrome 带 Cookie 与 UA 打开替身 dashboard 并解析出 Grok 卡片 → 去掉 `cf_clearance` 后得到 Cloudflare 风格验证页 → “会话已过期”。**没有对真实 grok.com / DeepSeek 做过。**

Windows NSIS 安装包已用本版代码（含浏览器登录）在 Linux + wine 下重新交叉构建（分卷为 `QuotaGlass-Setup-0.1.0-x64.exe.001/.002`，拼接后 SHA-256 以 `ee73038d` 开头）；同样**从未在 Windows 上运行过**。

---

## Windows 适配

| 能力 | 实现 |
| --- | --- |
| 材质 | 设置 → 通用 → 窗口材质：自动（Win11 22H2+ 亚克力）/ 亚克力 / 云母 / 半透明。Win10 与更早 Win11 自动降级为半透明。改动需重启（设置里有“立即重启”）。 |
| 窗口层级 | **置顶**（默认）/ **普通** / **贴桌面**（实验性，仅 Windows）。首页的图钉按钮在 置顶↔普通 间切换，托盘菜单也可改。 |
| 任务栏 | 默认**不在任务栏显示**（`skipTaskbar`），设置或托盘菜单里可打开。 |
| 托盘 | `tray.ico`；单击：非置顶且未聚焦时先把窗口抬到前面，否则显示/隐藏；双击显示；右键菜单含 刷新、窗口层级、任务栏显示、测试通知、开机自启、设置、退出。 |
| 开机自启 | 登录项带 `--hidden`，开机后只在托盘中启动。 |
| 密钥 | Electron `safeStorage`（Windows 下为 DPAPI，绑定当前 Windows 用户）。设置页会写明这一点。 |
| 通知 | Electron `Notification` + AUMID `app.quotaglass`；点击通知会唤起小组件。 |
| 安装包 | NSIS（x64，非一键、可选目录、仅当前用户、桌面+开始菜单快捷方式、安装向导中/英）+ portable。`requestedExecutionLevel: asInvoker`。卸载不删除用户数据。 |

---

## 低额度提醒

![设置：低额度提醒](docs/img/10-settings-alerts-thresholds-test.png)

每个指标一条规则（开关 + 方向 + 阈值）。默认值：

| 规则 | 方向 | 默认阈值 | 默认 |
| --- | --- | --- | --- |
| DeepSeek 充值余额 | 低于 | **¥10** | 开 |
| DeepSeek 当日消费 | 高于 | ¥50 | 关 |
| DeepSeek 当日请求 | 高于 | 2000 次 | 关 |
| DeepSeek 平均缓存命中率 | 低于 | 60% | 关 |
| Grok 每周包含用量 | 高于 | **80%** | 开 |

* **触发**：某次刷新读数越过阈值时弹一条 Windows 系统通知（“充值余额 仅剩 ¥6.20，已低于阈值 ¥10.00”）。通知与卡片红色状态同时出现：卡片外框脉动、头部“低额度/偏高”徽标、顶部横幅、对应磁贴变红。
* **去重**：越过后读数一直处于越界状态，不会重复通知。
* **重新武装**：读数回到阈值另一侧并超过滞回量（`max(阈值×2%, 步长/2)`，防止在阈值附近抖动）后，才会再次武装；之后再越界会再次通知。
* **冷却**：同一条规则两次通知至少间隔冷却时间（1/3/6/24 小时，默认 3 小时），冷却期内的抖动不会重复通知；冷却结束后若仍处于越界，会补发一次。
* 修改阈值会重置该规则状态；关闭规则/总开关则不再通知（卡片红色状态也随之消失）。
* 触发状态持久化到 `alerts.json`，应用重启不会重复通知。
* 设置页：总开关、每条规则开关与阈值、冷却时间、**测试通知**按钮（发一条带“测试”标记的示例通知并显示结果）、最近通知记录。
* DeepSeek 阈值按界面显示的币种解释（USD 账号请自行按美元填写）。

低额度卡片（紧凑 / 浅色 English）：

| 紧凑 | 浅色 + English |
| --- | --- |
| ![](docs/img/06-low-balance-compact.png) | ![](docs/img/05-low-balance-alert-light-english.png) |

---

## 首页与自定义

* 首页所有核心指标直接可见：磁贴网格（标准）或单行列表（紧凑）、分段进度条（Grok 分项）、7 日趋势图。
* 点击仍有动画但**不依赖点击**：点数值 = 复制、刷新图标旋转 + 扫光、卡片标题可折叠、ⓘ 展开说明/估算口径。
* 设置 → **显示与布局**：标准 / 紧凑；卡片拖拽排序与开关；每张卡片可展开后对指标拖拽排序和开关（DeepSeek 共 9 项，默认隐藏 赠金、总余额、7 日趋势）。

| 紧凑 | 浅色 + English | 自定义顺序 |
| --- | --- | --- |
| ![](docs/img/02-home-compact-dark.png) | ![](docs/img/03-home-light-english.png) | ![](docs/img/08-home-custom-order.png) |

| 显示与排序 | Windows 窗口选项 | 浏览器登录区块 |
| --- | --- | --- |
| ![](docs/img/09-settings-display-order.png) | ![](docs/img/11-settings-windows-taskbar-material.png) | ![](docs/img/12-settings-web-login.png) |

异常状态（登录失效 / 离线 / 未配置），网页登录类卡片带“用浏览器登录 / 用浏览器重新登录”按钮：

![状态](docs/img/07-states-error-unconfigured.png)

---

## DeepSeek

官方 `GET https://api.deepseek.com/user/balance` 只返回余额；用量/消费/缓存命中率只存在于 platform.deepseek.com 控制台，所以走网页登录：

1. 设置 → DeepSeek → **用浏览器登录**：应用启动你的 Chrome / Edge（独立持久目录），打开 platform.deepseek.com 登录页，你在里面登录。
2. 检测到页面 `localStorage.userToken` 后浏览器自动关闭。**只保存 bearer token**（`safeStorage` 加密）。刷新只用 HTTPS 请求，不再需要浏览器。
3. 每次刷新用该 token 请求控制台 JSON：`get_user_summary`（余额）、`usage/by_api_key/cost|amount`（按 GMT+8 日期的消费、请求数、Tokens、命中/未命中输入 Tokens）。
4. 缓存命中率 = 命中 / (命中 + 未命中) 输入 Tokens；“当日”按 **GMT+8** 切日；控制台数据约有 **5 分钟延迟**，界面会标注。
5. 登录失效（业务码 40001/2/3 或 HTTP 401）→ “登录已失效 · 重新登录”；若配了官方 API Key，余额仍显示（带提示）。
6. **兜底**：只填官方 API Key，则仅余额可用，其余指标显示“需要登录”。

## Grok

设置 → Grok → **推荐粘贴 Cookie**：在普通 Edge 里登录 grok.com，复制 `sso`（及 `cf_clearance`）粘贴到应用；也可以试 **用浏览器登录**（可选，可能被 Cloudflare 拦截）。不需要 Management Key。

* 保存 grok.com 的 Cookie jar 与登录时的 User-Agent（`safeStorage` 加密）。刷新时启动**无头 Chrome / Edge**（找不到浏览器才用隐藏 Electron 窗口），注入 Cookie、设置同一个 UA，加载 `https://grok.com/dashboard`：
  1. **DOM 策略**：解析页面文本（套餐名、状态、`Weekly included usage xx%`、分项、重置/结束日期）；
  2. **接口策略**：在已登录页面内 `fetch('/rest/subscriptions')`、`/rest/grok/credits` 补全缺失字段；
  3. 刷新过的 Cookie 回写保存。
* 跳转到登录页，或出现 Cloudflare 验证页 → 视为会话过期（“需重新登录”）。套餐状态非 active（如 Canceling）时卡片头部显示徽标。

---

## 安全与会话

* 密钥/登录态只在**主进程**，通过 `safeStorage` 加密写盘（Windows DPAPI）；渲染进程拿不到明文，界面不回显。
* 浏览器登录使用应用数据目录下独立的持久用户目录（“退出登录”时删除）与仅本机回环的随机调试端口；只提取最少必要信息（DeepSeek：token；Grok：Cookie + UA）。“退出登录”会删除密文。粘贴的内容在主进程重新解析后才保存，界面不回显。
* Linux 无钥匙串时退化为机器相关密钥的 AES-256-GCM，设置页显示警告（仅影响开发/演示环境）。

## 维护策略：网页内部接口会变

DeepSeek / Grok 的数据来自**非公开的网页内部接口**，随时可能改版：

1. **明确的错误分类**：`auth`、`parse`、`network`、`rate`、`server`、`config`；结构变了显示“解析失败，可能是网站改版”，而不是空白或错数据。
2. **DOM + 接口双策略**（Grok）互补；DeepSeek 控制台接口失败时回退官方 API Key 余额，并保留上次成功数据（标“过期”）。
3. **解析器与网络分离、fixtures 测试**：`test/providers.test.ts`。网站改版后把新响应样例加入 fixtures，改解析器，`npm test` 回归。
4. 解析入口集中在 `src/main/providers/deepseek.ts`（`parseSummary / parseCostByDay / parseUsageByDay`）与 `grok.ts`（`parseGrokDashboardText`、`parseSubscriptions`、`parseCredits`、`buildGrokData`）。

---

## 运行与构建

```bash
npm install
npm run demo        # 演示模式：全部 mock，窗口自带模拟壁纸（截图/录屏用）
npm start           # 正常小组件
npm run dev         # 开发（vite 热更新）
npm test            # 94 个单元测试（含需要本机 Chrome/Edge 的集成测试，找不到浏览器会自动跳过）
npm run typecheck
```

### 构建 Windows 安装包

**方式 A：在 Windows 上（推荐，最可靠）**

```powershell
npm ci
npm run build
npx electron-builder --win --x64 --publish never
# 产物：release\QuotaGlass-Setup-0.1.0-x64.exe  （NSIS 安装包）
#       release\QuotaGlass-0.1.0-x64-portable.exe （便携版）
```

**方式 B：GitHub Actions**：`.github/workflows/build-windows.yml`（`windows-latest`：`npm ci` → typecheck → test → build → electron-builder → 上传 artifact）。把项目推到 GitHub，Actions 页手动运行 `build-windows`，或打 `v*` 标签触发。

**方式 C：在 Linux 上交叉构建**（本交付物就是这样构建的）：需要 wine（NSIS 要运行 32 位的卸载器生成器）。Ubuntu 24.04：

```bash
sudo dpkg --add-architecture i386 && sudo apt-get update
sudo apt-get install -y --no-install-recommends wine wine64 wine32:i386
npm ci && npm run build
DISPLAY=:1 WINEDEBUG=-all npx electron-builder --win nsis --x64 --publish never
```

没有 wine 时会报 `spawn wine ENOENT`；只装 wine64 不装 wine32 会报 `syswow64 ... c0000135`。

安装包未签名；要消除 SmartScreen 警告需要购买代码签名证书并配置 `CSC_LINK` / `CSC_KEY_PASSWORD`。

环境变量（调试）：`QG_USER_DATA=<dir>` 独立数据目录；`QG_MOCK_ALL=1` 全部 mock；`QG_DEMO=1` 演示窗口；`QG_NO_GPU=1` 关硬件加速（虚拟机）。Linux 容器内需加 `--no-sandbox`。

测试钩子（仅 `QG_TEST_HOOKS=1` 时生效，正式使用不要设置）：`QG_FAKE_SITE=http://127.0.0.1:8765` 把登录页指向 `node scripts/fake-site.mjs 8765` 起的本机替身站点；`QG_BROWSER_ARGS` 给被启动的浏览器追加参数（如 `--no-sandbox`）；`QG_NO_BROWSER=1` 假装没装浏览器。

## 代码结构

```
src/main/        主进程：index.ts(窗口/托盘/通知) manager.ts alertService.ts platform.ts autostart.ts store.ts providers/
src/main/browser/ 浏览器登录：locate.ts(找 Edge/Chrome) cdp.ts(最小 CDP 客户端) login.ts(启动+轮询) session.ts(读/写会话、无头刷新)
src/main/grokScrape.ts  与驱动方式无关的 Grok 仪表盘抓取；web.ts 内嵌窗口兜底
src/shared/      纯逻辑与类型：alerts.ts(阈值状态机) alertText.ts catalog.ts(指标目录/设置迁移) i18n.ts types.ts sessionImport.ts(粘贴识别)
src/renderer/    React UI：App.tsx components/(Card Settings …)
test/            providers / alerts / platform / browser / cdp(集成) / scrape / sessionImport / i18n 测试
scripts/fake-site.mjs  本机替身登录站点（测试与演示用）
electron-builder.yml  .github/workflows/build-windows.yml
```

## 下一步建议

1. 用真实账号走一遍 DeepSeek/Grok 浏览器登录与解析（重点看无头刷新会不会被 Cloudflare 再次拦截），把脱敏后的真实响应加入 fixtures。
2. 在 Windows 11（22H2+）与 Windows 10 实机验证材质、圆角、托盘、通知、开机自启、贴桌面。
3. 代码签名与自动更新。
