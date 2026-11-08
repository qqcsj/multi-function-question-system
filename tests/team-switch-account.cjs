const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const page=await browser.newPage();
  const base=process.env.CLASSROOM_URL || 'http://127.0.0.1:8772';
  await page.goto(base+'/team.html');
  await page.locator('[name=username]').fill('admin');
  await page.locator('[name=password]').fill('test123');
  await page.locator('button[type=submit]').click();
  await page.locator('#identity').getByText('admin · 教师').waitFor();
  await page.locator('#switch-account').click();
  await page.locator('[name=username]').waitFor();
  await page.locator('[name=username]').fill('student1');
  await page.locator('[name=password]').fill('test123');
  await page.locator('button[type=submit]').click();
  await page.locator('#identity').getByText('student1 · 学生').waitFor();
  assert.equal(await page.locator('[data-form=join]').count(),1);
  assert.equal(await page.locator('[data-form=course]').count(),0);
  console.log('PASS teacher logout and student login');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
