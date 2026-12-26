import { randomUUID } from 'node:crypto';
import { canonical, digest, fault, idOK } from '../project-assets/model.mjs';
import { timeline } from '../storyboard/shared/model.mjs';

const int = Number.isSafeInteger;
const check = (ok, message, status = 400) => {
  if (!ok) throw fault(message, status);
};
const bookOK = (b) => typeof b === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(b);
const textOK = (s, n) => typeof s === 'string' && s.length <= n;
const sha = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const unique = (a) => Array.isArray(a) && a.length === new Set(a).size;
const keys = (o, allowed) =>
  o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => allowed.includes(k));
export function splicePages(old, start, remove, insert) {
  check(
    int(start) &&
      start >= 1 &&
      start <= old.length + 1 &&
      int(remove) &&
      remove >= 0 &&
      start - 1 + remove <= old.length,
    '请核对起始页和替换页数',
  );
  const next = old.slice();
  next.splice(start - 1, remove, ...insert);
  check(next.length > 0 && next.length <= 500 && unique(next), '整册需有 1–500 页，同一页编号不能放两次');
  return next;
}
function shotList(head) {
  if (!head) return [];
  return timeline(JSON.parse(head.document_json)).map(({ number, scene, shot }) => {
    const { shots, ...setting } = scene;
    return { number, setting, shot };
  });
}
function validIds(a) {
  return unique(a) && a.length <= 200 && a.every((s) => textOK(s, 160) && s.length);
}
function layout(page) {
  const { ref, shotIds = [], panels = [], note = '' } = page;
  check(
    keys(ref, ['source', 'mediaAssetId', 'sha256']) &&
      ref.source === 'hosted' &&
      idOK(ref.mediaAssetId) &&
      sha(ref.sha256),
    '照片引用无效',
  );
  check(
    textOK(note, 2000) && validIds(shotIds) && Array.isArray(panels) && panels.length <= 100,
    '请核对页说明、镜头和格子',
  );
  for (const panel of panels) {
    check(keys(panel, ['box', 'shotIds']) && validIds(panel.shotIds ?? []), '格子镜头格式无效');
    if (panel.box !== undefined) {
      check(
        Array.isArray(panel.box) &&
          panel.box.length === 4 &&
          panel.box.every((x) => Number.isFinite(x) && x >= 0 && x <= 1),
        '格子坐标应在 0–1 内',
      );
      const [x, y, w, h] = panel.box;
      check(w > 0 && h > 0 && x + w <= 1.000001 && y + h <= 1.000001, '格子超出原图');
    }
  }
  const ids = [...new Set(shotIds.concat(panels.flatMap((p) => p.shotIds ?? [])))];
  check(ids.length <= 200, '单页关联镜头过多');
  return { ref, shotIds, panels, note, ids };
}
export function validateComicBackup(tables, projects) {
  const pages = new Map(),
    versions = new Map();
  for (const row of tables.comic_pages) {
    const page = JSON.parse(row.payload),
      { ids } = layout(page);
    check(
      projects.get(row.project_id)?.project_kind === 'normal' &&
        int(page.revision) &&
        page.revision >= 0 &&
        Array.isArray(page.shots) &&
        page.shots.length === ids.length &&
        unique(page.shots.map((s) => s.shot.id)) &&
        page.shots.every(
          (s) =>
            ids.includes(s.shot.id) &&
            textOK(s.number, 12) &&
            s.setting &&
            typeof s.setting === 'object' &&
            ['action', 'camera', 'framing', 'first_frame', 'sound'].every(
              (k) => s.shot[k] == null || typeof s.shot[k] === 'string',
            ),
        ),
      '漫画页备份无效',
    );
    pages.set(row.id, row.project_id);
  }
  for (const row of tables.comic_editions) {
    const ids = JSON.parse(row.pages_json);
    check(
      bookOK(row.book) &&
        textOK(row.title, 120) &&
        sha(row.request_hash) &&
        unique(ids) &&
        ids.length > 0 &&
        ids.length <= 500 &&
        ids.every((id) => pages.get(id) === row.project_id),
      '漫画版本归属无效',
    );
    const key = row.project_id + '/' + row.book;
    if (!versions.has(key)) versions.set(key, []);
    versions.get(key).push(row.version);
  }
  for (const v of versions.values())
    check(
      v.sort((a, b) => a - b).every((x, i) => x === i + 1),
      '漫画版本不连续',
    );
}
export class Comics {
  constructor(board) {
    this.board = board;
  }
  get db() {
    return this.board.db;
  }
  head(p, book) {
    return this.db
      .prepare('SELECT * FROM comic_editions WHERE project_id=? AND book=? ORDER BY version DESC LIMIT 1')
      .get(p, book);
  }
  loadPages(p, ids) {
    if (!ids.length) return [];
    const rows = this.db
      .prepare(
        'SELECT id,payload FROM comic_pages WHERE project_id=? AND id IN (' + ids.map(() => '?').join(',') + ')',
      )
      .all(p, ...ids);
    const byId = new Map(rows.map((r) => [r.id, r.payload]));
    return ids.map((id) => {
      check(byId.has(id), '找不到本项目的漫画页', 404);
      const page = JSON.parse(byId.get(id));
      // Panel order belongs to an immutable page, never to an edition position.
      return { ...page, id, panels: page.panels.map((panel, i) => ({ ...panel, id: id + '/' + (i + 1) })) };
    });
  }
  page(p, id) {
    check(idOK(id), '页编号无效');
    return this.loadPages(p, [id])[0];
  }
  index(p) {
    const project = this.board.project(p);
    const rows = this.db
      .prepare(
        'SELECT book,title,version,created_at FROM comic_editions WHERE project_id=? ORDER BY created_at DESC,version DESC',
      )
      .all(p);
    return { project: project.name, revision: this.board.head(p)?.revision ?? 0, editions: rows };
  }
  read(p, book, v) {
    check(bookOK(book) && (v === undefined || (int(v) && v > 0)), '册号或版本号无效');
    const project = this.board.project(p);
    const latest = this.head(p, book);
    const row =
      v === undefined
        ? latest
        : this.db
            .prepare('SELECT * FROM comic_editions WHERE project_id=? AND book=? AND version=?')
            .get(p, book, v);
    check(row || (book === 'main' && v === undefined), '找不到指定漫画版本', 404);
    const head = this.board.head(p);
    const current = new Map(shotList(head).map((s) => [s.shot.id, s]));
    const pages = this.loadPages(p, row ? JSON.parse(row.pages_json) : []).map((page) => {
      return { ...page, changed: page.shots.some((s) => canonical(s) !== canonical(current.get(s.shot.id))) };
    });
    return {
      project: project.name,
      editionId: row?.id ?? null,
      book,
      title: row?.title ?? '正册',
      version: row?.version ?? 0,
      latest: latest?.version ?? 0,
      revision: head?.revision ?? 0,
      pages,
    };
  }
  source(p) {
    this.board.project(p);
    const head = this.board.head(p);
    return { revision: head?.revision ?? 0, shots: shotList(head) };
  }
  replay(p, input) {
    check(idOK(input?.requestId), '需要唯一提交编号');
    const row = this.db.prepare('SELECT * FROM comic_editions WHERE id=?').get(input.requestId);
    if (!row) return;
    check(row.project_id === p && row.request_hash === digest(input), '提交编号已用于其他内容', 409);
    return { book: row.book, version: row.version, pageIds: JSON.parse(row.pages_json) };
  }
  prepare(p, input) {
    check(
      keys(input, ['requestId', 'expectedVersion', 'book', 'title', 'pages', 'start', 'remove', 'revision']),
      '提交字段无效',
    );
    const { book = 'main', pages, expectedVersion } = input;
    check(bookOK(book) && Array.isArray(pages) && pages.length <= 500, '册名或页列表无效');
    const old = this.head(p, book);
    check(expectedVersion === (old?.version ?? 0), '漫画已更新，请先读最新版再提交', 409);
    const title = book === 'main' ? '正册' : (input.title ?? old?.title);
    check(textOK(title, 120) && title.trim(), '请为候选册命名');
    const head = this.board.head(p),
      current = shotList(head);
    const reused = pages.filter((page) => keys(page, ['id']) && page.id).map((page) => page.id);
    check(reused.every(idOK), '页编号无效');
    this.loadPages(p, reused);
    const inserts = [];
    const additions = pages.map((page) => {
      if (keys(page, ['id']) && page.id) return page.id;
      check(
        keys(page, ['ref', 'proof', 'shotIds', 'panels', 'note']) && sha(page.proof),
        '新页需带原图凭据，复用已有页面只传 id',
      );
      const { ref, shotIds, panels, note, ids } = layout(page);
      if (ids.length) check(head && input.revision === head.revision, '分镜版本已变或未指定，请核对原稿', 409);
      const shots = current.filter((s) => ids.includes(s.shot.id));
      check(shots.length === ids.length, '镜头编号不属于本集当前分镜');
      const id = randomUUID(),
        payload = JSON.stringify({ ref, shotIds, panels, note, revision: head?.revision ?? 0, shots });
      check(Buffer.byteLength(payload) <= 2000000, '单页分镜过长');
      inserts.push({ id, payload });
      return id;
    });
    const previous = old ? JSON.parse(old.pages_json) : [];
    const pageIds = splicePages(previous, input.start ?? previous.length + 1, input.remove ?? 0, additions);
    check(canonical(previous) !== canonical(pageIds), '页序没有变化');
    return { book, title, pageIds, inserts, version: expectedVersion + 1 };
  }
  publish(p, input) {
    return this.board.tx(() => {
      this.board.project(p, true);
      const prior = this.replay(p, input);
      if (prior) return prior;
      const { book, title, pageIds, inserts, version } = this.prepare(p, input);
      const now = Date.now();
      for (const { id, payload } of inserts)
        this.db.prepare('INSERT INTO comic_pages(id,project_id,payload) VALUES(?,?,?)').run(id, p, payload);
      this.db
        .prepare(
          'INSERT INTO comic_editions(id,project_id,book,title,version,pages_json,request_hash,created_at) VALUES(?,?,?,?,?,?,?,?)',
        )
        .run(input.requestId, p, book, title, version, JSON.stringify(pageIds), digest(input), now);
      return { book, version, pageIds };
    });
  }
}
