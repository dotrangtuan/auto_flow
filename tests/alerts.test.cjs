const {test}=require('node:test');
const assert=require('node:assert/strict');
const {setup}=require('./worker-harness.cjs');
const {FlowRpcTracker}=require('../rpc-tracker.js');
const P=require('../flow-protocol.js');
const F=require('./rpc-fixtures.cjs');
const settle=()=>new Promise(r=>setTimeout(r,10));

test('visible Flow tab still gets one desktop alert even when repeated by panel polling',async()=>{
  const e=setup();await e.send({type:'DEBUG_START'});e.detach();await settle();
  for(let n=0;n<3;n++)await e.send({type:'NOTIFY_RUN_ERROR',error:'same fatal error'});
  assert.equal(e.notices.length,0);assert.equal(e.systemNotices.length,1);
  assert.match(e.systemNotices[0].message,/Bộ theo dõi bị ngắt/);
  await e.send({type:'DEBUG_STOP'});
});
test('hidden or closed Flow tab gets a desktop alert without contacting its content script',async()=>{
  for(const options of [{hiddenTab:true},{missingTab:true}]){
    const e=setup(options);await e.send({type:'DEBUG_START'});e.remove();await settle();
    assert.equal(e.systemNotices.length,1);assert.match(e.systemNotices[0].message,/Tab Flow đã đóng/);
    assert.equal(e.notices.length,0);
    assert.equal(e.systemNotices[0].requireInteraction,true);await e.send({type:'DEBUG_STOP'});
  }
});
test('delivery failure returns content for the panel fallback without breaking a run',async()=>{
  const e=setup({missingTab:true,systemError:true});
  const r=await e.send({type:'NOTIFY_RUN_ERROR',error:'test failure'});
  assert.equal(r.ok,false);assert.match(r.notice.message,/test failure/);assert.equal(r.systemUnavailable,true);
});
test('disconnecting the panel during typing stops further input and releases the old session',async()=>{
  const e=setup();const disconnect=e.connect();await e.send({type:'DEBUG_START'});
  const typing=e.send({type:'DEBUG_SUBMIT',id:0,prompt:'fox',x:1,y:1});
  await settle();disconnect();await typing;await settle();
  assert.equal(e.commands.filter(c=>c.params.key==='Enter').length,0);
  assert.equal(e.systemNotices.length,1);assert.match(e.systemNotices[0].message,/Bảng điều khiển đã đóng/);
  assert.equal((await e.send({type:'DEBUG_START',batchId:'next'})).ok,true);
  await e.send({type:'DEBUG_STOP',batchId:'next'});
});
test('normal Stop followed by panel disconnect produces no error popup',async()=>{
  const e=setup();const disconnect=e.connect();await e.send({type:'DEBUG_START'});
  await e.send({type:'DEBUG_STOP'});disconnect();await settle();
  assert.equal(e.notices.length,0);assert.equal(e.systemNotices.length,0);
});
test('deadlines notify once, while retryable server failures stay silent',()=>{
  let now=0;const notices=[];const tracker=new FlowRpcTracker(P,()=>now,e=>notices.push(e));
  tracker.arm(0,1,'fox');tracker.bind('req',F.request('fox'));tracker.response('req',200,F.failure(14));
  assert.equal(notices.length,0);
  tracker.arm(0,2,'fox');now=100001;tracker.poll();tracker.poll();
  assert.equal(notices.length,1);assert.match(notices[0],/100 giây/);
});
test('download warning has distinct wording and a new run can notify again',async()=>{
  const e=setup();
  await e.send({type:'NOTIFY_RUN_ERROR',error:'stopped'});
  await e.send({type:'NOTIFY_RUN_ERROR',error:'download failed',kind:'download'});
  await e.send({type:'NOTIFY_RUN_ERROR',error:'stopped again',batchId:'new'});
  assert.equal(e.systemNotices.length,3);assert.match(e.systemNotices[1].title,/chưa tải/);
  assert.match(e.systemNotices[1].message,/Không cần tạo lại/);
});
test('denied desktop permission shows an actionable page fallback',async()=>{
  const e=setup({permissionDenied:true});
  const r=await e.send({type:'NOTIFY_RUN_ERROR',error:'Generation stopped'});
  assert.equal(e.systemNotices.length,0);assert.equal(e.notices.length,1);
  assert.equal(r.systemUnavailable,true);assert.equal(r.surface,'page');
  assert.match(e.notices[0].notice.message,/quyền thông báo/);
});
test('desktop notification can be tested without a Flow tab or a generation session',async()=>{
  const e=setup({missingTab:true});
  const r=await e.send({type:'NOTIFY_RUN_ERROR',kind:'test',tabId:undefined,error:'Desktop test'});
  assert.equal(r.surface,'system');assert.equal(e.systemNotices.length,1);
  assert.match(e.systemNotices[0].title,/Thông báo thử/);
  assert.equal(e.commands.length,0);assert.equal(e.notices.length,0);
});
