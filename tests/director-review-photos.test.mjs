import {Readable} from 'node:stream';
import path from 'node:path';
import {restorePhotos} from '../server/director-review/reference-pack.mjs';
import {readReviewImage} from '../server/director-review/images.mjs';
import {ManagedIntakeCatalog} from '../server/file-intake/media-catalog.mjs';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {fixture,imported} from './helpers/project-video-desktop-fixture.mjs';
import {DirectorReview} from '../server/director-review/store.mjs';
import {ensureReviewSchema} from '../server/director-review/schema.mjs';
import {photoCases} from './helpers/director-reference-cases.mjs';

test('SQLite reference photos reuse the photography catalog and preserve immutable review snapshots',async t=>{
  const f=await fixture(t),p=f.project.id,s=(await imported(f)).id;
  ensureReviewSchema(f.lib.db);
  const library=randomUUID(),review=new DirectorReview(f.catalog,{libraryId:()=>library});
  const {sourceRevision}=await review.entry(p,s);
  const op=review.prepare(p,s,{requestId:randomUUID(),expectedContentVersionId:null,expectedSourceRevision:sourceRevision,includeFrameIndex:false});
  for(let i=0;i<200;i++){
    const result=review.operation(p,s,op.operationId);
    if(result.status==='failed')assert.fail('preparation failed');
    if(result.status==='succeeded'){
      const {json,pack,ref,png}=await photoCases(review,p,s,result.contentVersionId,f.dir,f.storyboards);
      return t.test('restore to a different library and reopen the catalog',async t=>{
        const target=await fixture(t);
        target.projects.save(target.project.id,{name:'目标库已有项目甲'});
        target.projects.save(target.other.id,{name:'目标库已有项目乙'});
        ensureReviewSchema(target.lib.db);
        const libraryId=randomUUID(),{catalog,storyboards:board,dir}=target;
        const managedIntake=await new ManagedIntakeCatalog({catalog,assets:board.assets,dataDir:catalog.lib.dataDir,
          directory:path.join(dir,'owned'),libraryId}).init();
        const open=()=>new DirectorReview(catalog,{managedIntake,libraryId:()=>libraryId});
        const targetOwner=board.reviewOwner=open();
        const reported=await board.restore(json);
        assert.deepEqual(reported.referencePhotos.missing,[ref.sha256]);
        const damaged=Buffer.from(pack);
        damaged[damaged.length-5]^=1;
        await assert.rejects(restorePhotos(targetOwner,Readable.from([damaged])),{status:400});
        assert.equal(catalog.lib.list({kind:'photo'}).total,0);
        assert.equal((await restorePhotos(targetOwner,Readable.from([pack]))).imported,1);
        const reopened=open(),local=reopened.photos.bound(p,ref);
        assert.notEqual(local.mediaAssetId,ref.mediaAssetId);
        assert.deepEqual(reopened.photos.bound(target.other.id,ref),ref);
        assert.deepEqual((await readReviewImage(reopened,p,local,false)).bytes,png);
        assert.equal(catalog.lib.list({kind:'photo'}).total,1);
      });
    }
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.fail('preparation timed out');
});
