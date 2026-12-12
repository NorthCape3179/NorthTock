# NorthTock

Android 本地任务与提醒工具。先记下想法，计划明确后再转成任务。跨日的安排会留在日历里，做完后可以按周或按月回顾。

[**下载 Android 安装包**](https://github.com/NorthCape3179/NorthTock/releases/latest)　·　[演示视频](https://github.com/NorthCape3179/NorthTock/releases/download/v0.10.3/NorthTock-Demo.mp4)　·　[中文字幕](docs/NorthTock.zh-Hans.srt)　·　[宣传海报](docs/images/poster.png)

[![NorthTock 功能演示，点击获取带中文配音和字幕的演示视频](docs/images/cover.png)](https://github.com/NorthCape3179/NorthTock/releases/download/v0.10.3/NorthTock-Demo.mp4)

## 明天交节目单，排练室还没订

视频用一场社团演出串起两件待办。点击上方封面可获取 1 分 26 秒的演示。部分浏览器会直接下载 MP4。

| 片段 | 操作 | 预期结果 |
| --- | --- | --- |
| 00:08　预约排练室 | 打开随手记，点「转为任务」，添加确认人数、提交申请两项子任务 | 原笔记保留，标题和人数带入任务。勾选后从 1/2 变为 2/2，再标记整项完成 |
| 00:33　检查跨日安排 | 打开 12 月 12 日的日历，查找 11 日开始、13 日截止的节目单 | 中间这天仍显示「进行中」 |
| 00:43　演出改期 | 将节目单从 12 月 13 日 18:00 延后 3 天 | 确认前预览新时间，确认后时间线显示 12 月 16 日 18:00 |
| 00:57　查看结果 | 打开时间回顾，查看本周并切换至本月 | 预约出现在完成列表，延期计入本周，按时率只统计有截止时间的完成任务 |
| 01:12　切换外观 | 从首页右上角进入设置，选择深色 | 页面切换深色，夜间首页显示灯塔夜景 |

录制使用 v0.10.3 APK 内的界面代码，在移动端尺寸的浏览器中操作。日期、任务和本地数据接口采用演示环境。视频使用合成中文配音和内嵌字幕，未录制系统通知或桌面小组件。

## 日常使用

| 时间线 | 日历 | 时间回顾 | 夜间 |
| --- | --- | --- | --- |
| ![多时间分行](docs/images/home.png) | ![进行中的节目单](docs/images/today.png) | ![周回顾](docs/images/week.png) | ![夜间灯塔](docs/images/night.png) |

- **时间线**　同一张任务卡里的开始、定时和截止时间分行显示。两行色条分别表示难度和紧急程度。
- **项目与子任务**　按项目归类，打开任务就能勾选子任务。清单全部勾选后仍可自行决定何时完成整项任务。
- **随手记**　记录文字和照片，之后转成任务并回看原笔记。
- **提醒**　支持定时、循环和截止时间。需要系统日历提醒时，在设置里授权日历并选定接收日历。截止前 30 分钟提醒，可额外选择提前一天提醒。实际到达取决于系统日历和通知设置。
- **桌面小组件**　长按 Android 桌面空白处，搜索 NorthTock，选择「今日任务」或「近期截止」。组件会显示任务标题和时间。
- **时间回顾**　查看完成数、按时完成率和延期次数。只统计有记录且仍保留的完成任务。撤销完成会移除对应完成记录。

## 安装与数据

支持 Android 8.0 及以上。请从 [Releases](https://github.com/NorthCape3179/NorthTock/releases) 下载 APK。更新请使用相同签名的版本覆盖安装。卸载或清除应用数据会丢失本地记录，目前没有应用内完整备份与恢复功能。

任务和随手记保存在设备上。日历权限按需授权，开启后相关事件会写入所选系统日历。如果该日历启用了云同步，事件可能同步至对应账号。日历事件不能用来恢复全部任务、笔记和照片。

## 从源码构建

在 Windows 上准备 PowerShell 7、JDK 17、Android SDK Platform 35 和 Build Tools 35，确保 JDK 的 bin 目录在 PATH 中。设置 ANDROID_HOME，或直接传入 SDK 路径。

```powershell
pwsh -File ./scripts/build.ps1 -SdkPath "$env:ANDROID_HOME"
```

输出位于 `target/android-app/`。首次构建会在 `%LOCALAPPDATA%\NorthTock\LocalSigning` 生成本地签名文件和密码。请妥善保存，切勿提交。自建版本的签名与发布包不同，请使用独立测试设备或模拟器，避免因卸载正式版而丢失数据。

- `android-app/src/main/java` 包含本地存储、日历、照片和小组件逻辑。
- `android-app/src/main/assets` 包含界面、交互和字体资源。
- `android-shared` 包含系统日历适配代码。`js/home-greeting.js` 在构建时随界面一起打包。

霞鹜文楷轻便版字体遵循 [SIL Open Font License 1.1](android-app/src/main/assets/LXGWWenKaiLite-OFL.txt)。
