## My Hub · 浏览器新标签页与智能书签

My Hub 将浏览记录、书签、标签和网页组合放在新标签页。搜索、收藏和组合管理无需 AI。开启 AI 后，可用自选 API 或 Chrome 本地模型整理书签。

### 主要特性

- 统一搜索：在首页实现“全局搜索”，并行检索浏览历史与书签（含标签），结果合并展示。
- 收藏增强：为书签引入标签系统（IndexedDB 存储），支持批量移动、加标签、删除与文件夹管理。
- 历史视图按日期与小时分组，支持日期切换、搜索、滚动加载、批量删除和转为书签。
- 首页按近 14 天同一时段的访问天数推荐网页。网页组合支持手动填写或从当前窗口导入。
- 窄窗口使用顶部导航和可展开文件夹，卡片网格随内容区宽度调整。
- AI 自动整理：调用 Gemini Nano 或云端 LLM，为书签生成新的文件夹结构，预览后可一键应用。
- 新标签页覆盖：自定义 `New Tab` 页（首页/历史/收藏/设置）。
- 多浏览器构建：区分 Chrome（MV3 service worker）与 Firefox（脚本后台）输出目录。

### 技术栈

- 构建：Vite 6、`@crxjs/vite-plugin`
- 前端：React 19、TypeScript 5、Tailwind CSS 4
- API：`chrome.bookmarks`、`chrome.history`、`chrome.permissions`
- 存储：IndexedDB（标签）、localStorage（LLM 设置）

### 目录结构（部分）

```text
src/
  pages/
    background/              # 后台脚本（事件与同步）
    newtab/                  # 新标签页（首页/历史/收藏/设置）
    popup/                   # 快捷添加书签弹窗
    options/                 # 扩展设置页
  components/                # 通用 UI 组件（搜索框、选择栏、树等）
  services/                  # 业务服务（llmService 等）
  lib/                       # 工具与提示词（llmUtils、prompts）
  db/                        # IndexedDB 读写（bookmark_tags）
  data/                      # 模型与服务商清单（PROVIDERS）
```

### 脚本命令

```bash
# 开发（Chrome）
npm run dev           # 或 npm run dev:chrome

# 开发（Firefox）
npm run dev:firefox

# 检查与回归测试，建议使用 Node 20 或更新版本
npm run typecheck
npm test

# 构建产物
npm run build         # 等价于 build:chrome
npm run build:chrome
npm run build:firefox
```

开发模式下，构建产物输出至 `dist_chrome/` 或 `dist_firefox/`；在浏览器扩展管理页选择“加载已解压的扩展”，分别指向对应目录即可热更新调试。

### 加载与调试

1. 运行开发脚本（见上）。
2. Chrome 打开 `chrome://extensions`，开启“开发者模式”，点击“加载已解压的扩展”，选择项目下的 `dist_chrome/`。
3. Firefox 打开 `about:debugging#/runtime/this-firefox`，选择“临时加载附加组件”，选择 `dist_firefox/manifest.json`。

### 权限说明（manifest）

