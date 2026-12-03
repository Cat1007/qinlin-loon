#!/usr/bin/env node
'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const ROOT = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.resolve(ROOT, file), 'utf8');
const write = (file, text) => fs.writeFileSync(path.join(ROOT, file), text);
function option(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index < 0) return fallback;
  if (!process.argv[index + 1] || process.argv[index + 1].startsWith('--')) throw new Error('缺少参数：' + name);
  return process.argv[index + 1];
}

const configFile = option('--config', fs.existsSync(path.join(ROOT, 'config.local.json')) ? 'config.local.json' : null);
const cfg = configFile ? JSON.parse(read(configFile)) : {};
const demo = process.argv.includes('--demo');
const host = new URL(option('--base', 'http://door.test')).host;
const repo = (cfg.scriptRepo || 'https://raw.githubusercontent.com/Cat1007/qinlin-loon/main').replace(/\/+$/, '');
const title = cfg.title || '亲邻开门';
const aesKey = !demo && /^[\da-f]{32}$/i.test(cfg.aesKey) ? cfg.aesKey : '';
const appSecret = !demo && /^[\w-]{8,80}$/.test(cfg.appSecret || '') ? cfg.appSecret : '';
const live = Boolean(aesKey && appSecret);
const icon = repo + '/assets/icon-180.png';
const html = read('src/index.template.html')
  .replace(/亲邻开门/g, () => title)
  .replace(/__ICON_URL__/g, () => icon)
  .replace('__STYLE__', () => read('src/app.css'))
  .replace('__APP__', () => read('src/app.js'));
const manifest = JSON.stringify({ name: title, short_name: title.slice(0, 8), lang: 'zh-CN', start_url: '/', scope: '/', display: 'standalone', orientation: 'portrait', background_color: '#F2F2F7', theme_color: '#F2F2F7', icons: [{ src: icon, sizes: '180x180', type: 'image/png', purpose: 'any' }] }, null, 2);
const routeDir = 'scripts/routes';
fs.mkdirSync(path.join(ROOT, routeDir), { recursive: true });
const define = {
  __QINLIN_HOST__: JSON.stringify(host),
  __QINLIN_AES_KEY__: JSON.stringify(aesKey),
  __QINLIN_APP_ID__: JSON.stringify(cfg.appId || 'ql'),
  __QINLIN_APP_SECRET__: JSON.stringify(appSecret)
};
function bundle(name, contents) {
  esbuild.buildSync({ stdin: { contents, resolveDir: ROOT }, outfile: path.join(ROOT, routeDir, name + '.js'), bundle: true, format: 'iife', charset: 'utf8', target: 'safari13', define, legalComments: 'none' });
}

const rules = [];
const hostRE = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function rule(type, name, label, opts = '') {
  rules.push(`${type} script-path=${repo}/${routeDir}/${name}.js, ${opts}timeout=${type.startsWith('cron ') ? 60 : 30}, tag=${title} ${label}`);
}
function request(pattern, name, label, opts) {
  rule('http-request ^https?:\\/\\/' + hostRE + '\\/' + pattern + '(?:\\?.*)?$', name, label, opts);
}
const actions = { state: '状态', sms: '发验证码', login: '登录', logout: '退出', sync: '刷新', fav: '收藏', default: '默认门', open: '开门' };
for (const [name, label] of Object.entries(actions)) {
  const handler = name === 'default' ? 'defaultDoor' : name;
  bundle(name, `import { runAction, ${handler} } from './src/actions.mjs'; runAction(${handler});`);
  request('api\\/' + name, name, label, (name === 'state' ? '' : 'requires-body=true, ') + 'argument=[{demo}], ');
}

function staticRoute(name, pattern, label, status, headers, body) {
  const response = { status, headers: { 'Cache-Control': 'no-store', ...headers }, body };
  write(`${routeDir}/${name}.js`, `(() => {\n  const response = ${JSON.stringify(response)};\n  $done({ response });\n})();\n`);
  request(pattern, name, label);
}

