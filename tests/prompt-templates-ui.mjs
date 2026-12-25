import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
import Database from 'better-sqlite3';
import {PromptTemplates} from '../server/prompt-templates/store.mjs';
import {fixture,inputs,lifecycle} from './helpers/prompt-lifecycle.mjs';

const root=path.resolve(import.meta.dirname,'..');
const evidence=path.resolve(process.env.PROMPT_TEST_EVIDENCE||path.join(root,'collab/results/PROMPT-TEMPLATES-20261104'));
await fs.mkdir(evidence,{recursive:true});
const temporary=await fs.mkdtemp(path.join(os.tmpdir(),'prompt-integrated-'));
const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
const origin=`http://127.0.0.1:${port}`;
let logs='',browser,page,cookie='',token='',passed=false;
const checks=[],errors=[],unexpected=[],requests=[];
const child=spawn(process.execPath,['server/index.mjs'],{cwd:root,env:{...process.env,PORT:String(port),NODE_ENV:'production',MEDIA_DATA_DIR:temporary,MEDIA_SKIP_IMPORT:'1',MEDIA_SKIP_RECONCILE:'1',MEDIA_NO_WATCH:'1',MEDIA_READONLY_FILES:'1',SHIGUANG_AUDIO_ANALYSIS:'0',PATH:path.join(temporary,'no-tools')},stdio:['ignore','pipe','pipe']});
child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);const exit=new Promise(r=>child.once('exit',r));
async function check(name,fn){await fn();checks.push(name);console.log('PASS '+name);}
const raw=(p,init={})=>fetch(origin+'/api'+p,{...init,headers:{cookie,origin,...init.headers}});
async function api(p,body,method){const r=await raw(p,{method:method||(body?'POST':'GET'),headers:{'content-type':'application/json','x-local-token':token},...(body?{body:JSON.stringify(body)}:{})});const v=await r.json();assert.ok(r.ok,JSON.stringify(v));return v;}
// 全局提示框会盖住右上角按钮（main 上同样偶发），点那里之前先逐个关掉
async function clearToasts(){const close=page.getByRole('button',{name:'关闭此提示'});for(let i=0;i<10&&await close.count();i++)await close.first().click().catch(()=>{});await expect(page.locator('.global-feedback-card')).toHaveCount(0);}
async function download(page,button){const event=page.waitForEvent('download');await button.click();return fs.readFile(await (await event).path());}
try{
 await expect.poll(()=>logs,{timeout:25000}).toContain(origin);
 const response=await fetch(origin+'/api/session'),identity=await response.json();token=identity.token;cookie=response.headers.get('set-cookie').split(';')[0];
 await check('Existing media server session/Host/origin/write-token protect all prompt APIs',async()=>{
  assert.equal(identity.app,'shiguang-local-media');assert.deepEqual((await api('/prompt-templates')).items,[]);
  assert.equal((await fetch(origin+'/api/prompt-templates')).status,401);
  assert.equal((await raw('/prompt-templates',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(fixture())})).status,403);
  assert.equal((await raw('/prompt-templates',{headers:{origin:'http://127.0.0.1:4328'}})).status,403);
  assert.equal((await raw('/prompt-templates/not-found')).status,400);
 });
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
 const context=await browser.newContext({viewport:{width:1600,height:1000},acceptDownloads:true});await context.addInitScript(()=>localStorage.setItem('shiguang.refreshSeconds','0'));
 context.on('request',r=>{const u=new URL(r.url());if(u.protocol.startsWith('http')){requests.push(u.pathname);if(u.origin!==origin)unexpected.push(r.url());}});
 page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.goto(origin);
 const nav=page.getByRole('navigation',{name:'主导航'}),item=name=>nav.getByRole('button',{name,exact:true});await item('提示词模板').click();
 const app=page.getByRole('region',{name:'提示词模板工作台'}),button=name=>app.getByRole('button',{name,exact:true}),menuItem=name=>app.getByRole('menu',{name:'更多模板操作'}).getByRole('menuitem',{name,exact:true}),more=async name=>{await button('更多').click();await menuItem(name).click();},libraryItem=name=>app.getByRole('menu',{name:'模板库操作'}).getByRole('menuitem',{name,exact:true}),library=async name=>{await button('模板库').click();await libraryItem(name).click();};let templateId;
 await check('Native React workspace, same navigation/settings/service and no iframe',async()=>{
  await expect(app.getByRole('heading',{name:'从一个好用的模板开始'})).toBeVisible();await expect(page.locator('iframe')).toHaveCount(0);await expect(button('模板库')).toBeVisible();await expect(app.getByRole('button',{name:'提示词界面设置'})).toBeVisible();await expect(app.locator('.prompt-head .prompt-actions-sep')).toHaveCount(0);await expect(app.getByRole('heading',{level:1,name:'提示词模板'})).toHaveCount(1);await expect(app.getByText('固定规则，填写关键内容，得到完整提示词。')).toHaveCount(0);
  assert.deepEqual(await page.locator('#navigation-design > button').evaluateAll(xs=>xs.map(x=>x.getAttribute('aria-label'))),['项目','素材使用','项目资产','剧本','生成视频','项目音乐','分镜设计','提示词模板']);
  await expect(page.getByRole('combobox',{name:'当前项目',exact:true})).toHaveCount(0);await expect(app.locator('.prompt-storage')).toContainText('SQLite');
  await button('选用内置模板').first().click();await expect(page.locator('.prompt-version-list article')).toHaveCount(4);await page.getByRole('button',{name:'关闭面板'}).click();
 });
 await check('Create/edit template, detect inputs and configure multiselect/number/optional fields',async()=>{
  await button('新建模板').first().click();const modal=page.getByRole('dialog',{name:'编辑提示词模板'});
  await modal.getByRole('textbox',{name:'模板名称',exact:true}).fill(fixture().name);await modal.getByRole('textbox',{name:'用途说明'}).fill(fixture().description);
  await modal.getByRole('textbox',{name:'模板正文',exact:true}).fill(fixture().body);await modal.getByRole('button',{name:'识别输入项'}).click();
  await modal.getByLabel('风格输入类型',{exact:true}).selectOption('multiselect');await modal.getByLabel('风格选项',{exact:true}).fill('纪实\n温暖\n悬疑');
  await modal.getByLabel('时长输入类型',{exact:true}).selectOption('number');await modal.getByLabel('时长默认值',{exact:true}).fill('15');
  await modal.getByLabel('补充必填',{exact:true}).uncheck();await modal.getByRole('button',{name:'保存模板',exact:true}).click();await expect(modal).toHaveCount(0);
  templateId=(await api('/prompt-templates')).items[0].id;await expect(app.getByRole('heading',{name:/合成情绪模板/})).toBeVisible();
 });
 const current=()=>api('/prompt-templates/'+templateId);
 await check('Real-time prompt, multiselect, autosaved draft, immutable generation record and TXT export',async()=>{
  await app.getByLabel('主题',{exact:true}).fill(inputs.主题);await app.getByRole('checkbox',{name:'温暖',exact:true}).check();await app.getByRole('checkbox',{name:'纪实',exact:true}).check();await app.getByLabel('时长',{exact:true}).fill('20');
  await expect(app.getByLabel('完整提示词内容')).toContainText('温暖、纪实');await expect(app.getByLabel('完整提示词内容')).not.toContainText('补充：');
  await expect(app.getByTestId('prompt-save-status')).toHaveText('草稿已保存到数据库');assert.deepEqual((await current()).draft.values,inputs);
  await button('保存记录').click();await expect.poll(async()=>(await api('/prompt-templates/'+templateId+'/records')).total).toBe(1);
  await button('保存记录').click();assert.equal((await api('/prompt-templates/'+templateId+'/records')).total,1);
  const bytes=await download(page,button('TXT'));assert.equal(bytes.toString(),(await api('/prompt-templates/'+templateId+'/records')).items[0].prompt);
  await item('项目').click();await item('提示词模板').click();await expect(app.getByLabel('主题',{exact:true})).toHaveValue(inputs.主题);
  await page.reload();await item('提示词模板').click();await expect(app.getByLabel('主题',{exact:true})).toHaveValue(inputs.主题);
 });
 await check('Complete version inspection, rollback creates v3 and keeps v2/old input/history',async()=>{
  await button('编辑模板').click();const modal=page.getByRole('dialog');await modal.getByLabel('模板正文',{exact:true}).fill(fixture().body+'\n第二版规则');await modal.getByRole('button',{name:'保存模板'}).click();
  await expect.poll(async()=>(await current()).current_version).toBe(2);await expect(button('下载旧版草稿')).toBeVisible();await more('历史版本');
  await expect(page.locator('.prompt-version-list article')).toHaveCount(2);await page.getByRole('button',{name:'回滚到 v1',exact:true}).click();await expect.poll(async()=>(await current()).current_version).toBe(3);
  assert.equal((await current()).definition.body,fixture().body);assert.equal((await api('/prompt-templates/'+templateId+'/versions')).length,3);
  await more('生成记录');await expect(page.locator('.prompt-version-list article')).toHaveCount(1);await page.getByText('查看本次输入与完整模板快照',{exact:true}).click();await expect(page.locator('.prompt-version-list')).toContainText(inputs.主题);await page.getByRole('button',{name:'关闭面板'}).click();
 });
 await check('Delete hides only; deleted list allows complete history and restore',async()=>{
  await clearToasts();/* 上一项的成功提示在右上角盖住「更多」，鼠标移上去会暂停计时，先关掉 */await more('删除模板');await expect(app.getByRole('heading',{name:'从一个好用的模板开始'})).toBeVisible();assert.equal((await api('/prompt-templates')).items.length,0);
  await button('已删除').click();await expect(button('恢复模板')).toBeVisible();await expect(app.getByLabel('主题',{exact:true})).toBeDisabled();assert.equal((await api('/prompt-templates/'+templateId+'/records')).total,1);
  await button('恢复模板').click();await button('正常').click();await expect(app.getByRole('heading',{name:/合成情绪模板/})).toBeVisible();assert.equal((await current()).deleted_at,null);
 });
 await check('Single-template JSON export/reimport keeps definition under a new stable ID',async()=>{
  const before=(await current()).definition,bytes=await (await button('更多').click(),download(page,menuItem('导出模板')));assert.deepEqual(JSON.parse(bytes).template,before);
  await app.locator('input[type=file]').first().setInputFiles({name:'模板.json',mimeType:'application/json',buffer:bytes});await expect.poll(async()=>(await api('/prompt-templates')).items.length).toBe(2);
  const rows=(await api('/prompt-templates')).items;templateId=rows.find(r=>r.id!==templateId).id;assert.deepEqual((await current()).definition,before);
 });
 await check('Six outer themes also style prompt fields, preview and dialogs without losing inputs',async()=>{
  await clearToasts();await app.getByLabel('主题',{exact:true}).fill('主题切换保留');const colors={};
  for(const theme of ['forest','dark','midnight','sepia','graphite','ocean']){
   await button('提示词界面设置').click();const settings=page.getByRole('dialog',{name:'界面设置'});await settings.locator('[data-theme-option="'+theme+'"]').click();await settings.getByRole('button',{name:'完成'}).click();await expect(page.locator('html')).toHaveAttribute('data-theme',theme);await expect(app.getByLabel('主题',{exact:true})).toHaveValue('主题切换保留');
   const color=await app.locator('.prompt-form').evaluate(el=>getComputedStyle(el).backgroundColor);colors[theme]=color;await button('编辑模板').click();assert.equal(await page.locator('.prompt-modal').evaluate(el=>getComputedStyle(el).backgroundColor),color);await page.getByRole('button',{name:'关闭面板'}).click();await page.screenshot({path:path.join(evidence,'prompt-'+theme+'.png')});
  }assert.ok(new Set(Object.values(colors)).size>=4);await fs.writeFile(path.join(evidence,'theme-colors.json'),JSON.stringify(colors,null,2));
 });
 await check('Conflict preserves local text, can export before explicitly rereading current database version',async()=>{
  await expect(app.getByTestId('prompt-save-status')).toHaveText('草稿已保存到数据库');const t=await current();await api('/prompt-templates/'+templateId,{definition:{...t.definition,description:'其他窗口编辑'},expected_revision:t.revision},'PUT');
  await app.getByLabel('主题',{exact:true}).fill('本地尚未保存的内容');await expect(app.getByRole('alert')).toContainText('模板已被更新');await expect(app.getByLabel('主题',{exact:true})).toHaveValue('本地尚未保存的内容');
  const bytes=await download(page,button('下载本次输入'));assert.equal(JSON.parse(bytes).主题,'本地尚未保存的内容');await library('重新读取');await expect(app.getByRole('alert')).toHaveCount(0);await expect(app.locator('.prompt-head')).toContainText('其他窗口编辑');
 });
 await check('Complete backup/download/preview/restore including soft-deleted history, then harmless repeat restore',async()=>{
  const db=new Database(':memory:');const store=new PromptTemplates({db,dataDir:temporary}).init();const {backup}=lifecycle(store);db.close();
  await app.locator('input[type=file]').nth(1).setInputFiles({name:'完整备份.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});await expect(page.getByRole('dialog',{name:'恢复提示词备份'})).toContainText('已删除 1 个');await page.getByRole('button',{name:'确认恢复备份'}).click();await expect(page.getByRole('dialog',{name:'恢复提示词备份'})).toHaveCount(0);
  const bytes=await (await button('模板库').click(),download(page,libraryItem('完整备份'))),all=JSON.parse(bytes);const templateTables=all.templates?.tables||all.tables;assert.equal(templateTables.prompt_templates.length,3);assert.equal(templateTables.prompt_templates.filter(t=>t.deleted_at!==null).length,1);
  await app.locator('input[type=file]').nth(1).setInputFiles({name:'再次恢复.json',mimeType:'application/json',buffer:bytes});await expect(page.getByRole('dialog',{name:'恢复提示词备份'})).toContainText('将新增 0 行');await page.getByRole('button',{name:'确认恢复备份'}).click();await expect(page.getByRole('dialog',{name:'恢复提示词备份'})).toHaveCount(0);
  assert.ok((await fs.readdir(path.join(temporary,'backups'))).filter(n=>n.startsWith('prompt-templates-before-restore')||n.startsWith('prompt-codex-before-restore')).length===2);
 });
 await check('Desktop/tablet/mobile fit page width; no external requests, uncaught browser errors or material-data mixing',async()=>{
  for(const width of [1600,1280,1024,390,320]){await page.setViewportSize({width,height:950});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow at '+width);await page.screenshot({path:path.join(evidence,'prompt-width-'+width+'.png')});}
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(await api('/projects'),[]);
 });
 await check('Drag saves fixed database order, keyboard works inside filters, edits and reload retain order, stale order never overwrites',async()=>{
  await page.setViewportSize({width:1600,height:1000});for(const name of ['排序验收甲','排序验收乙','排序验收丙'])await api('/prompt-templates',{...fixture(),name});await clearToasts();await library('重新读取');const before=(await api('/prompt-templates')).items.map(t=>t.id);await expect(app.locator('.prompt-template-row')).toHaveCount(before.length);const chosen=await app.locator('.prompt-template.selected').locator('..').getAttribute('data-template-id'),source=before.at(-1),target=before[0];await app.locator('[data-template-id="'+source+'"]').getByRole('button',{name:/拖动排序/}).dragTo(app.locator('[data-template-id="'+target+'"]'));const moved=[source,...before.slice(0,-1)];await expect.poll(async()=>(await api('/prompt-templates')).items.map(t=>t.id)).toEqual(moved);assert.equal(await app.locator('.prompt-template.selected').locator('..').getAttribute('data-template-id'),chosen);const selected=await api('/prompt-templates/'+chosen);await api('/prompt-templates/'+chosen,{definition:{...selected.definition,description:'更新后顺序保持'},expected_revision:selected.revision},'PUT');assert.deepEqual((await api('/prompt-templates')).items.map(t=>t.id),moved);await page.reload();await expect(app.locator('.prompt-template-row')).toHaveCount(moved.length);assert.deepEqual(await app.locator('.prompt-template-row').evaluateAll(rows=>rows.map(row=>row.dataset.templateId)),moved);
  await app.getByLabel('搜索提示词模板').fill('排序验收');const shown=await app.locator('.prompt-template-row').evaluateAll(rows=>rows.map(row=>row.dataset.templateId));assert.equal(shown.length,3);const fullBefore=(await api('/prompt-templates')).items.map(t=>t.id);await app.locator('[data-template-id="'+shown[1]+'"]').getByRole('button',{name:/拖动排序/}).press('Alt+ArrowUp');const visibleNext=[shown[1],shown[0],shown[2]];let at=0;const filteredExpected=fullBefore.map(id=>shown.includes(id)?visibleNext[at++]:id);await expect.poll(async()=>(await api('/prompt-templates')).items.map(t=>t.id)).toEqual(filteredExpected);await expect.poll(()=>app.locator('.prompt-template-row').evaluateAll(rows=>rows.map(row=>row.dataset.templateId))).toEqual(visibleNext);await expect(app.locator('.prompt-order-handle').first()).toBeEnabled();await page.route('**/api/prompt-templates/order',route=>route.fulfill({status:409,json:{error:'模板列表或顺序已在别处更新，请重新读取后再拖动',code:'PROMPT_CONFLICT'}}));await app.locator('[data-template-id="'+visibleNext[1]+'"]').getByRole('button',{name:/拖动排序/}).press('Alt+ArrowUp');await expect(app.locator('.prompt-alert')).toContainText('顺序已在别处更新');assert.deepEqual((await api('/prompt-templates')).items.map(t=>t.id),filteredExpected);await page.unroute('**/api/prompt-templates/order');await page.screenshot({path:path.join(evidence,'template-order-desktop.png')});await page.setViewportSize({width:390,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:path.join(evidence,'template-order-mobile.png')});
 });
 await check('Header copy button, fill/Codex tabs and the More menu keep every action reachable',async()=>{
  await page.setViewportSize({width:1440,height:900});await app.getByLabel('搜索提示词模板').fill('');await api('/prompt-templates',{...fixture(),name:'标签验收模板'});
  await clearToasts();await library('重新读取');await app.locator('.prompt-template-list').getByRole('button').filter({hasText:'标签验收模板'}).click();await expect(app.getByRole('heading',{name:/标签验收模板/})).toBeVisible();
  await page.reload();await expect(app.getByRole('heading',{name:/标签验收模板/})).toBeVisible();
  const fillTab=app.getByRole('tab',{name:'填写与复制',exact:true}),codexTab=app.getByRole('tab',{name:/用 Codex 生成/}),chat=page.getByRole('region',{name:'Codex 图文对话'}),topCopy=app.locator('.prompt-preview header').getByRole('button',{name:'复制完整提示词',exact:true}),bottomCopy=app.locator('.prompt-output-actions').getByRole('button',{name:'复制完整提示词',exact:true});
  // 默认停在「填写与复制」，Codex 区隐藏但不卸载
  await expect(fillTab).toHaveAttribute('aria-selected','true');await expect(codexTab).toHaveAttribute('aria-selected','false');await expect(app.locator('#prompt-panel-fill')).toBeVisible();await expect(chat).toBeHidden();assert.equal(await page.locator('.codex-chat').count(),1,'Codex area stays mounted while hidden');
  // 顶部复制按钮：必填缺失时置灰；填齐后复制的内容与预览、底部按钮一致
  await expect(topCopy).toBeVisible();await expect(bottomCopy).toHaveCount(1);await expect(topCopy).toBeDisabled();
  await page.evaluate(()=>{window.__copied=[];Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.__copied.push(t)}}})});
  await app.getByLabel('主题',{exact:true}).fill('标签页验收主题');await expect(topCopy).toBeEnabled();const box=await topCopy.boundingBox();assert.ok(box&&box.y+box.height<=900,'header copy button is on the first screen');
  await topCopy.click();await bottomCopy.click();const copied=await page.evaluate(()=>window.__copied);assert.equal(copied.length,2);assert.equal(copied[0],copied[1]);assert.ok(copied[0].includes('主题：标签页验收主题'));assert.equal(copied[0],await app.getByLabel('完整提示词内容').textContent());
  // 切到「用 Codex 生成」再切回：填写内容保留，键盘左右键可切换
  const otherTab=await browser.newPage();
  await otherTab.addInitScript(()=>localStorage.setItem('shiguang.browserMemory.v1',JSON.stringify({location:false})));
  await otherTab.goto(page.url());
  await otherTab.locator('#prompt-tab-codex').click();
  await expect(otherTab).toHaveURL(/prompt-templates\?tab=codex$/);
  await otherTab.reload();
  await expect(otherTab.locator('#prompt-tab-codex')).toHaveAttribute('aria-selected','true');
  await otherTab.close();
  await codexTab.click();await expect(codexTab).toHaveAttribute('aria-selected','true');await expect(chat).toBeVisible();await expect(app.locator('#prompt-panel-fill')).toBeHidden();await expect(topCopy).toBeHidden();await page.screenshot({path:path.join(evidence,'prompt-tab-codex.png')});
  await codexTab.press('ArrowLeft');await expect(fillTab).toBeFocused();await expect(fillTab).toHaveAttribute('aria-selected','true');await expect(app.getByLabel('主题',{exact:true})).toHaveValue('标签页验收主题');await fillTab.press('End');await expect(codexTab).toBeFocused();await codexTab.press('Home');await expect(fillTab).toHaveAttribute('aria-selected','true');
  // 操作按钮只剩「编辑模板」+「更多」；更多菜单顺序固定，删除在最后且为红色
  const heading=app.locator('.prompt-head');assert.deepEqual(await heading.locator(':scope > .prompt-actions > button, :scope > .prompt-actions > .prompt-more > button').evaluateAll(xs=>xs.map(x=>x.getAttribute('aria-label')||x.textContent.trim())),['编辑模板','更多','模板库','提示词界面设置']);
  const more=button('更多'),menu=app.getByRole('menu',{name:'更多模板操作'});await expect(more).toHaveAttribute('aria-expanded','false');await more.click();await expect(more).toHaveAttribute('aria-expanded','true');
  assert.deepEqual(await menu.getByRole('menuitem').evaluateAll(xs=>xs.map(x=>x.textContent.trim())),['复制模板','导出模板','历史版本','生成记录','删除模板']);await expect(menu.getByRole('menuitem').first()).toBeFocused();
  const colors=await menu.getByRole('menuitem').evaluateAll(xs=>xs.map(x=>getComputedStyle(x).color));assert.notEqual(colors[4],colors[0],'delete is styled as dangerous');await page.screenshot({path:path.join(evidence,'prompt-more-menu.png')});
  await page.keyboard.press('ArrowDown');await expect(menu.getByRole('menuitem',{name:'导出模板'})).toBeFocused();await page.keyboard.press('End');await expect(menu.getByRole('menuitem',{name:'删除模板'})).toBeFocused();await page.keyboard.press('ArrowDown');await expect(menu.getByRole('menuitem',{name:'复制模板'})).toBeFocused();
  await page.keyboard.press('Escape');await expect(menu).toHaveCount(0);await expect(more).toBeFocused();
  await more.click();await expect(menu).toBeVisible();await app.locator('.prompt-preview pre').click();await expect(menu).toHaveCount(0);
  await more.click();await menu.getByRole('menuitem',{name:'历史版本'}).click();await expect(page.getByRole('dialog',{name:'模板历史版本'})).toBeVisible();await expect(menu).toHaveCount(0);await page.getByRole('button',{name:'关闭面板'}).click();await expect(more).toBeFocused();
  for(const width of [1024,760]){await page.setViewportSize({width,height:900});await more.click();const r=await menu.boundingBox();assert.ok(r&&r.x>=0&&r.x+r.width<=width,'menu fits at '+width);await page.keyboard.press('Escape');}
  // 顶部复制按钮在默认横向位置完整可见：按每个会裁切的祖先和视口求交，并命中点测按钮右缘；主区不得横向溢出
  const fullyVisible=loc=>loc.evaluate(el=>{const main=document.querySelector('.prompt-main');el.scrollIntoView({block:'center',inline:'nearest'});const r=el.getBoundingClientRect(),problems=[];
   if(main.scrollLeft!==0)problems.push('main scrolled '+main.scrollLeft);if(main.scrollWidth>main.clientWidth+1)problems.push('main overflow '+main.scrollWidth+'>'+main.clientWidth);
   if(r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight)problems.push('viewport');
   for(let p=el.parentElement;p;p=p.parentElement){const c=getComputedStyle(p);if(/auto|scroll|hidden|clip/.test(c.overflowX+' '+c.overflowY)){const q=p.getBoundingClientRect();if(r.left<q.left-.5||r.right>q.right+.5||r.top<q.top-.5||r.bottom>q.bottom+.5)problems.push('clipped by '+p.className)}}
   for(const x of [r.left+3,r.right-3]){const hit=document.elementFromPoint(x,r.top+r.height/2);if(!hit||!el.contains(hit))problems.push('hit '+x)}return problems;});
  await clearToasts();
  for(const width of [1440,1024,760]){await page.setViewportSize({width,height:900});await expect(fillTab).toHaveAttribute('aria-selected','true');await page.locator('.prompt-main').evaluate(m=>{m.scrollTop=0;m.scrollLeft=0});
   assert.deepEqual(await fullyVisible(topCopy),[],'header copy fully visible at '+width);assert.deepEqual(await fullyVisible(bottomCopy),[],'bottom copy fully visible at '+width);await expect(topCopy).toBeEnabled();
   await page.locator('.prompt-main').evaluate(m=>{m.scrollTop=0});await page.screenshot({path:path.join(evidence,'prompt-copy-'+width+'.png')});}
  await page.evaluate(()=>{window.__copied=[]});await topCopy.click();assert.equal((await page.evaluate(()=>window.__copied)).length,1);
  await page.setViewportSize({width:1440,height:900});await page.screenshot({path:path.join(evidence,'prompt-tab-fill.png')});
 });
