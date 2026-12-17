# GitHub 上传步骤

仓库已创建：[https://github.com/wangruonan333/tidal-archive-cg2026](https://github.com/wangruonan333/tidal-archive-cg2026)，当前为 **Private**。仓库内容由本项目整理上传；再次更新可参考下列步骤。若评阅人或队友需要访问，请在 Settings → Collaborators 中邀请其 GitHub 账号。

## 用网页上传（最简单）

1. 登录 GitHub 后进入仓库 `tidal-archive-cg2026`。
2. 选择 **Add file → Upload files**。
3. 把解压后的项目包里所有文件和文件夹拖入上传区；确认根目录能看到 `index.html`、`src`、`web`、`scripts`、`docs`、`README.md`、`package.json`、`package-lock.json`。
4. 提交说明填写 `Add Tidal Archive CG final project`，点击 **Commit changes**。
5. 仓库首页确认目录、README 和离线作品都已出现。

不要只上传压缩包本身；GitHub 应显示解压后的项目文件树。不要上传 `node_modules`、`.git`、日志、缓存、个人环境路径或工作区临时文件。

## 用 Git 命令上传

在解压后的项目根目录执行（把 URL 换成创建仓库后 GitHub 显示的地址）：

```bash
git init
git add .
git commit -m "Add Tidal Archive CG final project"
git branch -M main
git remote add origin https://github.com/wangruonan333/tidal-archive-cg2026.git
git push -u origin main
```

项目汇报 PDF 与 PPTX 已放入 `docs/`；演示视频需按汇报脚本实际录制后，再追加到仓库或按课程平台要求单独提交。

