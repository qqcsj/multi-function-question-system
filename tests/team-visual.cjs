const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.goto(process.env.CLASSROOM_URL || 'http://127.0.0.1:8772/team.html');
  await Promise.race([page.locator('[name=username]').waitFor(),page.locator('.team-hero canvas').waitFor()]);
  if(page.url().includes('/login')){
   await page.locator('[name=username]').fill('admin');
   await page.locator('[name=password]').fill('test123');
   await page.locator('button[type=submit]').click();
  }
  await page.locator('.team-hero canvas').waitFor();
  await page.locator('[data-form="course"]').waitFor();
  await page.locator('#status').filter({hasText:'已同步'}).waitFor();
  await page.screenshot({path:'tests/team-visual.png',fullPage:true});
  const state=await page.evaluate(()=>{
   const caption=document.querySelector('.cinema-caption');
   const hero=document.querySelector('.team-hero canvas');
   const sidebar=document.querySelector('.sidebar');
   return {lines:caption.querySelectorAll('.cinema-line').length,captionHeight:caption.clientHeight,sidebarHeight:sidebar.clientHeight,sidebarScrollHeight:sidebar.scrollHeight,heroWidth:hero.width,heroHeight:hero.height};
  });
  assert.equal(state.lines,5);
  assert(state.heroWidth>200 && state.heroHeight>200);
  assert(state.sidebarScrollHeight<=state.sidebarHeight+2);
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await page.screenshot({path:'tests/team-visual-mobile.png',fullPage:true});
  console.log('PASS visual layout',state);
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
