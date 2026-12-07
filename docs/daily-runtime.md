# 听后练习与 runtime

听力交卷后可异步生成阅读、主题交流与写作练习，Part 1–4 为应用内渐进练习策略（不代表官方评分，暂不提供发音评分）。

## 本机启用

1. 安装依赖：`uv sync --locked --project services/learning`
2. 按 `services/learning/.env.example` 创建 `.local/learning.env`（权限 `600`，`IELTS_RUNTIME_TOKEN` 至少 32 字符）
3. 运行 `npm run dev:daily`（仅用原创材料可加 `-- --demo`）；在线部署与数据库配置见 [API 说明](../services/api/README.md)
