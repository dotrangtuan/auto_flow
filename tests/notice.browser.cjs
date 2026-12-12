const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');

test('popup renders bottom-right, closes without resubmitting, deduplicates and handles narrow screens',async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
  try {
    const page=await browser.newPage({viewport:{width:1100,height:740}});
    await page.setContent('<html lang="vi"><body style="margin:0;background:#13161c;color:#c9ced9;font:16px system-ui"><main style="padding:40px"><h1>auto_flow</h1><p>Bản xem trước thông báo khi hàng đợi dừng.</p><textarea aria-label="Prompt" style="width:500px;height:110px"></textarea></main></body></html>');
    await page.evaluate(()=>{window.chrome={runtime:{onMessage:{addListener(fn){window.contentMessage=fn;}}}};});
    await page.addScriptTag({path:path.join(__dirname,'../notice.js')});
    await page.addScriptTag({path:path.join(__dirname,'../content.js')});
    await page.locator('textarea').focus();
    const notice={key:'run:stopped',message:'Mất kết nối với Flow. Đã dừng gửi thêm prompt để tránh tạo trùng ảnh.'};
    const send=n=>page.evaluate(notice=>new Promise(resolve=>window.contentMessage({type:'FLOW_RUN_NOTICE',notice},{},resolve)),n);
    assert.equal((await send(notice)).ok,true);
    const alert=page.getByRole('alert');await alert.waitFor();
    assert.equal(await page.locator('textarea').evaluate(el=>el===document.activeElement),true);
    let bounds=await page.locator('#auto-flow-notice').boundingBox();
    assert.ok(Math.abs(1100-bounds.x-bounds.width-16)<1);
    assert.ok(Math.abs(740-bounds.y-bounds.height-20)<1);
    if(process.env.AUTO_FLOW_SCREENSHOT)await page.screenshot({path:process.env.AUTO_FLOW_SCREENSHOT});
    await page.getByRole('button',{name:'Đóng thông báo'}).click();
    assert.equal(await alert.count(),0);
    await send(notice);assert.equal(await alert.count(),0);
    await send({...notice,key:'another-run:stopped',message:'<img src=x onerror="window.injected=true">'});
    assert.equal(await alert.locator('img').count(),0);
    assert.match(await alert.textContent(),/<img src=x/);
    assert.equal(await page.evaluate(()=>!!window.injected),false);
    await page.setViewportSize({width:320,height:420});
    bounds=await page.locator('#auto-flow-notice').boundingBox();
    assert.ok(bounds.x>=0&&bounds.x+bounds.width<=320&&bounds.y>=0);
    // A successful new batch clears the old warning without clicking or submitting.
    const start=await page.evaluate(()=>new Promise(resolve=>window.contentMessage({type:'BATCH_START',batchId:'fresh',network:true},{},resolve)));
    assert.equal(start.ok,true);assert.equal(await alert.count(),0);
  } finally {await browser.close();}
});

test('the panel test button sends a desktop notification request without an open Flow tab',async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
  try {
    const page=await browser.newPage({viewport:{width:380,height:800}});
    await page.addInitScript(()=>{
      const listeners=[];window.testDesktopNotices=[];
      window.chrome={
        runtime:{onMessage:{addListener(fn){listeners.push(fn);}},sendMessage(msg,cb){for(const fn of listeners)fn(msg,{},cb);}},
        notifications:{getPermissionLevel:async()=>'granted',create:async(id,options)=>{window.testDesktopNotices.push({id,...options});return id;}},
        storage:{local:{get:async()=>({}),set:async()=>{}}},tabs:{query:async()=>[]},
      };
    });
    await page.goto(pathToFileURL(path.join(__dirname,'../sidepanel.html')).href);
    await page.addScriptTag({path:path.join(__dirname,'../run-alerts.js')});
    await page.getByRole('button',{name:'Thử thông báo Windows'}).click();
    await page.waitForFunction(()=>document.getElementById('notificationStatus').textContent.includes('Đã gửi yêu cầu'));
    const sent=await page.evaluate(()=>window.testDesktopNotices);
    assert.equal(sent.length,1);assert.match(sent[0].title,/Thông báo thử/);
    assert.equal(await page.locator('#queue li').count(),0);
    assert.equal(await page.getByRole('button',{name:'Thử thông báo Windows'}).isEnabled(),true);
  } finally {await browser.close();}
});
