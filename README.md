# NorthTock

Android 本地任务与提醒工具。先记下想法，计划明确后再转成任务。跨日的安排会留在日历里，做完后可以按周或按月回顾。

[**下载 Android 安装包**](https://github.com/NorthCape3179/NorthTock/releases/latest)　·　[演示视频](https://github.com/NorthCape3179/NorthTock/releases/download/v0.10.3/NorthTock-Demo.mp4)　·　[中文字幕](docs/NorthTock.zh-Hans.srt)　·　[宣传海报](docs/images/poster.png)

[![NorthTock 功能演示，点击获取带中文配音和字幕的演示视频](docs/images/cover.png)](https://github.com/NorthCape3179/NorthTock/releases/download/v0.10.3/NorthTock-Demo.mp4)

## NorthTock 功能与使用演示

点击封面获取 1 分 43 秒的竖屏视频。操作界面全宽显示，配有中文语音、字幕和点击提示。

| 时间 | 功能 | 你可以看到 |
| --- | --- | --- |
| 00:05 | 首页时间线 | 按日期查看待办，区分同一任务的开始、定时和截止时间 |
| 00:15 | 子任务与时长 | 勾选步骤，填写天、小时和分钟，自动计算截止时间 |
| 00:30 | 提醒与桌面小组件 | 设置提前提醒，找到日历授权入口和两种小组件的预览入口 |
| 00:47 | 日历与延期 | 查看跨日任务，快速延期或自定义新的时间 |
| 01:07 | 随手记 | 把笔记转成任务，保留标题和内容 |
| 01:17 | 时间回顾 | 按周或月查看完成量、延期次数和按时完成率 |
| 01:27 | 外观 | 切换深色模式，查看夜间灯塔与进度帆船 |

演示使用 v0.10.3 APK 内的界面，在移动端尺寸的浏览器中录制。任务、日期和本地数据接口采用模拟数据，配音由语音合成生成。日历授权和桌面小组件展示到设置入口，未录制系统通知或桌面操作。

## 日常使用

| 时间线 | 日历 | 时间回顾 | 夜间 |
| --- | --- | --- | --- |
| ![多时间分行](docs/images/home.png) | ![日历中的跨日任务](docs/images/today.png) | ![周回顾](docs/images/week.png) | ![夜间灯塔](docs/images/night.png) |

- **时间线**　同一张任务卡里的开始、定时和截止时间分行显示。两行色条分别表示难度和紧急程度。
- **项目与子任务**　按项目归类，打开任务就能勾选子任务。清单全部勾选后仍可自行决定何时完成整项任务。
- **随手记**　记录文字和照片，之后转成任务并回看原笔记。
- **[系统日历同步](docs/images/calendar.png)**　授予日历权限，选择接收日历并开启同步。调整任务时间后，对应的日历提醒也会更新。设置截图使用示例数据。
- **提醒**　支持定时、循环和截止时间。截止前 30 分钟提醒，可额外选择提前一天提醒。实际到达取决于系统日历和通知设置。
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
