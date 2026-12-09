/* Real Java/Python UI integration. Model output is explicitly supplied by the local test fixture. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const base = process.env.CLASSROOM_URL, fixture = process.env.AI_V3_MODEL_FIXTURE;
const until = async (test, message, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await test()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out: ' + message);
};
(async () => {
  const suffix = Date.now(), tokens = {}, names = { teacher: 'vt' + suffix, student: 'vs' + suffix };
  async function api(url, method = 'GET', body, role = 'teacher', expected = 200) {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json',
      ...(tokens[role] ? { Authorization: 'Bearer ' + tokens[role] } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    if (!r.ok && r.status !== expected) throw new Error(url + ': ' + r.status + ' ' + await r.text());
    return r.json();
  }
  const control = data => fetch(fixture + '/test/control', { method: 'POST', body: JSON.stringify(data) });
  for (const role of ['teacher', 'student']) tokens[role] = (await api('/api/auth/register', 'POST', {
    username: names[role], password: 'Demo123456', role
  }, role)).token;
  const room = await api('/api/rooms/create', 'POST', { name: 'AI v3 联调课堂', modeCode: 0,
    discussion: true, visible: true });
  const foreign = await api('/api/rooms/create', 'POST', { name: '隔离检查课堂', modeCode: 0 });
  await api('/api/rooms/' + room.id + '/state', 'PUT', { stateCode: 1 });
  await api('/api/rooms/join', 'POST', { code: room.code }, 'student');
  const q = await api('/api/rooms/' + room.id + '/messages', 'POST', { typeCode: 2, content: '版本控制如何帮助团队协作？' });
  await api('/api/rooms/' + room.id + '/messages', 'POST', { typeCode: 1, content: '保留修改记录并支持并行开发。', replyToId: q.id }, 'student');
  const apiBase = '/api/rooms/' + room.id + '/ai/v3';
  const browser = await chromium.launch({ headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  const errors = [], pages = [];
  async function login(role) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage(); pages.push(page); page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '/?room=' + room.code);
    await page.getByLabel('账号', { exact: true }).fill(names[role]);
    await page.getByLabel('密码', { exact: true }).fill('Demo123456');
    await page.locator('[name=role]').selectOption(role);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: '加入房间', exact: true }).click();
    await page.locator('.room-name').waitFor(); return page;
  }
  async function tools(page, action) {
    if (await page.locator('#ai-result-overlay').isVisible()) {
      if (await page.locator('[data-v3=home]').count()) await page.locator('[data-v3=home]').click();
      if (action) await page.locator('[data-v3=' + action + ']').click();
      return;
    }
    if (await page.locator('#ai-orb-toggle').getAttribute('aria-expanded') !== 'true') await page.locator('#ai-orb-toggle').click();
    await page.locator('[data-ai-action=tools]').click();
    if (action) await page.locator('[data-v3=' + action + ']').click();
  }
  async function answer(page, text) {
    await page.getByLabel('你的问题', { exact: true }).fill(text);
    await page.getByRole('button', { name: '开始答疑', exact: true }).click();
  }
  try {
    const teacher = await login('teacher'), student = await login('student');
    await tools(teacher, 'materials');
    await teacher.getByText('添加文本资料', { exact: true }).click();
    await teacher.getByLabel('资料标题', { exact: true }).fill('版本控制说明');
    await teacher.getByLabel('资料全文', { exact: true }).fill('版本控制通过提交记录追溯修改，通过分支支持团队并行开发。');
    await teacher.getByRole('button', { name: '添加资料', exact: true }).click();
    await teacher.locator('.ai-v3-documents').getByText('版本控制说明', { exact: true }).waitFor();
    let docs = await api(apiBase + '/knowledge/documents');
    assert.equal(docs.documents.length, 1);
    const doc = docs.documents[0];
    const other = await api('/api/rooms/' + foreign.id + '/ai/v3/knowledge/documents');
    assert.equal(other.documents.length, 0);
    await api(apiBase + '/knowledge/documents', 'POST', { title: '越权', text: '不能写入' }, 'student', 403);
    await tools(student, 'materials');
    await student.locator('.ai-v3-documents').getByText('版本控制说明', { exact: true }).waitFor();
    assert.equal(await student.getByRole('button', { name: '添加资料', exact: true }).count(), 0);
    await student.getByLabel('检索资料', { exact: true }).fill('版本控制');
    await student.getByRole('button', { name: '检索', exact: true }).click();
    await until(() => student.locator('#ai-v3-search-results').innerText().then(t => t.includes('并行开发')), 'material search');
    console.log('PASS room scope + owner write/member read + actual knowledge search');
    await teacher.getByText('导入 TXT / PDF / PPTX', { exact: true }).click();
    await teacher.getByLabel('资料文件', { exact: true }).setInputFiles({ name: '课件 & 回归.txt', mimeType: 'text/plain',
      buffer: Buffer.from('版本控制与代码审查帮助团队协作。', 'utf8') });
    await teacher.getByRole('button', { name: '导入文件', exact: true }).click();
    await until(() => teacher.locator('.ai-v3-documents strong').allTextContents().then(t => t.includes('课件 & 回归.txt')), 'binary file import');
    await teacher.locator('.ai-v3-documents article').filter({ hasText: '版本控制说明' })
      .getByRole('button', { name: '替换内容', exact: true }).click();
    await teacher.getByLabel('资料全文', { exact: true }).fill('版本控制支持团队并行开发；代码审查用于交流思路和发现问题。');
    await teacher.getByRole('button', { name: '保存替换', exact: true }).click();
    await until(() => teacher.getByText('添加文本资料', { exact: true }).count().then(n => n === 1), 'document replacement');
    await tools(student, 'qa');
    await answer(student, '版本控制怎样帮助团队？');
    await student.locator('.ai-v3-answer-text').waitFor();
    assert.ok((await student.locator('#ai-v3-answer').innerText()).includes('S1'));
    console.log('PASS TXT binary import + document replacement + cited SSE answer');
    await control({ invalid_stream: true });
    await answer(student, '请再解释一次版本控制');
    await until(() => student.locator('#ai-v3-answer').innerText().then(t => t.includes('校验') || t.includes('validation')), 'invalid source rejected');
    assert.ok(!(await student.locator('#ai-v3-answer').innerText()).includes('S999'));
    await student.evaluate(() => {
      window.__streamEvents = [];
      const read = window.readAiEventStream;
      window.readAiEventStream = (response, handler) => read(response, (event, data) => {
        window.__streamEvents.push({ event, at: performance.now() }); return handler(event, data);
      });
    });
    await control({ slow_stream: true });
    await answer(student, '请慢慢说明分支协作');
    await until(() => student.locator('#ai-v3-answer').innerText().then(t => t.includes('临时片段')), 'provisional fragment');
    const streamEvents = await student.evaluate(() => window.__streamEvents);
    assert.ok(streamEvents.some(event => event.event === 'delta'));
    assert.ok(!streamEvents.some(event => event.event === 'done'), 'must see provisional output before completion');
    await student.getByRole('button', { name: '停止生成', exact: true }).click();
    await until(() => student.locator('#ai-v3-answer').innerText().then(t => t.includes('已停止')), 'cancelled stream');
    assert.ok(!(await student.locator('#ai-v3-answer').innerText()).includes('临时片段'));
    console.log('PASS invalid citation + stream cancellation discard provisional output');
    await control({ slow_activity: true });
    await tools(teacher, 'activity');
    await teacher.getByRole('button', { name: '生成活动总结', exact: true }).click();
    await teacher.waitForFunction(() => Object.keys(localStorage).some(k => k.endsWith(':activity')));
    const jobId = await teacher.evaluate(() => localStorage.getItem(Object.keys(localStorage).find(k => k.endsWith(':activity'))));
    await teacher.reload(); await teacher.locator('.room-name').waitFor();
    await tools(teacher, 'activity');
    await until(() => teacher.locator('#ai-v3-activity-result').innerText().then(t => t.includes('分析记录 2 条')), 'activity after reload');
    assert.equal((await api(apiBase + '/jobs/' + jobId)).status, 'succeeded');
    assert.equal((await (await fetch(fixture + '/test/stats')).json()).activity, 1);
    console.log('PASS DB interaction snapshot + activity statistics + same job resumed after reload');
    await tools(teacher, 'materials');
    teacher.on('dialog', dialog => dialog.accept());
    await teacher.locator('.ai-v3-documents article').filter({ hasText: '版本控制说明' }).getByRole('button', { name: '删除资料', exact: true }).click();
    await until(() => teacher.locator('.ai-v3-documents strong').allTextContents().then(t => !t.includes('版本控制说明')), 'document deleted');
    await api(apiBase + '/knowledge/documents/' + doc.id, 'GET', undefined, 'teacher', 404);
    await student.setViewportSize({ width: 390, height: 844 });
    assert.ok(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await fs.mkdir(process.env.AI_V3_TEST_OUTPUT, { recursive: true });
    await teacher.screenshot({ path: path.join(process.env.AI_V3_TEST_OUTPUT, 'ai-v3-materials.png'), fullPage: true });
    await student.screenshot({ path: path.join(process.env.AI_V3_TEST_OUTPUT, 'ai-v3-mobile.png'), fullPage: true });
    assert.deepEqual(errors, []);
    console.log('PASS document deletion + mobile + no JS errors');
  } catch (error) {
    for (let i = 0; i < pages.length; i++) await pages[i].screenshot({ path: path.join(process.env.AI_V3_TEST_OUTPUT, 'failure-' + i + '.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
