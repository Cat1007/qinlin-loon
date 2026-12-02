# 亲邻开门 · Loon 插件（door.test）

官方 App 的开屏广告 → 等跳转 → 找门 → 点开门，压成**桌面点一下**的静默开门。

界面由 Loon 在虚拟域名 `http://door.test/` 上直接吐出，Safari「添加到主屏幕」后就是全屏独立 App；开门请求由 Loon 脚本按协议**重新签名**，页面里**永远看不到 sessionId**。后台 cron 每 6 小时静默续期，你打开时永远是「已经能用」的状态。

![深色界面](assets/preview-dark.png)

## 功能

- **一屏搞定**：收藏的门排成宫格（整块热区，星标叠在右上角），其余门是紧凑列表；点哪块都开门。
- **后台静默续期**：插件里内置两条后台任务 —— `cron "7 */6 * * *"` 每 6 小时访问 `personal/info` 续会话，顺手刷新门列表；`network-changed` 换网络时也补一次。
- **会话自动接管**：你用官方 App 登录时，插件从响应里顺手截下新 sessionId，这边就不会莫名失效。
- **本地缓存**：门列表存在 Loon 持久存储里，断网也能看到门形。
- **双主题**：跟随系统浅色/深色，无框架、无外链，全部内联。

协议来自 [吾爱破解 #2137300](https://www.52pojie.cn/thread-2137300-1-1.html)：`POST /api/open/doorcontrol/v2/open`，参数全在 query、body 为空，`sign = MD5(升序 k=v + "&key=qiAnlPinP").toUpperCase()`，token 即完整 `app:<32hex>`。

---

## 安装（演示模式，先验证链路）

演示模式只返回假门，**不会碰真实门锁**。

1. Loon → 配置 → 插件 → `+` → 填：
   ```
   https://raw.githubusercontent.com/Cat1007/qinlin-loon/main/plugin/qinlin-door.lpx
   ```
   （或下载 [plugin/qinlin-door.lpx](plugin/qinlin-door.lpx) 导入）
2. 插件默认启用、**演示模式 开**。
3. Safari 打开 **`http://door.test/`**（是 http，不是 https，也不要加 www）。
4. 分享 → **添加到主屏幕**，打开「作为网页 App 打开」。
5. 点门 → 「已开门 · 演示回包」，链路通了。

打不开就查：Loon 在跑、插件启用、Safari 没把地址升级成 https。

### 插件写法（对着官方 `docs/cn/plugin.md` 抄的）

```ini
[host]
door.test = 127.0.0.1

[rewrite]
^https?:\/\/door\.test\/ <脚本URL> tag=亲邻开门, requires-body=true, timeout=30

[script]
cron "7 */6 * * *" script-path=<脚本URL>, timeout=60
network-changed script-path=<脚本URL>, timeout=30

[mitm]
hostname = door.test, mobileapi3.qinlinkeji.com
```

四条不能破的规矩，破一条这插件在配置页里就只剩「Host Map / 主机名 / 脚本」三个坑位，Rewrite 整段消失：

1. **节名必须小写**：`[host]` `[rewrite]` `[script]` `[mitm]`。官方插件文档就是这么写的，大写变体 `[Host]` `[Rewrite]` `[MITM]` 在插件解析器里会被丢掉。
2. **脚本不内联**：不要写 `[Script:xxx.js]`，要写成 `[script]` 里的 `script-path=<URL>`。
3. **不用 `DOMAIN,…,REJECT`** 拦截：会在规则层掐断连接，Safari 只会转圈。
4. **不用 `.local`**：iOS 优先 mDNS，Loon 可能拿不到这个域名。

复写先于规则匹配执行，所以就算域名被分流到兜底策略，只要 Rewrite 命中就一定会被截下来。

## 切到真实开门

live 需要三个客户端内置的**协议常量**（不是用户凭据）。它们与 MIT 开源客户端 [Presley-Liang/QinlinOpen](https://github.com/Presley-Liang/QinlinOpen) 的 `QinlinApi.kt` 一致：

| 常量 | 值 | 用途 |
|---|---|---|
| `appId` | `gbDjIZQSOpCMX49P` | 短信接口签名 |
| `appSecret` | `OKFoQ9MmNXQtcyXROo4PnaFkfDPTHuDg` | 短信接口签名 |
| `aesKey` | `FBC213C4C7BEEBD2AA4EDBF0F681C41B` | AES-128-ECB 加密登录的 `mobile` |
| `signingSalt` | `qiAnlPinP` | 请求签名盐 |

仓库里的 `scripts/qinlin-primitive.js` 已经按 live 模式构建（含上述常量）；`config.local.json` 是可覆盖它们的入口：

```bash
cp config.local.example.json config.local.json   # 想改常量时
node build.js                                    # 重新生成 plugin + scripts
```

装好后在插件设置里把 **演示模式关掉**，页面里用手机号 + 短信验证码登录一次即可。之后每 6 小时的 cron 会替你看住会话。

> 常量随官方版本变化，若某天登录返回签名错误，按 [QinlinOpen](https://github.com/Presley-Liang/QinlinOpen) 的最新值更新 `config.local.json` 重新构建。

---

## 工作流程

```
Safari / 主屏幕 App
  │ GET  http://door.test/           → Loon 内联 HTML（CSS/JS/图标全内联）
  │ GET  http://door.test/api/state  → 本地状态：会话、缓存门列表、收藏
  │ POST http://door.test/api/open   → Loon 现签现发，真正 POST 到 mobileapi3.qinlinkeji.com
  │ POST http://door.test/api/fav    → 收藏 / 取消收藏，写 Loon 持久存储
  ▼
Loon Script · cron "7 */6 * * *"
  └ 每 6 小时：personal/info 续期（滑动过期）+ 超过 30 分钟未刷新则重拉门列表
```

关键设计：
- **页面与凭据隔离**：前端只与 `door.test` 通信（CSP `connect-src 'self'`），sessionId 只存在 Loon 的持久存储里。
- **同门去重**：1.6 秒内重复点同一扇门只发一次，防手抖。
- **Service Worker 只缓存壳**：`/api/` 永不进缓存，开门永远实时签名。

## 仓库结构

```
build.js                     构建单文件脚本 + .lpx，并跑两轮自检
plugin/qinlin-door.lpx       ★ 给 Loon 的插件（自包含）
scripts/qinlin-core.js       纯函数：签名 / AES / 门列表归一化 / 静态页渲染
scripts/qinlin-api.js        Loon 接口层：签名请求、状态、路由、cron、截图
src/index.template.html      iOS PWA 骨架
src/app.css / src/app.js     界面与交互（无框架）
src/sw.js                    Service Worker（只缓存壳）
test/protocol.test.js        离线自检：真实样本验签 / FIPS-197 AES 向量 / 门列表变体
preview/server.js            本地预览，跑的就是插件里那份脚本
```

## 本地开发

```bash
npm test                 # 协议 / 边界 / 三时机分派（request·response·cron）用例
node build.js            # 构建 + 自检（含收藏读写）
node preview/server.js   # http://127.0.0.1:8787
```

想更接近真机：`sudo sh -c 'echo "127.0.0.1 door.test" >> /etc/hosts'`，开 `http://door.test:8787`。

## 边界

- 官方 App 与这里共用一条会话，谁后登录谁顶掉谁；插件会自动截下官方 App 的新会话。
- 短信接口有频率限制，别连点。
- 只用于你自己的账号和你有权打开的门口机。
