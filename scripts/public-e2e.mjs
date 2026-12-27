import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';

const base=(process.env.POS_E2E_URL||'https://dev.ahsanworks.com/projects/light-pos/').replace(/\/?$/,'/');
const password=process.env.POS_SEED_PASSWORD||'light-pos-demo';
const businesses={harbor:{label:'Harbor Café',marker:'Kopi Ombak Harbor'},garden:{label:'Garden Table',marker:'Teh Kebun Senja'},north:{label:'North Bakehouse',marker:'Roti Pagi Utara'}};
const accounts=[
  ['superadmin','superadmin','all'],
  ...Object.keys(businesses).flatMap(business=>['admin','cashier','manager','kitchen','display'].map(role=>[`${role}.${business}`,role,business])),
  ['manager.multi','manager','harbor']
];
const landing={cashier:/Fast order entry/,manager:/Service overview/,admin:/Tenant admin dashboard/,superadmin:/Business portfolio/,kitchen:/Kitchen/,display:/Menu display/};
const markerRoute={cashier:'cashier/order',manager:'manager/profitability',admin:'admin/menu',superadmin:'admin/menu',kitchen:'kitchen/dashboard',display:'display/dashboard'};

const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH||'/snap/bin/chromium',args:['--no-sandbox']});
try{
  for(const [username,role,business] of accounts){
    const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage(),errors=[];
    page.on('console',message=>{if(message.type()==='error'&&!/Failed to load resource:.*401/.test(message.text()))errors.push(`console: ${message.text()}`)});
    page.on('pageerror',error=>errors.push(`page: ${error.message}`));
    page.on('response',response=>{if(response.status()>=400&&!(response.status()===401&&response.url().endsWith('/api/session')))errors.push(`http ${response.status()}: ${response.url()}`)});
    await page.goto(base,{waitUntil:'networkidle'});
    await page.getByLabel('Username').fill(username);await page.getByRole('textbox',{name:'Password'}).fill(password);await page.getByRole('button',{name:'Sign in'}).click();
    await assertVisible(page.getByRole('heading',{name:landing[role]}),`${username} landing`);
    const selector=page.getByRole('combobox',{name:'Business'});if(business==='all')assert.equal(await selector.inputValue(),'All businesses',`${username} tenant indicator`);
    await page.goto(new URL(markerRoute[role],base).href,{waitUntil:'networkidle'});
    if(role==='superadmin'){
      for(const {marker} of Object.values(businesses))await assertVisible(page.getByText(marker,{exact:true}),`${username} portfolio marker ${marker}`);
      const tenantList=await page.evaluate(async path=>(await fetch(`${path}api/tenants`).then(response=>response.json())).tenants,new URL(base).pathname);
      await selector.click();assert.deepEqual((await page.getByRole('listbox',{name:'Businesses'}).getByRole('option').allTextContents()).sort(),['All businesses',...tenantList.map(tenant=>tenant.name)].sort());
      for(const [target,{marker}] of Object.entries(businesses)){const label=tenantList.find(tenant=>tenant.id===target).name;await selector.fill(label);await page.getByRole('option',{name:label,exact:true}).click();await assertVisible(page.getByText(marker,{exact:true}),`${username} switch ${target}`)}
    }else{
      await assertVisible(page.getByText(businesses[business].marker,{exact:true}),`${username} own marker`);
      for(const [foreign,{marker}] of Object.entries(businesses))if(foreign!==business)assert.equal(await page.getByText(marker,{exact:true}).count(),0,`${username} leaked ${foreign} marker`);
    }
    if(role==='admin'){await selector.click();const options=await page.getByRole('listbox',{name:'Businesses'}).getByRole('option').allTextContents();assert.equal(options.length,1,`${username} tenant choices`);assert.notEqual(options[0],'All businesses',`${username} cannot see global scope`);await page.keyboard.press('Escape')}
    if(role==='cashier'){if(await page.getByRole('button',{name:'Open shift'}).count()){await page.getByRole('button',{name:'Open shift'}).click();await page.getByLabel('Opening cash').fill('100000');await page.getByRole('button',{name:'Confirm open'}).click()}const product=page.getByRole('button',{name:new RegExp(businesses[business].marker)}).first();await product.click();await assertVisible(page.getByRole('dialog'),`${username} allowed order customization`);await page.getByRole('button',{name:'Close dialog'}).click()}
    if(username==='cashier.harbor'){
      const guest=`E2E Guest ${Date.now()}`,when=new Date(Date.now()+86_400_000),local=new Date(when.getTime()-when.getTimezoneOffset()*60_000).toISOString().slice(0,16);
      await page.getByRole('button',{name:/Reservations, \d+ active/}).click();
      const dialog=page.getByRole('dialog',{name:'Reservations'}),table=dialog.getByRole('table',{name:'Reservations'});
      await dialog.getByRole('button',{name:'New reservation'}).click();
      const form=dialog.getByRole('form',{name:'Reservation details'});
      await form.getByLabel('Date & time').fill(local);await form.getByLabel('Table').selectOption({index:1});await form.getByLabel('Customer name').fill(guest);await form.getByLabel('Phone (optional)').fill('+62 812 0000 1111');await form.getByLabel('Notes').fill('Public E2E reservation');
      await form.getByRole('button',{name:'Create reservation'}).click();
      await assertVisible(table.getByText(guest,{exact:true}),'reservation created and listed');
      await dialog.getByRole('button',{name:`Edit ${guest}`}).click();
      await form.getByLabel('Notes').fill('Public E2E reservation edited');await form.getByRole('button',{name:'Save reservation'}).click();
      await assertVisible(table.getByText('Public E2E reservation edited',{exact:true}),'reservation edited');
      await dialog.getByRole('button',{name:`Seat ${guest}`}).click();await assertVisible(dialog.getByRole('button',{name:`Complete ${guest}`}),'reservation seated');
      await dialog.getByRole('button',{name:`Complete ${guest}`}).click();await assertVisible(dialog.getByRole('button',{name:`Delete ${guest}`}),'reservation completed');
      await dialog.getByRole('button',{name:`Delete ${guest}`}).click();await table.getByText(guest,{exact:true}).waitFor({state:'detached',timeout:15000});
      await page.getByRole('button',{name:'Close dialog'}).click();
      await page.goto(new URL('reservations',base).href,{waitUntil:'networkidle'});
      const history=page.getByRole('table',{name:'Reservation history'});
      await assertVisible(history.getByText(guest,{exact:true}).first(),'reservation ledger keeps deleted record');
      for(const action of ['Create','Edit','Status','Delete'])assert.ok(await history.getByText(action,{exact:true}).count(),`reservation ledger ${action} event`);
      console.log(`PASS ${username} reservation lifecycle and ledger`);
    }
    if(role==='manager')await assertVisible(page.getByText(/Healthy|Watch|Low/),`${username} allowed profitability view`);
    if(role==='kitchen')await assertVisible(page.getByText(businesses[business].marker,{exact:true}).locator('..'),`${username} allowed availability view`);
    if(role==='display')assert.equal(await page.getByRole('main').getByRole('button').count(),0,`${username} display must stay read-only`);
    if(username==='admin.harbor'&&process.env.POS_E2E_MENU_IMPORT==='1'){
      const imported=`E2E Photo Menu ${Date.now()}`,photo=await page.evaluate(async name=>{const canvas=document.createElement('canvas');canvas.width=900;canvas.height=500;const context=canvas.getContext('2d');context.fillStyle='white';context.fillRect(0,0,900,500);context.fillStyle='black';context.font='bold 48px sans-serif';context.fillText('MENU',360,90);context.font='36px sans-serif';context.fillText(`${name}    Rp 37.000`,80,230);return Array.from(new Uint8Array(await (await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))).arrayBuffer()))},imported);
      await page.getByRole('button',{name:'Import from photos'}).click();await page.getByLabel('Menu photos').setInputFiles({name:'e2e-menu.png',mimeType:'image/png',buffer:Buffer.from(photo)});await page.getByRole('button',{name:'Read photos'}).click();try{await assertVisible(page.getByLabel('Imported item 1 name'),'photo import review')}catch(error){throw Error(`Photo import failed: ${await page.getByRole('alert').textContent().catch(()=>null)||'no UI error'}; ${errors.join('; ')}`,{cause:error})}await page.getByLabel('Imported item 1 name').fill(imported);await page.getByLabel('Imported item 1 description').fill('Public E2E import');await page.getByLabel('Imported item 1 category').fill('E2E');await page.getByLabel('Imported item 1 price').fill('37000');await page.getByRole('button',{name:/Save \d+ menu item/}).click();await assertVisible(page.getByText(imported,{exact:true}),'saved photo menu');await page.reload({waitUntil:'networkidle'});await assertVisible(page.getByText(imported,{exact:true}),'persisted photo menu');console.log(`PASS ${username} photo menu import`);
    }
    if(username==='manager.multi'){await selector.click();const assigned=(await page.getByRole('listbox',{name:'Businesses'}).getByRole('option').allTextContents()).filter(x=>x!=='All businesses').sort();assert.equal(assigned.length,2,`${username} assigned tenants`);const current=await selector.inputValue(),target=assigned.find(label=>label!==current)||assigned[0];await page.getByRole('option',{name:target,exact:true}).click();await page.waitForLoadState('networkidle');assert.equal(await selector.inputValue(),target,`${username} multi-business switch`)}
    if(!['admin','superadmin'].includes(role)){await page.goto(new URL('admin/menu',base).href,{waitUntil:'networkidle'});await assertVisible(page.getByRole('heading',{name:'Access unavailable'}),`${username} forbidden admin route`)}
    await page.setViewportSize({width:390,height:844});if(role==='display'){assert.equal(await page.locator('.mobile-menu').count(),0,`${username} kiosk has no navigation`)}else{await page.getByRole('button',{name:'Open navigation'}).click();const sidebar=page.locator('.mobile-sidebar');await assertVisible(sidebar.getByRole('button',{name:'Sign out'}),`${username} mobile sidebar logout`);await sidebar.getByRole('button',{name:'Sign out'}).click();await assertVisible(page.getByRole('heading',{name:'Sign in to your workspace'}),`${username} logout`)}
    assert.deepEqual(errors,[],`${username} browser errors`);await context.close();console.log(`PASS ${username} (${role}, ${business})`);
  }
}finally{await browser.close()}

async function assertVisible(locator,label){const visible=locator.filter({visible:true}).first();await visible.waitFor({state:'visible',timeout:15000});assert.equal(await visible.isVisible(),true,label)}
