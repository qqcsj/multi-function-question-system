const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.CLASSROOM_URL || 'http://127.0.0.1:8770';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const teacher=await browser.newPage(),student=await browser.newPage();
 const errors=[]; for(const p of [teacher,student]) p.on('pageerror',e=>errors.push(e.message));
 const synced=p=>p.locator('#status').filter({hasText:'已同步'}).waitFor();
 async function login(p,user){await p.goto(base+'/team.html');await p.locator('[name=username]').fill(user);await p.locator('[name=password]').fill('test123');await p.locator('button[type=submit]').click();await synced(p);}
 try{
  await login(teacher,'admin'); await login(student,'student1');
  const name='验收-'+Date.now();
  await teacher.locator('[name=name]').fill(name);await teacher.locator('[name=term]').fill('2026-fall');await teacher.locator('[data-form=course] button').click();await synced(teacher);
  await teacher.locator('article').filter({hasText:name}).locator('[data-create-room]').click();await synced(teacher);
  const code=(await teacher.locator('h2').first().innerText()).match(/\d{6}/)[0];
  await student.locator('[name=code]').fill(code);await student.locator('[data-form=join] button').click();await synced(student);
  await teacher.locator('[data-form=question] textarea').fill('验收第一题');await teacher.locator('[data-form=question] button').click();await synced(teacher);
  await student.locator('[data-refresh]').click();await synced(student);
  await student.locator('[data-form=answer] textarea').fill('学生的真实回答');await student.locator('[data-form=answer] button').click();await synced(student);
  await teacher.locator('[data-refresh]').click();await synced(teacher);await teacher.getByText('学生的真实回答',{exact:true}).waitFor();
  await teacher.locator('[data-form=score] input').fill('3');await teacher.locator('[data-form=score] button').click();await synced(teacher);await teacher.getByText('已加 3 分',{exact:true}).waitFor();
  await teacher.reload();await synced(teacher);await teacher.locator('[data-resume]').click();await synced(teacher);await teacher.getByText('已加 3 分',{exact:true}).waitFor();
  teacher.once('dialog',d=>d.accept());await teacher.locator('[data-close]').click();await synced(teacher);
  await student.locator('[data-refresh]').click();await synced(student);assert.equal(await student.locator('[data-form=answer]').count(),0);
  await student.reload();await synced(student);await student.locator('[data-resume]').click();await synced(student);await student.getByRole('heading',{name:/已结束/}).waitFor();
  await student.getByText('学生的真实回答',{exact:true}).waitFor();
  await teacher.locator('[data-lobby]').click();await synced(teacher);await teacher.locator('article').filter({hasText:name}).locator('[data-course]').click();await synced(teacher);await teacher.getByRole('button',{name:'查看记录 · '+code+' · 已结束',exact:true}).click();await synced(teacher);
  await teacher.getByText('已加 3 分',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  await teacher.screenshot({path:'tests/team-acceptance.png',fullPage:true});
  fs.writeFileSync('tests/team-acceptance-result.json',JSON.stringify({passed:true,backend:'origin/codex/backend-b-classroom@62aac4c (unmodified)',limitations:['不包含历史题目列表、改分及JWT分支融合'],time:new Date().toISOString(),code,checks:['#17 教师发题、独立学生会话作答、教师读取真实回答','#20 单条加3分、刷新恢复后仍显示3分','#23 结束禁止作答、双角色刷新恢复、教师从服务器房间列表恢复、最新问题、回答与评分保留（历史题目列表接口未提供）'],pageErrors:errors},null,2));
  console.log('PASS #17 #20 and existing #23 recovery flow; full question history unavailable');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
