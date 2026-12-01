/* Run against a local test instance; creates isolated teacher/student accounts and rooms. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const base = process.env.CLASSROOM_URL || 'http://127.0.0.1:8081';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
(async () => {
  const suffix = Date.now(), password = 'Demo123456', tokens = {};
  const names = { teacher: 'bt' + suffix, student: 'bs' + suffix };
  async function api(path, method = 'GET', body, role = 'teacher') {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json',
      ...(tokens[role] ? { Authorization: 'Bearer ' + tokens[role] } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    if (!r.ok) throw new Error(path + ' ' + r.status + ' ' + await r.text());
    return r.status === 204 ? null : r.json();
  }
  for (const role of ['teacher', 'student']) tokens[role] = (await api('/api/auth/register', 'POST', {
    username: names[role], password, role
  }, role)).token;
  const course = 'regression-' + suffix;
  async function room(modeCode) {
    const r = await api('/api/rooms/create', 'POST', { name: '后端B边界回归', modeCode,
      courseId: modeCode === 0 ? course : null, discussion: true, visible: true });
    await api('/api/rooms/' + r.id + '/state', 'PUT', { stateCode: 1 });
    return r;
  }
  const classroom = await room(0), group = await room(2);
  const poll = await api('/api/rooms/' + group.id + '/polls', 'POST', {
    question: '跨窗口投票同步', options: ['甲', '乙', '丙'], maxChoices: 2
  });
  const browser = await chromium.launch({ headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  const pages = [], errors = [], failures = [];
  async function check(name, run) {
    try { await run(); console.log('PASS', name); }
    catch (e) { failures.push(name + ': ' + e.message); console.error('FAIL', name, e.message); }
  }
  async function login(role, room, staleCourse = false) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage(); pages.push(page);
    page.on('pageerror', e => errors.push(e.message));
    if (staleCourse) await page.addInitScript(({ user, id }) => {
      localStorage.setItem('wenjian.course:' + user + ':' + id, 'stale-course');
    }, { user: names[role], id: room.id });
    await page.goto(base + '/?room=' + room.code);
    await page.getByLabel('账号', { exact: true }).fill(names[role]);
    await page.getByLabel('密码', { exact: true }).fill(password);
    await page.getByRole('radio', { name: role === 'teacher' ? '教师' : '学生', exact: true }).check();
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: '加入', exact: true }).click();
    await page.locator('.room-name').waitFor();
    return page;
  }
  try {
    const teacher = await login('teacher', classroom, true);
    await teacher.getByRole('button', { name: '成绩册', exact: true }).click();
    await check('课程标识使用服务端关联值，忽略旧浏览器缓存', async () => {
      assert.equal(await teacher.locator('#course-id').inputValue(), course);
      assert.ok(await teacher.locator('#course-id').evaluate(e => e.readOnly));
    });
    await check('手机成绩册无页面横向溢出', async () => {
      await teacher.setViewportSize({ width: 390, height: 844 });
      assert.ok(await teacher.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await teacher.setViewportSize({ width: 1440, height: 1000 });
    });
    await check('已有房间到期时间回填表单', async () => {
      await teacher.getByText('到期与历史导出', { exact: true }).click();
      assert.notEqual(await teacher.getByLabel('自动结束时间', { exact: true }).inputValue(), '');
    });
    await check('历史 CSV 下载保留中文逗号引号和换行', async () => {
      await api('/api/rooms/' + classroom.id + '/messages', 'POST', {
        typeCode: 0, content: '中文,逗号\n与"引号"'
      });
      const pending = teacher.waitForEvent('download');
      await teacher.getByRole('button', { name: '导出历史消息 CSV', exact: true }).click();
      const file = await pending;
      const stream = await file.createReadStream(), chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      const text = Buffer.concat(chunks).toString('utf8');
      assert.ok(text.startsWith('\ufeff'));
      assert.ok(text.includes('"中文,逗号\n与""引号"""'));
    });
    const student = await login('student', group);
    await student.getByRole('heading', { name: '跨窗口投票同步', exact: true }).waitFor();
    await check('另一窗口修改投票后自动同步勾选', async () => {
      await api('/api/rooms/' + group.id + '/polls/' + poll.id + '/ballot', 'PUT', { choices: [1] }, 'student');
      await student.waitForFunction(() => [...document.querySelectorAll('.poll-option input')][1]?.checked,
        null, { timeout: 8000 });
    });
    await check('轮询保留尚未提交的投票选择', async () => {
      await student.getByLabel('甲', { exact: true }).check();
      await api('/api/rooms/' + group.id + '/polls/' + poll.id + '/ballot', 'PUT', { choices: [2] }, 'student');
      await sleep(3500);
      assert.ok(await student.getByLabel('甲', { exact: true }).isChecked());
    });
    await check('房间到期后实时禁止继续投票', async () => {
      await api('/api/rooms/' + group.id + '/deadline', 'PUT', { endAt: new Date(Date.now() + 1500).toISOString() });
      await student.waitForFunction(() => document.querySelector('.group-polls .actions button')?.disabled,
        null, { timeout: 14000 });
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(failures, []);
    console.log('PASS all backend B browser boundary checks');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
