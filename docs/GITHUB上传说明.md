# 归航版仓库更新说明

本项目同时保留源码与离线成品。提交代码修改时，先运行 `npm ci`、`npm test` 和 `npm run build`，确认根目录的 `app.js` 与 `index.html` 同步更新，再按[验证记录](验证记录.md)检查离线运行。

- 保留 `src/`、`web/`、`scripts/`、`tests/`、依赖锁文件与许可声明。不要提交 `node_modules/`。
- 更新截图时将归航版画面放在 `docs/homecoming/`，并检查 README 中的相对链接。
- 早期汇报和原版截图保留在 `docs/` 与 `docs/screenshots/`。归航版操作见[操作指南](玩法说明.md)。
- 从 Fork 提交改动时，向[原项目](https://github.com/wangruonan333/tidal-archive-cg2026)的 `main` 分支发起合并请求。
