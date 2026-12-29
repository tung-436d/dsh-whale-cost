# 小鲸鱼记账 × OpenDesign

点击 DeepSeek Harness 桌面版右下角的鲸鱼娘，第一个气泡以「额度来源：你的 OpenDesign 套餐」为标题，显示 **5 小时剩余额度、每周剩余额度、独立钱包余额**。底部沿用小鲸鱼原有的 **峰 / 谷标记和逐秒倒计时**，显示 DeepSeek 计价时段。OpenDesign 额度的重置时间可在 **鲸鱼娘菜单 → 小鲸鱼记账** 查看。点 **刷新** 会同时更新额度和原有模型列表。

默认气泡保留后续点击的随机内容和任务提醒。已经保存的自定义气泡优先使用原有设置。自定义时可以在文本模块末尾放入 `{od_source}`、`{od_5h_left}`、`{od_week_left}` 或 `{od_wallet}`，每行使用一个。费用插件只提供额度来源，未提供套餐档位。当接口明确告知没有生效的订阅时，标题会显示「OpenDesign（无订阅）」。低于 10% 的剩余额度显示红色，缺失的读数显示「—」。美元金额保留到分，如果存在更小的非零尾数，也会保留。

这个目录可以单独使用。它基于 [dsh-whale-widget 0.4.3](https://github.com/MeteorNOX/DeepSeek-Balance-Whale-Widget) 构建本地版 `0.4.3-cost.3`，通过 [dsh-cost-meter 1.9.140](https://github.com/Han-1413141/dsh-cost-meter/tree/v1.9.140) 的宿主服务查询当前选中的 OpenDesign 账号。不会修改推理路由或把套餐用量当成钱包消费。

## Windows 桌面版安装

先启动过一次 DeepSeek Harness，确保已有 `desktop` 配置。在此目录打开 PowerShell，等正在运行的任务结束，正常退出 DSH，然后执行

```powershell
.\install.ps1
```

重新打开 DSH。安装脚本使用桌面版自带的 Node.js、DSH CLI 和系统 tar，下载并校验原版小鲸鱼的 SHA-512，在本机生成安装包，然后把两个插件装到同一个 `desktop` 配置。自定义安装位置可传 `-AppDir`。已缓存费用插件及依赖时，可用 `-Offline -SourceArchive <原版小鲸鱼的本地 tgz 路径>`。

安装包保存在桌面配置的 `whale-cost` 目录。请保留当前引用的 tgz。插件市场更新原版小鲸鱼会替换本地版，重新运行安装脚本即可恢复集成。该脚本没有为独立 Web 配置安装插件。

## 第一次使用

1. 在小鲸鱼记账点 **一键获取额度凭据**，到浏览器批准设备授权。已有凭据但未启用时可直接点 **启用额度**。
2. 手动设置时，打开 **设置 → 费用 → 额度 → OpenDesign**，使用完整 Cookie 或 Control Key。工作区 ID 可留空以自动读取。推理 API Key 无法查询额度，用户 ID 不能代替工作区 ID。详见[费用插件的授权说明](https://github.com/Han-1413141/dsh-cost-meter/blob/v1.9.140/docs/opendesign-billing.md)。
3. 已有名称为 `open-design`、余额地址指向官方 `amr-api.open-design.ai` 的旧模型会沿用原有模型 ID、提醒、预算和手动额度。账单卡片取代该模型的旧余额查询。没有这条记录也能查看公共卡片。卡片与费用插件共用当前选中的账号，未做多账号合计。
4. 旧模型的气泡可以选择「额度」或「余额」。`{plan}` 表示已用比例，`{plan_left}` 表示剩余比例，`{plan_reset}` 表示重置倒计时。今日会话估算仍按小鲸鱼的本地事件统计，不从美元钱包差额反推。预算币种不同可在「模型 / 单价」配置汇率。

某个窗口或钱包查询失败时会保留另一侧能读到的数值。钱包为零会显示真实金额，缺失值显示「—」。预检接口提供的备用余额标注「预检」。卡片仅展示本地化的状态提示，不转发费用插件账本、凭据、工作区 ID 或原始报错。

## 开发和验证

`build.mjs` 从固定版本原包生成本地 tgz。构建过程中要求每个修改点唯一匹配，并对生成的脚本执行语法检查。`open-design.mjs` 负责数据转换，`panel.js` 嵌入小鲸鱼的页面闭包。

使用 Node.js 24，在本目录执行

```powershell
node --test test.mjs
$env:TEST_MODULES = Join-Path $env:USERPROFILE '.dsh\profiles\desktop\node_modules'
node --test test.mjs
node ui-test.mjs
```

第一条运行纯函数测试。设置 `TEST_MODULES` 后会额外验证真实插件的额度解析和小鲸鱼路由，使用隔离目录与模拟响应。界面测试使用费用插件带的 playwright-core 和本机 Chrome，可通过 `CHROME_PATH` 指定浏览器。所有测试均不需要登录或调用真实模型。

## 恢复

每次安装前会把现有 `package.json`、`pnpm-lock.yaml` 和 `pnpm-workspace.yaml` 复制到桌面配置下带时间戳的 `whale-cost/backup-*` 目录。只需恢复上游小鲸鱼时，退出 DSH 后执行以下命令并重新打开应用。其他插件及费用数据保持不变。

```powershell
$cli = Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd'
& $cli plugin --profile desktop add --save-exact dsh-whale-widget@0.4.3
```

本目录只提供集成代码及构建流程。上游代码的 MIT 许可、图像与音效的来源说明保留在本机构建包内，参见[小鲸鱼素材说明](https://unpkg.com/dsh-whale-widget@0.4.3/PROVENANCE.md)。
