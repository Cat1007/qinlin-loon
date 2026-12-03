/*
 * 亲邻开门 · 协议自检（Node，无网络）
 * 用文章里公布的真实样本离线验签，确认盐、字段集合、编码顺序、大小写都对。
 *
 *   node test/protocol.test.js
 */
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
async function test() {
  var core = await import('../scripts/qinlin-core.mjs');

  function md5(s) {
    return crypto.createHash('md5').update(s, 'utf8').digest('hex');
  }

  var sample = JSON.parse(fs.readFileSync(path.join(__dirname, 'sample-open.json'), 'utf8'));

  /* 1. 用抓包的明文参数重算 sign，必须与真实请求逐字节一致 */
  var raw = [
    'appChannel=' + sample.biz.appChannel,
    'communityId=' + sample.biz.communityId,
    'doorControlId=' + sample.biz.doorControlId,
    'nonce=' + sample.nonce,
    'timestamp=' + sample.timestamp,
    'token=' + sample.sessionId,
    'version=' + sample.version
  ].join('&') + '&key=qiAnlPinP';
  assert.strictEqual(md5(raw).toUpperCase(), sample.sign, '真实样本验签失败：字段集合或盐不对');

  /* 2. 我们的签名函数在同参数下必须产出同一个 sign */
  var seeded = core.signParams(sample.biz, sample.sessionId, core.md5hex, Number(sample.timestamp), sample.nonce);
  assert.strictEqual(seeded.timestamp, String(sample.timestamp));
  assert.strictEqual(seeded.version, sample.version);
  assert.strictEqual(seeded.sign, sample.sign, 'signParams 与真实样本不一致');

  /* 3. 开门 URL 形态：sessionId 在 query，appChannel=1，body 空 */
  var build = core.buildOpenParams(sample.sessionId, sample.biz.communityId, sample.biz.doorControlId, core.md5hex, Number(sample.timestamp));
  assert.strictEqual(build.appChannel, '1');
  assert.strictEqual(build.communityId, sample.biz.communityId);
  assert.strictEqual(build.sessionId, sample.sessionId);
  assert.ok(/^\d{5}$/.test(build.nonce), 'nonce 必须是 5 位数字');
  assert.ok(/^[0-9A-F]{32}$/.test(build.sign), 'sign 必须是 32 位大写');
  assert.ok(build.sign !== seeded.sign || build.nonce === seeded.nonce, 'nonce/timestamp 变化时 sign 必须变化');

  var url = core.openUrl(sample.sessionId, sample.biz.communityId, sample.biz.doorControlId, core.md5hex, Number(sample.timestamp));
  var expectPrefix = 'https://mobileapi3.qinlinkeji.com/api/open/doorcontrol/v2/open?sessionId=app:';
  assert.strictEqual(url.slice(0, expectPrefix.length), expectPrefix);

  /* 4. sessionId 归一化 */
  assert.strictEqual(core.normalizeSession('abcdef0123456789abcdef0123456789'), 'app:abcdef0123456789abcdef0123456789');
  assert.strictEqual(core.normalizeSession('app:ABCDEF'), 'app:ABCDEF');
  assert.strictEqual(core.sessionToMasked('app:1234567890abcdef1234567890abcdef'), 'app:1234…cdef');

  /* 5. 登录包：token 签名值为空串，mobile 为 AES 密文 hex */
  var now = 1762950000000;
  var keyHex = '2b7e151628aed2a6abf7158809cf4f3c';
  var req = core.loginRequest('13800000000', '123456', core.md5hex, now, keyHex);
  var body = req.body;
  assert.strictEqual(req.query.sessionId, '', '登录时 query 里 sessionId 留空');
  assert.strictEqual(body.version, '5.2.6');
  assert.strictEqual(body.timestamp, now);
  assert.ok(/^[0-9A-F]+$/.test(body.mobile) && body.mobile.length % 32 === 0, 'mobile 必须是密文 hex');
  var loginRaw = 'appChannel=1&nonce=' + body.nonce + '&timestamp=' + body.timestamp + '&token=&version=5.2.6&key=qiAnlPinP';
  assert.strictEqual(body.sign, md5(loginRaw).toUpperCase(), '登录签名原文里 token 必须是空串');
  assert.strictEqual(req.query.sign, body.sign, 'query 与 body 的 sign 同一份');

  /* AES-128-ECB 走 NIST FIPS-197 / SP800-38A 官方向量，验证实现本身 */
  var plain = core.hexToBytes('6bc1bee22e409f96e93d7e117393172a'.repeat(1) + 'ae2d8a571e03ac9c9eb76fac45af8e51' +
    '30c81c46a35ce411e5fbc1191a0a52ef' + 'f69f2445df4f9b17ad2b417be66c3710');
  var expect = '3AD77BB40D7A3660A89ECAF32466EF97' + 'F5D3D58503B9699DE785895A96FDBAAF' +
    '43B1CD7F598ECE23881B00E3ED030688' + '7B0C785E27E8AD3F8223207104725DD4';
  assert.strictEqual(core.aesEcbEncryptHex(plain, core.hexToBytes(keyHex), true), expect, 'AES-128-ECB 实现在 FIPS 向量上不一致');

  /* PKCS5 填充：不足一块时补齐 */
  assert.strictEqual(core.aesEcbEncryptHex('abc', core.hexToBytes(keyHex)).length, 32);

  /* 6. 门列表归一化：四个分组 → 扁平、去重、按组标注 */
  var doors = core.normalizeDoors({
    data: {
      commonlyUsedDoor: [{ doorControlId: 11, communityId: 99, doorName: '小区东门', doorControlUsefor: '01' }],
      userDoorDTOS: [{ doorControlId: 11, communityId: 99, doorName: '小区东门', doorControlUsefor: '01' }],
      gateDoorList: [{ doorControlId: 12, communityId: 99, doorName: '小区西门', doorControlUsefor: '01' }],
      buildingDoorList: [{ doorControlId: 21, communityId: 99, doorName: '3 栋 2 单元', doorControlUsefor: '02' }],
      customDoorList: [{ doorControlId: 31, communityId: 99, doorName: '车库门', doorControlUsefor: '03' }]
    }
  });
  assert.deepStrictEqual(doors.map(function (d) { return d.id; }), ['11', '12', '21', '31']);
  assert.strictEqual(doors[0].type, 'gate');
  assert.strictEqual(doors[2].type, 'building');
  assert.strictEqual(doors[3].type, 'other');

  var scopedDoors = core.normalizeDoors({
    commonlyUsedDoor: { doorControlId: 1, doorControlUsefor: '03' },
    userDoorDTOS: [
      { doorControlId: 1, doorControlUsefor: '03' },
      { doorControlId: 2, doorControlUsefor: '01' },
      { doorControlId: 3, doorControlUsefor: '04' },
      { doorControlId: 4 }
    ],
    gateDoorList: [{ doorControlId: 5, doorControlUsefor: '04' }, { doorControlId: 6, doorControlUsefor: '99' }]
  }, '99');
  assert.deepStrictEqual(scopedDoors.map(d => [d.id, core.typeLabel(d.type)]), [
    ['1', '其他'], ['2', '小区大门'], ['3', '单元门或楼栋门'], ['4', '其他'],
    ['5', '单元门或楼栋门'], ['6', '其他']
  ], '用途码决定类别，常用来源不改变类型，未知用途也保留');

  /* 7. 只读取成功登录响应的结构化会话字段。 */
  assert.strictEqual(core.readSession({ sessionId: 'test-token' }), 'app:test-token');
  assert.strictEqual(core.readSession({ message: 'app:test-token' }), '');

  console.log('✔ 协议自检全部通过（离线，无网络请求）');

  /* 8. 门列表：真实接口的常见变体（字符串 id、缺 communityId、重复项） */
  var doors2 = core.normalizeDoors({
    commonlyUsedDoor: [{ id: 7, communityId: 9, doorName: 'A' }],
    gateDoorList: [
      { id: '7', communityId: '9', doorName: 'A' },
      { id: '8', communityId: '9', doorName: 'B', doorControlUsefor: '01' }
    ],
    buildingDoorList: [{ id: '9', doorName: '缺社区' }]
  });
  assert.deepStrictEqual(doors2.map(function (d) { return d.id; }), ['7', '8'], '应按 communityId/id 去重并丢弃缺字段项');

  /* 9. 内置 MD5：与 Node crypto 逐字节一致（Loon 没有 $utils.md5） */
  ['', 'abc', 'qiAnlPinP', 'appChannel=1&mobile=13800000000', '中文', 'x'.repeat(777)].forEach(function (t) {
    assert.strictEqual(core.md5hex(t), md5(t), '内置 MD5 与 crypto 不一致：' + t.slice(0, 20));
  });

  console.log('✔ 边界用例通过（门列表变体）');
  console.log('✔ 内置 MD5 与 crypto 一致（含空串 / 中文 / 长文本）');
}

test().catch(function (e) { console.error(e); process.exitCode = 1; });
