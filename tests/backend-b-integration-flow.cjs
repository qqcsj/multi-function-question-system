/* Full browser flow after integrating main. Run on a local test instance. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const base = process.env.CLASSROOM_URL || 'http://127.0.0.1:8081';
const until = async (check, description, timeout = 15000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('Timed out: ' + description);
};
(async () => {
  const suffix = Date.now(), password = 'Demo123456', tokens = {};
  const names = { teacher: 'it' + suffix, student: 'is' + suffix };
  const course = 'integration-' + suffix;
  async function api(url, method = 'GET', body, role = 'teacher') {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json',
      ...(tokens[role] ? { Authorization: 'Bearer ' + tokens[role] } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    if (!r.ok) throw new Error(url + ': ' + r.status + ' ' + await r.text());
    return r.status === 204 ? null : r.json();
  }
  for (const role of ['teacher', 'student']) tokens[role] = (await api('/api/auth/register', 'POST', {
    username: names[role], password, role
  }, role)).token;
  async function create(name, modeCode = 0) {
    const room = await api('/api/rooms/create', 'POST', { name, modeCode,
      courseId: modeCode === 0 ? course : null, discussion: true, visible: true });
    await api('/api/rooms/' + room.id + '/state', 'PUT', { stateCode: 1 });
    return room;
  }
  async function question(room, text) {
    return api('/api/rooms/' + room.id + '/messages', 'POST', { typeCode: 2, content: text });
  }
  const first = await create('整合回归 · 第一课');
  const second = await create('整合回归 · 第二课');
  const q1 = await question(first, '版本控制有什么作用？');
    await api('/api/rooms/join', 'POST', { code: second.code }, 'student');
    const q3 = await question(second, '如何组织团队分工？');
    const a3 = await api('/api/rooms/' + second.id + '/messages', 'POST', {
      typeCode: 1, replyToId: q3.id, content: '明确职责并持续沟通。'
    }, 'student');
    await api('/api/answers/' + a3.id + '/score', 'PUT', { courseId: course, points: 2 });
  const browser = await chromium.launch({ headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  const errors = [], downloads = await fs.mkdtemp(path.join(os.tmpdir(), 'backend-b-integration-'));
  async function login(role, room) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '/?room=' + room.code);
    await page.getByLabel('账号', { exact: true }).fill(names[role]);
    await page.getByLabel('密码', { exact: true }).fill(password);
    await page.locator('[name=role][value=' + role + ']').check();
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.locator('form[data-form=join] button').click();
    await page.locator('.room-name').waitFor();
    return page;
  }
  try {
    const teacher = await login('teacher', first), student = await login('student', first);
    await student.locator('#answer-text').fill('版本控制帮助团队协作并追溯代码历史。');
    await student.getByRole('button', { name: /提交回答/ }).click();
    await until(() => student.locator('.answer-form').innerText().then(t => t.includes('我的回答已提交')), 'student answer');
    const a1 = (await api('/api/rooms/' + first.id + '/questions/' + q1.id + '/answers'))[0];
    const q2 = await question(first, '为什么要进行代码审查？');
    await api('/api/rooms/' + first.id + '/messages', 'POST', {
      typeCode: 1, replyToId: q2.id, content: '通过代码审查发现问题并交流实现思路。'
    }, 'student');
    await teacher.locator('.room-toolbar [data-action=view-grades]').click();
    await teacher.getByText('批量加分', { exact: true }).click();
    await until(() => teacher.locator('[name=answerId]').count().then(n => n === 2), 'all question answers loaded');
    for (const box of await teacher.locator('[name=answerId]').all()) await box.check();
    await teacher.locator('[name=points]').fill('3');
    await teacher.getByRole('button', { name: '提交批量加分', exact: true }).click();
    await teacher.locator('#dialog-body').getByText(/SUCCESS/).first().waitFor();
    await teacher.locator('#dialog-submit').click();
    await teacher.locator('[data-action=edit-score][data-answer="' + a1.id + '"]').click();
    await teacher.locator('#dialog-body [name=points]').fill('5');
    await teacher.locator('#dialog-submit').click();
    await until(async () => (await api('/api/courses/' + course + '/scores'))[0]?.totalPoints === 10, 'course total after edit');
    for (const [label, filename] of [['导出本节课 Excel', 'lesson.xlsx'], ['导出整学期 Excel', 'semester.xlsx']]) {
      const pending = teacher.waitForEvent('download');
      await teacher.getByRole('button', { name: label, exact: true }).click();
      const file = await pending;
      assert.equal(await file.failure(), null);
      await file.saveAs(path.join(downloads, filename));
    }
    await teacher.screenshot({ path: path.join(downloads, 'scores.png'), fullPage: true });
    await teacher.locator('[data-action=delete-score]').first().click();
    await teacher.locator('#dialog-submit').click();
    await until(() => teacher.locator('[data-action=delete-score]').count().then(n => n === 2), 'score removed');
    await teacher.locator('.room-toolbar [data-action=view-class]').click();
    await teacher.locator('.question-link').filter({ hasText: q1.content }).click();
    await teacher.getByRole('button', { name: '展开 AI 助教功能', exact: true }).click();
    await teacher.getByRole('button', { name: /课堂关键词/ }).click();
    await until(async () => {
      const error = teacher.locator('#ai-result-content .ai-error');
      if (await error.isVisible()) throw new Error(await error.innerText());
      return teacher.locator('.ai-cloud').isVisible();
    }, 'classroom keywords', 45000);
    await teacher.locator('#ai-result-close').click();
    await student.reload();
    await student.locator('.room-name').waitFor();
    await until(() => student.locator('.answer-form').innerText().then(t => t.includes('代码审查')), 'own answer after refresh');
    console.log('PASS main navigation + multi-question batch/edit/delete + both Excel + real AI + own-answer recovery');
    const group = await create('整合回归 · 投票', 2);
    const host = await login('teacher', group), member = await login('student', group);
    await host.locator('.group-polls summary').click();
    await host.getByLabel('投票问题', { exact: true }).fill('下次优先做什么？');
    await host.getByLabel('选项（每行一项）', { exact: true }).fill('改进交互\n增加测试\n整理文档');
    await host.getByLabel('每人最多选择', { exact: true }).fill('2');
    await host.getByRole('button', { name: '创建投票', exact: true }).click();
    await member.getByRole('heading', { name: '下次优先做什么？', exact: true }).waitFor();
    await member.getByLabel('改进交互', { exact: true }).check();
    await member.getByLabel('增加测试', { exact: true }).check();
    await member.getByRole('button', { name: '保存选择', exact: true }).click();
    await until(() => host.locator('.poll-ranking').getByText('1 票', { exact: true }).count().then(n => n === 2), 'live ranking');
    await member.getByRole('button', { name: '取消投票', exact: true }).click();
    await until(() => host.locator('.poll-ranking').getByText('0 票', { exact: true }).count().then(n => n === 3), 'cancel ballot');
    await host.getByRole('button', { name: '截止投票', exact: true }).click();
    await until(() => member.getByRole('button', { name: '保存选择', exact: true }).isDisabled(), 'poll closed');
    assert.deepEqual(errors, []);
    console.log('PASS group create/multi-select/cancel/close + live ranking; no JS errors');
    console.log('ARTIFACTS', downloads);
    console.log('ROOMS', JSON.stringify({ first: first.code, second: second.code, group: group.code }));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