await check('Round 2: list-style sidebar, compact header with 模板库 menu, field help hidden, only 更新于 shown',async()=>{
  await page.setViewportSize({width:1440,height:900});await app.getByLabel('搜索提示词模板').fill('');const base=fixture();
  await api('/prompt-templates',{...base,name:'第二轮验收模板',description:'第二轮说明文字',fields:base.fields.map((f,i)=>i?f:{...f,help:'不应显示的字段说明'})});
  await clearToasts();await library('重新读取');await app.locator('.prompt-template-list').getByRole('button').filter({hasText:'第二轮验收模板'}).click();
  // 顶部：模板名 · 版本 · 说明同一行；下一行只写「更新于」，创建时间在悬停提示里；没有页面大标题和副标题
  const head=app.locator('.prompt-head');await expect(head.locator('h2')).toHaveText('第二轮验收模板');await expect(head.locator('.prompt-version')).toHaveText(/^v\d+$/);await expect(head.locator('.prompt-head-desc')).toContainText('第二轮说明文字');
  const updated=app.locator('.prompt-updated');await expect(updated).toHaveText(/^更新于 \d{4}\/\d{1,2}\/\d{1,2} \d{2}:\d{2}$/);assert.match(await updated.getAttribute('title'),/^创建：.+　更新：.+$/);
  await expect(app.getByText('固定规则，填写关键内容，得到完整提示词。')).toHaveCount(0);await expect(app.getByRole('heading',{level:1,name:'提示词模板'})).toHaveCount(1);
  const titleBox=await head.locator('h2').boundingBox(),actionsBox=await head.locator('.prompt-actions').boundingBox();assert.ok(Math.abs((titleBox.y+titleBox.height/2)-(actionsBox.y+actionsBox.height/2))<8,'title and actions share one row at 1440');
  const tabTop=await app.locator('.prompt-tabs').evaluate(t=>t.getBoundingClientRect().top-document.querySelector('.prompt-main').getBoundingClientRect().top);assert.ok(tabTop<130,'tabs moved up: '+tabTop);
  // 字段说明（help）不再显示，数据仍在
  await expect(app.getByText('不应显示的字段说明')).toHaveCount(0);await expect(app.locator('.prompt-field em')).toHaveCount(0);const r2id=(await api('/prompt-templates')).items.find(t=>t.name==='第二轮验收模板').id;assert.equal((await api('/prompt-templates/'+r2id)).definition.fields[0].help,'不应显示的字段说明');
  // 模板库菜单：顺序、键盘、Esc 回焦、点外面关闭、和「更多」互斥
  const lib=button('模板库'),libMenu=app.getByRole('menu',{name:'模板库操作'}),moreMenu=app.getByRole('menu',{name:'更多模板操作'});await expect(lib).toHaveAttribute('aria-expanded','false');await lib.click();await expect(lib).toHaveAttribute('aria-expanded','true');
  assert.deepEqual(await libMenu.getByRole('menuitem').evaluateAll(xs=>xs.map(x=>x.textContent.trim())),['重新读取','导入模板','完整备份','恢复备份']);await expect(libMenu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');await expect(libraryItem('导入模板')).toBeFocused();await page.keyboard.press('End');await expect(libraryItem('恢复备份')).toBeFocused();await page.keyboard.press('ArrowDown');await expect(libraryItem('重新读取')).toBeFocused();
  await page.screenshot({path:path.join(evidence,'prompt-r2-library-menu.png')});await page.keyboard.press('Escape');await expect(libMenu).toHaveCount(0);await expect(lib).toBeFocused();
  await lib.click();await expect(libMenu).toBeVisible();await app.locator('.prompt-preview pre').click();await expect(libMenu).toHaveCount(0);
  await button('更多').click();await expect(moreMenu).toBeVisible();await lib.click();await expect(moreMenu).toHaveCount(0);await expect(libMenu).toBeVisible();await page.keyboard.press('Escape');
  const chooser=page.waitForEvent('filechooser');await lib.click();await libraryItem('导入模板').click();await chooser;await expect(libMenu).toHaveCount(0);
  // 左栏：列表行等高、选中有 aria-current、悬停底色和选中不同、拖拽柄平时隐藏；没有星形图标；底部两个按钮并排
  const rows=app.locator('.prompt-template-list .prompt-template'),heights=await rows.evaluateAll(xs=>xs.map(x=>Math.round(x.getBoundingClientRect().height)));assert.ok(heights.length>3&&heights.every(h=>h===heights[0]&&h>=44&&h<=56),'uniform row heights '+heights);
  assert.equal(await rows.locator('svg').count(),0,'no per-row icon');const selected=app.locator('.prompt-template.selected');await expect(selected).toHaveAttribute('aria-current','true');await expect(selected).toContainText('第二轮验收模板');
  const other=app.locator('.prompt-template-row').filter({hasNot:app.locator('.prompt-template.selected')}).first(),otherHandle=other.locator('.prompt-order-handle');
  await page.mouse.move(5,5);assert.equal(await otherHandle.evaluate(x=>getComputedStyle(x).opacity),'0');await other.locator('.prompt-template').hover();await expect.poll(()=>otherHandle.evaluate(x=>getComputedStyle(x).opacity)).toBe('1');
  const bg=l=>l.evaluate(x=>getComputedStyle(x).backgroundColor);assert.notEqual(await bg(other.locator('.prompt-template')),await bg(selected),'hover differs from selected');
  await page.mouse.move(5,5);await otherHandle.focus();assert.equal(await otherHandle.evaluate(x=>getComputedStyle(x).opacity),'1','keyboard focus shows the handle');
  const nb=await app.locator('.prompt-new-row .prompt-new').evaluateAll(xs=>xs.map(x=>{const r=x.getBoundingClientRect();return {t:x.textContent.trim(),y:Math.round(r.top),b:r.bottom}}));assert.deepEqual(nb.map(x=>x.t),['新建模板','选用内置模板']);assert.equal(nb[0].y,nb[1].y,'buttons side by side');
  const sideBottom=await app.locator('.prompt-library').evaluate(x=>x.getBoundingClientRect().bottom);assert.ok(sideBottom-nb[0].b<90,'buttons pinned near the sidebar bottom');
  await page.screenshot({path:path.join(evidence,'prompt-r2-1440.png')});
  // 1024 / 760：顶部按钮完整可见、主区不横向溢出，菜单不出视口
  for(const width of [1024,760]){await page.setViewportSize({width,height:900});await page.locator('.prompt-main').evaluate(m=>{m.scrollTop=0;m.scrollLeft=0});
   const problems=await head.locator('.prompt-actions > button, .prompt-actions > .prompt-more > button').evaluateAll((xs,w)=>{const main=document.querySelector('.prompt-main'),out=[];if(main.scrollWidth>main.clientWidth+1)out.push('main overflow');for(const x of xs){const r=x.getBoundingClientRect(),q=main.getBoundingClientRect();if(r.left<q.left-.5||r.right>q.right+.5||r.right>w)out.push('clipped '+(x.getAttribute('aria-label')||x.textContent.trim()))}return out},width);assert.deepEqual(problems,[],'header at '+width);
   await lib.click();const r=await libMenu.boundingBox();assert.ok(r&&r.x>=0&&r.x+r.width<=width,'library menu fits at '+width);await page.keyboard.press('Escape');await page.screenshot({path:path.join(evidence,'prompt-r2-'+width+'.png')});}
  await page.setViewportSize({width:1440,height:900});
 });
await check('Global feedback moves to the top-left while a modal is open, so it never covers the dialog close button',async()=>{
  await page.setViewportSize({width:1440,height:900});await clearToasts();await app.getByLabel('主题',{exact:true}).fill('提示位置验收');
  const region=page.locator('[data-global-feedback="true"]').last(),card=page.locator('.global-feedback-card').filter({hasText:'生成记录已保存'});
  await button('保存记录').click();await expect(card).toBeVisible();await card.hover();/* 悬停暂停自动消失（成功提示只停 4 秒），后面用键盘打开弹窗，避免鼠标移走 */
  let r=await region.boundingBox();assert.ok(r&&1440-(r.x+r.width)<=40,'no modal: feedback stays top-right '+JSON.stringify(r));
  await page.screenshot({path:path.join(evidence,'feedback-no-modal.png')});
  await button('编辑模板').focus();await page.keyboard.press('Enter');const dialog=page.getByRole('dialog',{name:'编辑提示词模板'}),close=dialog.getByRole('button',{name:'关闭面板'});await expect(dialog).toBeVisible();await expect(dialog.locator('.global-feedback-card').filter({hasText:'生成记录已保存'})).toBeVisible();/* 提示随弹窗进入顶层（不被遮罩盖住）后再量位置 */
  r=await card.boundingBox();const c=await close.boundingBox();assert.ok(r&&r.x<=40,'modal open: feedback moved top-left '+JSON.stringify(r));
  assert.ok(r.x+r.width<c.x||r.y>c.y+c.height||r.y+r.height<c.y,'feedback does not overlap the close button');
  const hit=await close.evaluate(el=>{const b=el.getBoundingClientRect(),h=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return !!h&&el.contains(h)});assert.ok(hit,'close button is the top element at its centre');
  await page.waitForTimeout(400);/* 进入弹窗时淡入动画会重播，等它结束再截图 */await page.screenshot({path:path.join(evidence,'feedback-modal-left.png')});
  const clear=async(box,closeBtn,label)=>{const r0=await box.boundingBox(),c0=await closeBtn.boundingBox();assert.ok(r0&&c0,label+': boxes');assert.ok(r0.x+r0.width<c0.x||r0.y>c0.y+c0.height||r0.y+r0.height<c0.y,label+': feedback does not overlap the close button '+JSON.stringify({r0,c0}));assert.ok(await closeBtn.evaluate(el=>{const b=el.getBoundingClientRect(),h=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return !!h&&el.contains(h)}),label+': close button is the top element');};
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(250);await expect(dialog.locator('.global-feedback-card').first()).toBeVisible();await clear(dialog.locator('.global-feedback-card').first(),close,'native dialog at 390');await page.screenshot({path:path.join(evidence,'feedback-modal-390.png')});await page.setViewportSize({width:1440,height:900});
  await close.click({timeout:2000});await expect(dialog).toHaveCount(0);
  if(await card.count()){r=await region.boundingBox();assert.ok(r&&1440-(r.x+r.width)<=40,'after closing the modal feedback returns top-right');}
  // aria-modal 弹窗（界面设置，不是原生 dialog）：提示留在 body，同样挪到左上角；关闭后回到右上角
  await clearToasts();await page.evaluate(()=>{window.__copied=[];Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.__copied.push(t)}}})});
  const copied=page.locator('.global-feedback-card').filter({hasText:'已复制'});await app.locator('.prompt-preview header').getByRole('button',{name:'复制完整提示词',exact:true}).click();await expect(copied).toBeVisible();await copied.hover();
  await app.getByRole('button',{name:'提示词界面设置'}).focus();await page.keyboard.press('Enter');const settings=page.getByRole('dialog',{name:'界面设置'}),closeSettings=settings.getByRole('button',{name:'关闭界面设置'});await expect(settings).toBeVisible();await expect(copied).toBeVisible();
  r=await copied.boundingBox();assert.ok(r&&r.x<=40,'aria-modal open: feedback moved top-left '+JSON.stringify(r));await clear(copied,closeSettings,'aria-modal at 1440');await page.waitForTimeout(250);await page.screenshot({path:path.join(evidence,'feedback-aria-modal-left.png')});
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(250);await clear(copied,closeSettings,'aria-modal at 390');await page.screenshot({path:path.join(evidence,'feedback-aria-modal-390.png')});await page.setViewportSize({width:1440,height:900});
  await closeSettings.click({timeout:2000});await expect(settings).toHaveCount(0);if(await copied.count()){r=await copied.boundingBox();assert.ok(r&&1440-(r.x+r.width)<=40,'after closing aria-modal feedback returns top-right '+JSON.stringify(r));}
  await page.setViewportSize({width:1440,height:900});
 });
