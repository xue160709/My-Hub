# Chrome 本地推理检查

在项目根目录运行以下命令。生成的 smoke.js 仅用于本地回归。

```sh
node_modules/.bin/esbuild tools/model-check/smoke.ts --bundle --outfile=tools/model-check/smoke.js
node_modules/.bin/esbuild tools/model-check/chinese.tsx --bundle --outfile=tools/model-check/chinese.js
python3 -m http.server 49632 --bind 127.0.0.1 --directory tools/model-check
```

- [接口状态](http://127.0.0.1:49632/apis.html) 查询中英文及其他浏览器 AI 接口。
- [模型下载和英文测试](http://127.0.0.1:49632/) 可触发数 GB 的模型下载。
- [书签建议回归](http://127.0.0.1:49632/smoke.html) 使用项目模型服务，验证单条和批量建议。使用独立的本地网页和合成书签，不读写扩展数据。预期 React 文档归到 Development，乐理课程归到 Music。标签措辞可能变化。

网页检测不能替代在已加载的扩展内验证弹窗和书签写入。

[中文书签回归](http://127.0.0.1:49632/chinese.html) 使用实际设置组件、添加表单和批量服务，书签树为只读示例。先检查本地模型、中译英和英译中，按需分别准备。在「标签和文件夹」中核对 React 和编程开发，再批量分析五条示例，检查中英文标签、分类和计时。重复点击可验证本页内存缓存。刷新页面清空缓存。请勿在这里保存书签。
