/* Real browser → Java → Python; vision output is explicitly SIMULATED by the local fixture. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const base = process.env.CLASSROOM_URL, fixture = process.env.AI_V3_MODEL_FIXTURE;
const until = async (test, message) => {
  const end = Date.now() + 20000;
  while (Date.now() < end) { if (await test()) return; await new Promise(r => setTimeout(r, 100)); }
  throw new Error('Timed out: ' + message);
};
(async () => {
  const suffix = Date.now(), users = {}, errors = [];
  async function api(url, method='GET', body, role='teacher', expected=200) {
    const response = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json',
      ...(users[role] ? { Authorization: 'Bearer ' + users[role].token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    if (expected === 200) assert.ok(response.ok, url + ': ' + response.status);
    else assert.equal(response.status, expected, url + ': ' + response.status);
    return response.json();
  }
  for (const role of ['teacher', 'student']) users[role] = await api('/api/auth/register','POST', {
    username: 'vision_' + role + suffix, password: 'Demo123456', role
  }, role);
  const room = await api('/api/rooms/create','POST',{ name:'图片识别协议联调（模拟模型）', modeCode:0, discussion:true, visible:true, courseId:'v4course'+suffix });
  const foreign = await api('/api/rooms/create','POST',{name:'隔离课堂',modeCode:0});
  await api(`/api/rooms/${room.id}/state`,'PUT',{stateCode:1});
  await api('/api/rooms/join','POST',{code:room.code},'student');
  const prefix = `/api/rooms/${room.id}/ai/v3`;
  const health = await api(prefix + '/health');
  assert.equal(health.vision_configured, true);
  const browser = await chromium.launch({headless:true, ...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH}: {})});
  const pages = [];
  async function pageFor(role) {
    const ctx = await browser.newContext({viewport:{width:1440,height:1000}});
    await ctx.addInitScript(({token, username, role}) => localStorage.setItem('wenjian.auth', JSON.stringify({token,username,role})),
      {token:users[role].token,username:'vision_' + role + suffix,role});
    const page = await ctx.newPage();pages.push(page);page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '/?room=' + room.code);
    await page.locator('form[data-form=join] button').click();
    await page.locator('.room-name').waitFor();return page;
  }
  async function tools(page, action) {
    if (!(await page.locator('#ai-result-overlay').isVisible())) {
      if (await page.locator('#ai-orb-toggle').getAttribute('aria-expanded') !== 'true') await page.locator('#ai-orb-toggle').click();
      await page.locator('[data-ai-action=tools]').click();
    } else await page.locator('[data-v3=home]').click();
    await page.locator('[data-v3=' + action + ']').click();
  }
  try {
    const teacher = await pageFor('teacher'), student = await pageFor('student');
    await tools(teacher,'materials');
    await teacher.getByText('导入文件或图片',{exact:true}).click();
    const png = Buffer.from(await teacher.evaluate(() => {
      const c=document.createElement('canvas');c.width=400;c.height=240;
      const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,400,240);
      x.fillStyle='green';x.fillRect(30,40,75,150);x.fillStyle='blue';x.fillRect(160,90,75,100);
      return c.toDataURL('image/png').split(',')[1];
    }), 'base64');
    await teacher.getByLabel('资料文件',{exact:true}).setInputFiles({name:'图表 & 联调.png',mimeType:'image/png',buffer:png});
    await teacher.getByLabel('处理方式',{exact:true}).selectOption('vision');
    await teacher.getByRole('button',{name:'导入文件',exact:true}).click();
    await until(() => teacher.locator('.ai-v3-documents strong').allTextContents().then(x=>x.includes('图表 & 联调.png')), 'image import through UI');
    let documents = (await api(prefix+'/knowledge/documents')).documents;
    assert.equal(documents.length,1);
    const doc = documents[0];
    await teacher.getByRole('button',{name:'查看识别内容',exact:true}).click();
    await until(() => teacher.locator('[data-visuals]').innerText().then(x=>x.includes('算法甲75')), 'visual elements shown');
    const visuals = await api(prefix+`/knowledge/documents/${doc.id}/visual-elements`,'GET',undefined,'student');
    assert.ok(JSON.stringify(visuals).includes('chart'));
    await api(`/api/rooms/${foreign.id}/ai/v3/knowledge/documents/${doc.id}/visual-elements`,'GET',undefined,'teacher',404);
    const denied = await fetch(base+prefix+'/knowledge/files?filename=test.png&recognition_mode=vision',{
      method:'POST',headers:{Authorization:'Bearer '+users.student.token,'Content-Type':'application/octet-stream'},body:png});
    assert.equal(denied.status,403);
    console.log('PASS actual PNG → browser → Java binary forwarding → Python → simulated vision API → stored visual elements; room isolation + permissions');
    await tools(student,'materials');
    await student.getByLabel('检索资料',{exact:true}).fill('算法甲');
    await student.getByRole('button',{name:'检索',exact:true}).click();
    await until(()=>student.locator('#ai-v3-search-results').innerText().then(x=>x.includes('算法甲')), 'visual content search');
    await tools(student,'qa');
    await student.getByLabel('你的问题',{exact:true}).fill('算法甲的数据是什么？');
    await student.getByRole('button',{name:'开始答疑',exact:true}).click();
    await student.locator('.ai-v3-answer-text').waitFor();
    assert.ok((await student.locator('#ai-v3-answer').innerText()).includes('图表 & 联调.png'));
    console.log('PASS recognized content participates in search and cited QA (answer supplied by simulated text model)');
    await fetch(fixture+'/test/control',{method:'POST',body:JSON.stringify({invalid_vision:true})});
    const start = await fetch(base+prefix+'/knowledge/files?filename=bad-result.png&recognition_mode=vision',{
      method:'POST',headers:{Authorization:'Bearer '+users.teacher.token,'Content-Type':'application/octet-stream'},body:png});
    assert.equal(start.status,202);const job=await start.json();
    let result;
    await until(async()=> {result=await api(prefix+'/jobs/'+job.id);return ['failed','succeeded'].includes(result.status);},'invalid model result rejected');
    assert.equal(result.status,'failed');
    assert.equal((await api(prefix+'/knowledge/documents')).documents.length,1,'failed import must not add partial documents');
    const invalid = await fetch(base+prefix+'/knowledge/files?filename=broken.png',{
      method:'POST',headers:{Authorization:'Bearer '+users.teacher.token,'Content-Type':'application/octet-stream'},body:Buffer.from('not an image')});
    assert.equal(invalid.status,202);const badJob=await invalid.json();
    await until(async()=>{result=await api(prefix+'/jobs/'+badJob.id);return ['failed','succeeded'].includes(result.status);},'corrupt image rejected');
    assert.equal(result.status,'failed');
    assert.equal((await api(prefix+'/knowledge/documents')).documents.length,1);
    assert.equal((await (await fetch(fixture+'/test/stats')).json()).vision,2,'corrupt bytes must not reach vision model');
    console.log('PASS malformed vision JSON + corrupt image rejected; existing document remains intact');
    await teacher.screenshot({path:path.join(process.env.AI_V3_TEST_OUTPUT,'ai-v4-visuals-simulated.png'),fullPage:true});
    // Verify business entry points survived the frontend merge, using actual scoring APIs.
    const q = await api(`/api/rooms/${room.id}/messages`,'POST',{typeCode:2,content:'集成后评分回归题'});
    const a = await api(`/api/rooms/${room.id}/messages`,'POST',{typeCode:1,content:'评分回归回答',replyToId:q.id},'student');
    await teacher.reload(); await teacher.locator('.room-name').waitFor();
    await teacher.locator('[data-action=view-grades]').first().click();
    await teacher.getByText('批量加分',{exact:true}).click();
    await teacher.locator(`[name=answerId][value="${a.id}"]`).check();
    await teacher.locator('form[data-form=batch-score] [name=points]').fill('3');
    await teacher.getByRole('button',{name:'提交批量加分',exact:true}).click();
    await until(()=>teacher.locator('#dialog-body').innerText().then(x=>x.includes('SUCCESS')),'batch scoring');
    await teacher.locator('#dialog-submit').click();
    await teacher.getByRole('button',{name:'改分',exact:true}).click();
    await teacher.locator('#dialog [name=points]').fill('5');
    await teacher.locator('#dialog-submit').click();
    await until(()=>teacher.locator('.grade-record').innerText().then(x=>x.includes('+5')),'edit score');
    for (const action of ['export-lesson','export-excel']) {
      const download = teacher.waitForEvent('download');
      await teacher.locator(`[data-action=${action}]`).click();
      const file = await download;
      assert.ok(file.suggestedFilename().endsWith('.xlsx'));
      const bytes=await fs.readFile(await file.path());
      assert.equal(bytes.subarray(0,2).toString(),'PK','actual XLSX archive');
    }
    await teacher.getByRole('button',{name:'删除',exact:true}).click();
    await teacher.locator('#dialog-submit').click();
    await until(()=>teacher.locator('.grade-record').count().then(x=>x===0),'delete score');
    await teacher.locator('.room-history').waitFor();
    console.log('PASS newest frontend: batch/edit/delete scoring + lesson/semester XLSX downloads + history entry');

    await student.setViewportSize({width:390,height:844});
    assert.ok(await student.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors,[]);
    console.log('PASS mobile width + no JavaScript errors');
  } catch(e) {
    for(let i=0;i<pages.length;i++) await pages[i].screenshot({path:path.join(process.env.AI_V3_TEST_OUTPUT,'vision-failure-'+i+'.png'),fullPage:true}).catch(()=>{});
    throw e;
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
