import test from 'node:test';
import assert from 'node:assert/strict';
import { splicePages } from '../server/comics/book.mjs';

test('第 41 集两页换四页，候选、原版与未改页独立保留', () => {
  const old = Object.freeze(['1', '2', '3', '8–13', '14–19', '6']);
  const draft = Object.freeze(['13–15', '15–17']);
  const next = splicePages(old, 4, 2, ['8–12', ...draft, '18–19']);
  assert.deepEqual(next, ['1', '2', '3', '8–12', '13–15', '15–17', '18–19', '6']);
  assert.equal(old[4], '14–19');
  assert.deepEqual(splicePages(next, 4, 4, old.slice(3, 5)), old);
  for (const args of [
    [0, 1],
    [6, 2],
    [8, 0],
    [4, -1],
    [4.5, 1],
  ])
    assert.throws(() => splicePages(old, ...args, ['x']));
});

import { creativeFixture } from './helpers/creative-fixture.mjs';
import { StoryboardDatabase } from '../server/storyboard/database.mjs';
import { Comics } from '../server/comics/book.mjs';
import { digest } from '../server/project-assets/model.mjs';

test('旧备份校验原摘要，两张表同时缺失才视为旧格式', async () => {
  const f = await creativeFixture();
  try {
    const board = new StoryboardDatabase(f.lib, f.store).init();
    const { format, schema_version, checksum, ...payload } = board.backup();
    delete payload.tables.comic_editions;
    const legacy = () => ({ format, schema_version, ...payload, checksum: digest(payload) });
    assert.throws(() => board.validateBackup(legacy()));
    delete payload.tables.comic_pages;
    assert.deepEqual(board.validateBackup(legacy()).tables.comic_pages, []);
    assert.throws(() => board.validateBackup({ ...legacy(), checksum: 'x' }));
  } finally {
    await f.close();
  }
});
test('版本写入失败时，页与版一起回滚；其他项目不能借用页', async () => {
  const f = await creativeFixture();
  try {
    const board = new StoryboardDatabase(f.lib, f.store).init(),
      books = new Comics(board);
    const input = {
      requestId: crypto.randomUUID(),
      expectedVersion: 0,
      pages: [
        {
          ref: { source: 'hosted', mediaAssetId: crypto.randomUUID(), sha256: 'a'.repeat(64) },
          proof: 'b'.repeat(64),
        },
      ],
    };
    f.db.exec(
      "CREATE TRIGGER stop_insert BEFORE INSERT ON comic_editions BEGIN SELECT RAISE(ABORT,'rollback'); END",
    );
    assert.throws(() => books.publish(f.a.id, input), /rollback/);
    assert.equal(f.db.prepare('SELECT count(*) n FROM comic_pages').get().n, 0);
    f.db.exec('DROP TRIGGER stop_insert');
    const first = books.publish(f.a.id, input);
    assert.throws(
      () => books.publish(f.b.id, { ...input, requestId: crypto.randomUUID(), pages: [{ id: first.pageIds[0] }] }),
      { status: 404 },
    );
    assert.throws(() => books.publish(f.a.id, { ...input, title: '变更' }), { status: 409 });
  } finally {
    await f.close();
  }
});