- `history`：用于检索与删除历史记录。
- `bookmarks`：用于读取、创建、移动与删除书签与文件夹。
- `activeTab` 供工具栏收藏弹窗获取当前网页。仅在导入当前窗口时请求可选的 `tabs` 权限。
- Chrome 版本使用 [favicon 接口](https://developer.chrome.com/docs/extensions/how-to/ui/favicons) 读取浏览器图标。取不到图标时显示首字母，插件不会向第三方图标服务提交访问过的域名。
- 仅在点击「显示剪贴板中的链接」时尝试读取剪贴板。
- 获取模型、测试连接或启用配置时，向浏览器[申请所选站点的访问权限](https://developer.chrome.com/docs/extensions/reference/api/permissions)。扩展没有向所有网页注入内容脚本。删除配置只清除本机配置，浏览器已授予的权限可在扩展的站点访问设置中另行管理。升级后或撤销权限后若提示未授权，可在模型设置中重新测试连接。

### 绑定 API

1. 从新标签页进入「设置 → AI 模型」，也可以使用扩展的「选项」或收藏弹窗的「模型设置」。
2. 如果「仅使用 Chrome 本地模型」已开启，先关闭它。选择服务商或「＋ 自定义接口」。预设包括 OpenAI、DeepSeek、Anthropic、Gemini、阿里云百炼（北京）、硅基流动、OpenRouter 和 Ollama。
3. 填写对应的 API Key。通过「获取模型列表」选择适合文本生成的模型，或直接填写服务商提供的模型 ID。模型清单以账号实际可用模型为准。列表请求失败不影响手动填写。
4. 核对显示的请求地址并点击「测试连接」。测试只发送简短指令，不发送书签，服务商可能计费。点击「保存并启用」后，新请求将使用此配置。测试不自动切换模型。
5. 另一个网关或第二套账号可使用新的自定义接口。每次仅保存当前选中的配置。未保存的草稿在关闭设置时丢弃。更换自定义地址后需要重新填写密钥。

| 接口协议 | 基础地址示例 | 自动拼接的请求路径 |
| --- | --- | --- |
| OpenAI Chat Completions | `https://api.example.com/v1` | `/chat/completions` |
| OpenAI Responses | `https://api.example.com/v1` | `/responses` |
| Anthropic Messages | `https://api.example.com/v1` | `/messages` |

- 只填写带协议的域名时默认补上 `/v1`。粘贴标准完整地址后会按请求路径自动识别协议。自定义网关若使用非标准路径，请勾选「原样使用地址」，填写完整地址及模型 ID。
- 远程接口要求 HTTPS。Ollama 默认使用 `http://localhost:11434/v1`。本机服务也可使用 `http://127.0.0.1:端口/v1`，允许留空密钥。请勿把密钥嵌入地址或查询参数。
- Chat Completions 与 Responses 使用 Bearer，Messages 使用 `x-api-key`。其他鉴权方式需要使用兼容网关。流式响应通过 SSE 解析，网关不支持流式请求时可以关闭。文件夹结构始终请求完整结果。
- 旧版 SiliconFlow、OpenRouter、自定义完整网址及本地开关在读取时迁移，下次保存写入新版结构。配置和密钥以明文保存在扩展本机 localStorage 中，不随书签导出。请使用独立、受限额度的密钥。
- AI 建议可能向选择的服务商发送书签标题、网址、标签和文件夹信息。「通用与数据 → 自动建议标签和文件夹」默认关闭，仅在添加时生效。编辑已有书签时需要主动点击「AI 生成标签」。两处都可以取消生成。
- 「生成文件夹结构」预览后仅补充目录，不移动书签。「整理书签与标签」按批次分析根目录书签，核对并确认后才会移动书签或追加标签。导出 HTML 只做备份。

### Chrome 本地模型

在「AI 模型 → 检测与下载」中测试模型，首次下载可能需要数 GB。开启「仅使用 Chrome 本地模型」立即生效，无需密钥，失败时不会回退到 API。旧版本地优先开关会沿用为仅本地模式。本地提示和新标签使用英文，中文内容能否处理取决于 Chrome 的支持情况。

独立检测可运行 `python3 -m http.server 49632 --bind 127.0.0.1 --directory tools/model-check`，访问 `http://127.0.0.1:49632/apis.html` 查询网页接口状态，访问根页面测试示例。

### 浏览器回归

浏览器测试依赖单独安装，不随扩展打包。测试使用临时浏览器配置、合成书签与历史、本机模拟接口，覆盖三种协议、跨窗口切换、错误重试和 9 种窗口尺寸。

```bash
npm ci --prefix tests/browser
tests/browser/node_modules/.bin/playwright install chromium
npm run build
npm run test:browser
```

已有 Chrome for Testing 时可跳过浏览器下载，用 `CHROME_BIN` 指定可执行文件路径。测试仅在临时副本中预授 `http://127.0.0.1/*`，不改变发布清单。原生站点授权弹窗与真实服务商账号需要另行验证。

### IndexedDB（书签标签）

- DB：`ChromeHistoryDB`，Store：`bookmark_tags`，主键：`url`
- 能力：批量更新/删除、全量清空、按 URL 读写
- 映射维护：后台脚本维护 `id → url` 映射，处理 URL 变更与文件夹递归删除时的数据迁移与清理。

### 统一搜索（Global/Home）

- Hook：`src/hooks/useGlobalSearch.ts`
- 策略：并行查询 `chrome.history.search` 与本地书签（含标签），合并结果并轻量排序，保证输入时的实时反馈。

### 构建配置

- 基础：`vite.config.base.ts`（React/Tailwind/路径别名、本地化开关）
- Chrome：`vite.config.chrome.ts`（MV3 service worker）、输出 `dist_chrome/`
- Firefox：`vite.config.firefox.ts`（脚本后台）、输出 `dist_firefox/`
- 可选本地化：`src/locales`，将 `vite.config.base.ts` 中 `localize` 置为 `true` 可启用。

### 常见问题（FAQ）

- Gemini Nano 提示不可用：确认 Chrome 是否支持 Prompt API，或在明确允许云端处理书签后关闭“仅使用 Chrome 本地模型”并配置服务商。
- 云端 SSE 流式解析失败：检查 Base URL、模型与 API Key 是否匹配，或关闭“流式”改为非流式获取完整内容。
- Firefox 调试：本仓库为 MV3 定制，Firefox 端使用脚本后台；如遇兼容性问题请优先在 Chrome 验证逻辑。

### 贡献与规范

- TypeScript 强类型、避免 `any`；控制流采用早返回，尽量浅层嵌套。
- 提交前建议运行 ESLint；保持文件风格与现有代码一致。

### 许可与致谢

- 许可：MIT（见 `LICENSE`）。
- 致谢：项目起源于 `vite-web-extension` 模板，并基于其进行大量功能扩展与重构。