function pageRoute(headers, body) {
  const tag = '"' + createHash('sha256').update(body).digest('hex') + '"';
  write(`${routeDir}/page.js`, `(() => {
  const headers = ${JSON.stringify({ ...headers, 'Cache-Control': 'private, no-cache', ETag: tag })};
  const build = typeof $loon !== 'undefined' && /\\((\\d+)\\)/.exec(String($loon));
  if (!build || Number(build[1]) < 1030) delete headers['Content-Security-Policy'];
  const requestHeaders = $request.headers || {};
  const field = Object.keys(requestHeaders).find(key => key.toLowerCase() === 'if-none-match');
  const method = String($request.method || 'GET').toUpperCase();
  if (field && (method === 'GET' || method === 'HEAD')) {
    const tags = String(requestHeaders[field]);
    if (tags.trim() === '*' || tags.split(',').some(tag => tag.trim().replace(/^W\\//, '') === headers.ETag)) {
      return $done({ response: { status: 304, headers } });
    }
  }
  $done({ response: { status: 200, headers, body: method === 'HEAD' ? '' : ${JSON.stringify(body)} } });
})();\n`);
  request('(?:index\\.html)?', 'page', '页面');
}
const csp = `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' ${new URL(icon).origin}; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;
pageRoute({ 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': csp }, html);
staticRoute('manifest', 'manifest\\.webmanifest', '应用清单', 200, { 'Content-Type': 'application/manifest+json; charset=utf-8' }, manifest);
staticRoute('ui', 'ui\\.svg', '界面图标', 200, { 'Content-Type': 'image/svg+xml' }, read('assets/ui.svg'));
staticRoute('sw', 'sw\\.js', '离线脚本', 200, { 'Content-Type': 'application/javascript; charset=utf-8' }, read('src/sw.js'));
staticRoute('icon', '(?:apple-touch-icon\\.png|icon-180\\.png|favicon\\.ico)', '应用图标', 302, { Location: icon }, '');
staticRoute('not-found', `api\\/(?!(?:${Object.keys(actions).join('|')})(?:\\?|$))[^?]*`, '未知接口', 404, { 'Content-Type': 'application/json; charset=utf-8' }, JSON.stringify({ ok: false, msg: 'unknown api' }));
bundle('background', "import { cronHandler } from './scripts/qinlin-api.mjs'; cronHandler();");
rule('cron "7 */6 * * *"', 'background', '后台续期', 'argument=[{demo}], ');
rule('network-changed', 'background', '换网续期', 'argument=[{demo}], ');

for (const [filename, isTest] of [['qinlin-door.lpx', false], ['qinlin-test.lpx', true]]) {
  write('plugin/' + filename, [
    '#!name=' + title + (isTest ? '(测试)' : ''), '#!desc=通过本人短信验证码登录，页面和接口由 Loon 本地提供。',
    '#!author=LO', '#!homepage=https://github.com/Cat1007/qinlin-loon', '#!icon=' + repo + '/assets/icon-192.png',
    '#!raw-url=' + repo + '/plugin/' + filename, '#!tag=门禁, 社区, 工具', '#!system=iOS, iPadOS', '#!loon_version=3.5.1(983)', '',
    '[Argument]', `demo = switch,${isTest || !live},tag=演示模式,desc=只返回假门，不连接亲邻服务器`, '',
    '[General]', 'bypass-tun =', 'skip-proxy =', 'real-ip =', 'dns-server =', '',
    '[rule]', `DOMAIN,${host},DIRECT`, '', '[host]', host + ' = 127.0.0.1', '', '[script]', ...rules, ''
  ].join('\n'));
}
write('preview/index.html', html);
write('preview/manifest.webmanifest', manifest);
console.log(`已生成 ${rules.length} 条规则（${live ? 'live' : 'demo'}）：${repo}/${routeDir}/`);
