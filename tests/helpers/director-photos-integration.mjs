import fs from 'node:fs/promises';
import path from 'node:path';
// Run with DD_REAL=1 DD_PHOTOS=1. Reuses the isolated SQLite / synthetic video setup.
import {expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {picture} from './director-reference-cases.mjs';

export async function integrated({page,desk,card,preview,seekFrame,check,shots,temp}){
  page.setDefaultTimeout(8500);
  const requests=[];
  const failed=[];
  page.on('request',r=>{
    if(r.url().includes('/reference-images/'))requests.push(r.method());
  });
  page.on('response',r=>{
    if(r.status()>=400&&r.url().includes('/director-review/'))failed.push([r.request().method(),r.status()]);
  });
  const button=name=>desk().getByRole('button',{name,exact:true});
  const review=desk().locator('.dd-review');
  const picker=review.locator('input[type=file]');
  const red=picture('red'),blue=picture('blue');
  const file=(name,buffer)=>({name,mimeType:'image/png',buffer});
  const fill=async(label,text)=>{
    await button('当次资料').click();
    await review.locator('[name=label]').fill(label);
    await review.locator('[name=fullText]').fill(text);
    await review.getByPlaceholder('计划起秒').fill('0');
    await review.getByPlaceholder('计划止秒').fill('22');
    await review.getByPlaceholder('从实发全文').fill(text);
  };
  const save=async()=>{
    const read=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/snapshots'));
    await button('保存当次资料').click();
    const response=await read;
    assert.equal(response.status(),201,await response.text());
    const result=await response.json();
    assert.ok(!JSON.stringify(result).includes('referenceProofs'));
    await expect(review.locator('input[name=label]')).toHaveCount(0);
    return result.snapshot;
  };
  const photos=async()=>page.evaluate(async()=> (await (await fetch('/api/assets?kind=photo')).json()));
  const ready=()=>expect(desk().getByRole('slider',{name:'定位到帧'})).toBeVisible({timeout:18000});
  const screenshot=async name=>{if(shots)await page.screenshot({path:shots+'/'+name+'.png'});};
  const pill=i=>desk().locator('.dd-stream-card .dd-ref-pill[data-ref-order="'+i+'"]').first();
  const viewer=desk().locator('.dd-floater');
  const full=viewer.locator('.dd-floater-stage img');
  const checkImage=async(color)=>{
    await expect.poll(()=>full.evaluate(img=>{
      if(!img.naturalWidth)return false;
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.drawImage(img,0,0);const [r,,b]=ctx.getImageData(0,0,1,1).data;
      return [img.naturalWidth,r>b?'red':'blue'];
    })).toEqual([600,color]);
  };
  let one,two;
  await check('选图和调整顺序均不发图，非法格式拦在本机',async()=>{
    await card('导演台样片_恒定24').dblclick();
    await preview().getByRole('button',{name:'分镜对照'}).click();await ready();
    if(await button('暂停').isVisible())await button('暂停').click();
    assert.equal(await seekFrame(30),30);
    assert.equal((await photos()).total,0);
    await fill('第一版','[图1] 和 [图2] 的首尾帧');
    await picker.setInputFiles({name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from('invalid')});
    await expect(review.getByRole('alert')).toContainText('未添加');
    await picker.setInputFiles([file('a.png',red),file('b.png',red),file('extra.png',blue)]);
    await button('移除图3').click();await button('上移图2').click();
    await review.getByLabel('图1用途').selectOption('first_frame');
    await review.getByLabel('图2用途').selectOption('last_frame');
    await expect(review.locator('.dd-photo-row').first()).toContainText('b.png');
    await expect(review.locator('.dd-photo-row')).toHaveCount(2);
    await review.locator('.dd-photo-title').evaluate(el=>el.scrollIntoView({block:'start'}));
    await screenshot('picker');
    assert.deepEqual(requests,[]);
  });
  await check('同图不同名只上传一次，入摄影照片一张，图号和首尾帧独立',async()=>{
    one=await save();
    assert.deepEqual(requests.splice(0),['POST','PUT']);
    assert.deepEqual(one.references.items.map(x=>[x.order,x.originalLabel,x.role]),[[1,'b.png','first_frame'],[2,'a.png','last_frame']]);
    assert.equal(one.references.items[0].mediaAssetId,one.references.items[1].mediaAssetId);
    const list=await photos();
    assert.equal(list.total,1);assert.equal(list.items[0].id,one.references.items[0].mediaAssetId);
    await expect(page.locator('.nav-item').filter({hasText:'摄影照片'})).toContainText('1');
    await ready();await seekFrame(30);await expect(pill(1)).toBeVisible();
    await pill(1).hover();
    const thumb=desk().locator('.dd-ref-hover img');
    await expect.poll(()=>thumb.evaluate(x=>x.naturalWidth)).toEqual(480);
    assert.match(await thumb.getAttribute('src'),/libraryId=.*&thumb=1/);
    await pill(1).click();await checkImage('red');
    await expect(viewer).toContainText('首帧 · b.png');
    await button('下一张参考图').click();await checkImage('red');
    await expect(viewer).toContainText('尾帧 · a.png');
    await screenshot('first');
    await page.keyboard.press('Escape');
  });
  await check('再选相同内容零上传，同名不同图另收一张，切版本后核对原图像素',async()=>{
    await fill('第二版','[图1] 改名复用');
    await picker.setInputFiles(file('renamed.png',red));
    const reuse=await save();
    assert.deepEqual(requests.splice(0),['POST']);
    assert.equal(reuse.references.items[0].mediaAssetId,one.references.items[0].mediaAssetId);
    assert.equal((await photos()).total,1);
    await ready();await expect(desk().locator('.dd-stream-card')).toContainText('改名复用');
    await fill('第三版','[图1] 新版蓝图');
    await picker.setInputFiles(file('a.png',blue));
    two=await save();
    assert.deepEqual(requests.splice(0),['POST','PUT']);assert.equal((await photos()).total,2);
    assert.notEqual(two.references.items[0].mediaAssetId,one.references.items[0].mediaAssetId);
    await ready();await expect(desk().locator('.dd-stream-card')).toContainText('新版蓝图');
    await pill(1).click();await checkImage('blue');await screenshot('latest');
    await page.reload();await ready();await seekFrame(30);
    await expect(viewer).toHaveCount(0);
    await pill(1).click();await checkImage('blue');
    const historical=await page.evaluate(async url=>{
      const img=new Image();img.src=url;await img.decode();
      const ctx=document.createElement('canvas').getContext('2d');ctx.drawImage(img,0,0);
      const [r,,b]=ctx.getImageData(0,0,1,1).data;return r>b;
    },one.references.items[0].previewUrl);
    assert.ok(historical);assert.deepEqual(failed,[]);
    await page.keyboard.press('Escape');
  });

  await check('临时照片被改动或移走时显示不同提示，恢复后仍能打开正确版本',async()=>{
    const hash=two.references.items[0].sha256;
    assert.match(hash,/^[a-f0-9]{64}$/);
    const target=path.join(temp,'personal_item','system_picture','导演台参考图',hash+'.png');
    assert.equal(await fs.realpath(target),target);
    assert.deepEqual(await fs.readFile(target),blue);
    const moved=path.join(temp,'held.png');
    const imageStatuses=[];
    const track=response=>{
      if(response.request().method()==='GET' && response.url().includes(two.references.items[0].previewUrl)
          && !response.url().includes('thumb=1'))imageStatuses.push(response.status());
    };
    page.on('response',track);
    await fs.rename(target,moved);
    try{
      await pill(1).click();await expect(viewer.locator('.dd-floater-empty')).toContainText('图源缺失');
      await button('关闭看图器').click();
      await fs.writeFile(target,red,{flag:'wx'});
      await pill(1).click();await expect(viewer.locator('.dd-floater-empty')).toContainText('摘要不符');
      await button('关闭看图器').click();
    }finally{await fs.rename(moved,target);}
    await pill(1).click();await checkImage('blue');await button('关闭看图器').click();
    page.off('response',track);
    assert.deepEqual(imageStatuses,[404,409,200]);
  });
  await check('模拟收纳成功后保存资料失败，保留选择，重试只查重，不重复传图片',async()=>{
    await fill('恢复测试','[图1] 重试后保存');
    await picker.setInputFiles(file('green.png',picture('green')));
    const intercept=async route=>{
      if(route.request().method()==='POST')return route.fulfill({status:503,json:{error:'模拟保存失败',code:'REVIEW_STORAGE_UNAVAILABLE'}});
      await route.continue();
    };
    await page.route('**/snapshots',intercept);
    await button('保存当次资料').click();
    await expect(review.getByRole('alert')).toBeVisible();
    await page.unroute('**/snapshots',intercept);
    await expect(review.locator('.dd-photo-row')).toHaveCount(1);
    assert.deepEqual(requests.splice(0),['POST','PUT']);
    assert.equal((await photos()).total,3);
    const retry=await save();assert.equal(retry.revision,4);
    assert.deepEqual(requests.splice(0),['POST']);assert.equal((await photos()).total,3);
    await ready();await expect(desk().locator('.dd-stream-card')).toContainText('重试后保存');
    await expect(page.locator('.nav-item').filter({hasText:'摄影照片'})).toContainText('3');
  });
}
