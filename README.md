# ZreadDownloader

一个通用的 Zread 页面下载器，专门用于下载 zread.ai 等基于 Next.js 的文档站点，支持 JS 渲染后的完整内容抓取。目前复刻80%程度，只有代码预览功能暂时没跟踪实现。

## 功能特性

- ✅ 自动解析目录树（从 `__NEXT_DATA__` 或 DOM 菜单）
- ✅ 支持多语言（中文/英文）
- ✅ 修复内部链接为本地相对路径
- ✅ 等待 JS 渲染，确保源码引用等动态内容
- ✅ 使用 Stealth 插件绕过机器人检测
- ✅ 通用配置，易于适配其他项目

## 安装

```bash
npm install
```

## 使用

```bash
npm run download
# 或
node save-zread.js
```

## 输出结构

下载完成后，默认目录结构（根据 zread.ai 结果）可能会包含多层子路径：

```
zread-offline/
├── instructkr/
│   └── claude-code/
│       └── zh/
│           ├── index.html
│           ├── 1-overview.html
│           ├── 2-quick-start.html
│           ├── 10-slash-command-registry.html
│           ├── ...
│           └── 29-feature-flags-and-dead-code-elimination.html
└── _next/
    ├── static/
    │   ├── chunks/...
    │   ├── css/...
    │   └── media/...
    └── ...
```

- `instructkr/claude-code/zh/`：页面内容文件（当前示例为中文文档）。
- `_next/`：静态资源（JS/CSS/media）跟随原站 Next.js 结构。
- 所有页面内容已将内部链接改为相对路径、资源链接已本地化。
- 如需改变输出目录，修改 `save-zread.js` 中的 `config.outDir`。



## 配置

编辑 `save-zread.js` 中的 `config` 对象：

- `baseUrl`: 目标站点 URL
- `langs`: 语言列表
- `outDir`: 输出目录
- `waitMs`: JS 加载等待时间

## 适配其他项目

1. 修改 `config.baseUrl`
2. 如果目录解析逻辑不同，调整 `pages` 获取部分
3. 修改 `fixLinks` 函数中的链接前缀匹配

## 绕过机器人检测

脚本使用了 `puppeteer-extra-plugin-stealth` 来模拟真实浏览器行为：

- 随机延迟请求
- 更真实的 HTTP 头部
- 浏览器指纹伪装
- 检测 Cloudflare 挑战并等待

如果仍然遇到问题，可以：

1. 使用代理服务器
2. 降低并发请求频率
3. 手动在浏览器中完成验证后使用 cookies

## 依赖

- puppeteer: 浏览器自动化
- puppeteer-extra: Puppeteer 增强
- puppeteer-extra-plugin-stealth: 反检测插件
- cheerio: HTML 解析和修改
- fs-extra: 文件系统操作

## 注意事项

- 请遵守目标站点的使用条款
- 下载速度受网络和站点限制
- 如遇到 Cloudflare 防护，可调整 User-Agent 或添加延迟