await check('Hidden aria-modal leftovers do not move the feedback; at 560 and boundary widths it avoids and lets the real close button close',async()=>{
  await page.setViewportSize({width:1440,height:900});await clearToasts();
  await page.evaluate(()=>{window.__copied=[];Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.__copied.push(t)}}})});
  const copied=page.locator('.global-feedback-card').first(),copy=app.locator('.prompt-preview header').getByRole('button',{name:'复制完整提示词',exact:true});
  /* 同一条提示 10 秒内不会重复弹出（feedback-store 去重），所以轮流用三种真实提示，重复用到同一种时先等满 10 秒 */
  const sources=[['浏览器未允许剪贴板',async()=>{await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('denied')}});await copy.click();}],['生成记录已保存',async()=>{await app.getByLabel('主题',{exact:true}).fill('提示位置矩阵');await button('保存记录').click();}],['已复制',async()=>{await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{}});await copy.click();}]];
  const used=new Map([['已复制',Date.now()],['生成记录已保存',Date.now()]]);let turn=0;/* 上一项检查刚弹过这两种 */
  const right=async(w,label)=>{const r=await copied.boundingBox();assert.ok(r&&w-(r.x+r.width)<=40,label+': feedback stays top-right '+JSON.stringify(r));};
  const fresh=async()=>{/* 正在淡出的提示点不到「关闭」，短超时跳过，等它自己消失 */const x=page.getByRole('button',{name:'关闭此提示'});for(let i=0;i<10&&await x.count();i++)await x.first().click({timeout:800}).catch(()=>{});await expect(page.locator('.global-feedback-card')).toHaveCount(0,{timeout:6000});
    const [text,make]=sources[turn++%sources.length],wait=10500-(Date.now()-(used.get(text)??0));if(wait>0)await page.waitForTimeout(wait);
    await make();used.set(text,Date.now());await expect(copied).toContainText(text);await expect(page.locator('.global-feedback-card')).toHaveCount(1);await copied.hover();};
  await fresh();await right(1440,'no residual');
  // 合成残留：自身 hidden、祖先 hidden、自身行内 display:none、祖先行内 display:none。都不算「弹窗开着」
  const residuals={'self hidden':'<div role="dialog" aria-modal="true" hidden>残留</div>','ancestor hidden':'<div hidden><div role="dialog" aria-modal="true">残留</div></div>','self display:none':'<div role="dialog" aria-modal="true" style="display:none">残留</div>','ancestor display:none':'<div style="display: none"><div role="dialog" aria-modal="true">残留</div></div>'};
  for(const [label,html] of Object.entries(residuals)){
    await page.evaluate(h=>{const d=document.createElement('div');d.dataset.residual='1';d.innerHTML=h;document.body.append(d)},html);
    assert.equal(await page.locator('[data-residual] [aria-modal="true"]').evaluate(el=>el.checkVisibility()),false,label+': residual is not visible');
    await right(1440,label);await page.evaluate(()=>document.querySelector('[data-residual]').remove());await right(1440,label+' removed');
  }
  // 对照：同样的合成节点不隐藏时算开着（挪到左上），卸载后回到右上
  await page.evaluate(()=>{const d=document.createElement('div');d.dataset.residual='1';d.innerHTML='<div role="dialog" aria-modal="true">可见</div>';document.body.append(d)});
  let r=await copied.boundingBox();assert.ok(r&&r.x<=40,'visible aria-modal moves the feedback top-left '+JSON.stringify(r));
  await page.evaluate(()=>document.querySelector('[data-residual]').remove());await right(1440,'visible aria-modal unmounted');
  // 实际关闭矩阵（560/561 是窄屏断点，863/864 是「左半边」上限和 400px 的交界）：开着弹窗时提示不超过视口左半边，关闭按钮在最上层且真能点到；关闭后提示回到右上
  const dialogs={aria:{open:'提示词界面设置',name:'界面设置',close:'关闭界面设置',widths:[560,561,863,864]},native:{open:'编辑模板',name:'编辑提示词模板',close:'关闭面板',widths:[560,561]}};
  for(const [kind,d] of Object.entries(dialogs))for(const w of d.widths){
    const label=kind+' at '+w;await page.setViewportSize({width:1440,height:900});await fresh();
    await app.getByRole('button',{name:d.open,exact:true}).focus();await page.keyboard.press('Enter');
    const dialog=page.getByRole('dialog',{name:d.name}),close=dialog.getByRole('button',{name:d.close});await expect(dialog).toBeVisible();await expect(copied).toBeVisible();
    await page.setViewportSize({width:w,height:900});await page.waitForTimeout(250);
    const t=await copied.boundingBox(),c=await close.boundingBox();assert.ok(t&&c,label+': boxes');
    assert.ok(t.x+t.width<=w/2,label+': feedback stays in the left half '+JSON.stringify(t));
    assert.ok(t.x+t.width<c.x||t.y>c.y+c.height||t.y+t.height<c.y,label+': feedback does not overlap the close button '+JSON.stringify({t,c}));
    assert.ok(await close.evaluate(el=>{const b=el.getBoundingClientRect(),h=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return !!h&&el.contains(h)}),label+': close button is the top element');
    if(w===560&&kind==='aria'){await page.waitForTimeout(150);await page.screenshot({path:path.join(evidence,'feedback-aria-modal-560.png')});}
    await close.click({timeout:2000});await expect(dialog).toHaveCount(0);
    if(await copied.count())await right(w,label+' after closing');
  }
  await page.setViewportSize({width:1440,height:900});
 });
 await context.close();passed=true;
}catch(e){await page?.screenshot({path:path.join(evidence,'ui-failure.png')}).catch(()=>{});await fs.writeFile(path.join(evidence,'ui-failure.txt'),e.stack);throw e;}
finally{
 await browser?.close();if(child.exitCode===null&&!child.signalCode)child.kill('SIGTERM');let timer;try{await Promise.race([exit,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Owned app did not close')),15000))]);}finally{clearTimeout(timer);}
 const known=logs.includes('APPLICATION_CLOSED_KNOWN');await fs.writeFile(path.join(evidence,'ui-server.log'),logs);assert.ok(known,'application shutdown proof');
 if(passed)await fs.rm(temporary,{recursive:true,force:true});await fs.writeFile(path.join(evidence,'ui-result.json'),JSON.stringify({passed,checks,errors,unexpected,requests,resources:{browserClosed:!browser?.isConnected(),applicationClosedKnown:known,tempRemoved:passed,...(!passed?{retainedEvidenceDirectory:temporary}:{})}},null,2));
}
