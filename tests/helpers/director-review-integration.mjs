import {expect} from '@playwright/test';
import assert from 'node:assert/strict';

export async function integrated({page,desk,card,preview,seekFrame,check,shots}){
  const button=name=>desk().getByRole('button',{name,exact:true});
  const click=async name=>button(name).click({timeout:6000});
  const review=desk().locator('.dd-review');
  const field=selector=>review.locator(selector);
  const input=(name,value)=>field('[name="'+name+'"]').fill(value);
  const waitReady=()=>expect(desk().getByRole('slider',{name:'定位到帧'})).toBeVisible({timeout:18000});
  page.setDefaultTimeout(7000);
  page.on('response',async r=>{
    if(r.url().includes('/director-review/')&&r.status()>=400)console.log('HTTP',r.status(),r.url(),await r.text().catch(()=>''));
  });
  await check('真实接口从预览进入，原未核实点保留，读取 529 帧',async()=>{
    await card('导演台样片_恒定24').dblclick();
    await expect(preview()).toBeVisible();
    await page.keyboard.press('m');
    await preview().getByRole('button',{name:'分镜对照'}).click();
    await waitReady();
    if(await button('暂停').isVisible())await click('暂停');
    await expect(desk().getByText(/待核的其他点/)).toBeVisible();
    await expect(desk().getByText('合成样例数据')).toHaveCount(0);
    assert.equal(await seekFrame(366),366);
  });
  await check('补录两镜，UTF-8 全文切分，进入即对照',async()=>{
    await click('当次资料');await input('label','合成验收');await input('fullText','共用：暖色。前镜推近。后镜拉远。');await input('global','共用：暖色。');
    await click('添加设计镜');
    for(const [i,from,to,a,b] of [[0,'0','14.5','前镜原稿','前镜推近。'],[1,'14.5','22.04','后镜原稿','后镜拉远。']]){
      for(const [key,value] of [['计划起秒',from],['计划止秒',to],['这一镜的原分镜',a],['从实发全文',b]])await review.getByPlaceholder(key).nth(i).fill(value);
    }
    await click('保存当次资料');
    await expect(desk().locator('.dd-shot-head')).toContainText('镜 02');
    await waitReady();assert.equal(await seekFrame(366),366);
    await expect(desk().locator('.dd-shot')).toContainText('后镜原稿');
    await expect(desk().locator('.dd-shot')).toContainText('后镜拉远。');
  });
  await check('批注落盘，保留空文，原话修订可追溯',async()=>{
    await click('打点');await desk().locator('.dd-marks button').first().click();
    await click('保存批注');await expect(field('.dd-review-line')).toHaveCount(1);
    await click('修订原话');await input('text','需要核对空间连续性');await click('保存修订');
    await expect(field('.dd-review-line')).toContainText('需要核对空间连续性');
    await click('查看历次原话');await expect(field('.dd-review-line')).toContainText('v1');
    await expect(field('.dd-review-line')).toContainText('v2');
  });
  await check('校正到 F375，F366 原话归属变化，刷新后可读',async()=>{
    await click('校正切点');await click('添加实片段');
    const row=i=>field('fieldset.dd-editor > fieldset').nth(i);
    await row(0).locator('input[type=number]').nth(1).fill('374');
    await row(0).locator('input[type=checkbox]').nth(0).check();
    await click('添加实片段');await row(1).locator('input[type=checkbox]').nth(1).check();
    await click('保存切点校正');
    await expect(desk().locator('.dd-shot-head')).toContainText('切点已核准');
    await page.reload();await waitReady();assert.equal(await seekFrame(366),366);
    await expect(desk().locator('.dd-shot')).toContainText('前镜原稿');
    await expect(desk().locator('.dd-notes')).toContainText('需要核对空间连续性');
    await click('批注');await expect(field('.dd-review-line')).toContainText('归属已变');
    await click('批注');assert.equal(await seekFrame(375),375);
    await expect(desk().locator('.dd-shot')).toContainText('后镜原稿');
    await expect(desk().locator('.dd-notes')).not.toContainText('需要核对空间连续性');
    await expect(desk().locator('canvas[data-shot][data-ready=true]')).toHaveCount(2);
    if(shots)await page.screenshot({path:shots+'/combined.png'});
    await click('历史');await expect(review).toContainText('切点 v1');
    await click('复制意见');await expect(review).toContainText(/已复制全片|可选中/);
  });
  await check('补录新版保持旧切点原稿，重配拆镜后切换',async()=>{
    await click('当次资料');await input('label','第二版');await input('fullText','新版整段提交');
    await review.getByPlaceholder('这一镜的原分镜').fill('新版长镜头');
    await click('保存当次资料');
    await expect(desk()).toContainText('切点仍对应旧稿');
    await expect(desk().locator('.dd-shot')).toContainText('后镜原稿');
    await click('校正切点');
    await expect(review).toContainText('正在为新补录的 v2');
    for(const i of [0,1])await field('fieldset.dd-editor > fieldset').nth(i).locator('input[type=checkbox]').first().check();
    await click('保存切点校正');
    await expect(desk().locator('.dd-shot')).toContainText('新版长镜头');
    assert.equal(await seekFrame(374),374);
    await expect(desk().locator('.dd-shot')).toContainText('新版长镜头');
    await expect(desk().locator('.dd-right')).toContainText('新版整段提交');
    await expect(desk().locator('.dd-right')).not.toContainText('后镜原稿');
  });
}
