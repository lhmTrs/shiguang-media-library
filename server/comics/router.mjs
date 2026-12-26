import express from 'express';
import { Comics } from './book.mjs';
import { fault } from '../project-assets/model.mjs';
import { hashOK, sha256 } from '../director-review/model.mjs';
import { photoProof } from '../director-review/reference-photos.mjs';
import { photoLimit, thumbnail } from '../director-review/photo-codec.mjs';
import { readReviewImage } from '../director-review/images.mjs';

export function comicRouter(board, owner) {
  const router = express.Router(),
    books = new Comics(board),
    photos = owner.photos;
  board.lib.comics = books;
  const prefix = '/projects/:project';
  const scope = (p) => [owner.libraryId(), p, 'comic'];
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    const query =
      ['GET', 'HEAD'].includes(req.method) && req.path.endsWith('/image') ? req.query.libraryId : undefined;
    const id = req.get('X-Shiguang-Library-Id') ?? query;
    if (!id || id !== owner.libraryId() || (query !== undefined && id !== query))
      return res.status(409).json({ error: '素材库身份不一致', code: 'LOCAL_INSTANCE_CHANGED' });
    next();
  });
  router.use(express.json({ limit: '2mb' }));
  router.use(express.raw({ type: 'application/octet-stream', limit: photoLimit }));
  function route(method, url, handler) {
    router[method](prefix + url, (req, res, next) => {
      const p = req.params.project;
      try {
        board.project(p);
        if (method !== 'get') owner.guardWrite();
        Promise.resolve(
          owner.activity(() =>
            owner.media.track(async () => {
              const result = await handler(p, req, res);
              if (!res.headersSent) res.json(result);
            }),
          ),
        ).catch(next);
      } catch (e) {
        next(e);
      }
    });
  }
  route('get', '/index', (p) => books.index(p));
  route('get', '/source', (p) => books.source(p));
  route('get', '', (p, { query: q }) =>
    books.read(p, q.book ?? 'main', q.v === undefined ? undefined : Number(q.v)),
  );
  route('get', '/pages/:id/image', async (p, req, res) => {
    const { ref } = books.page(p, req.params.id);
    const { bytes, type } = await readReviewImage(owner, p, ref, false);
    res.type(type).send(bytes);
  });
  route('post', '/photos/resolve', async (p, req) => {
    const { sha256: hash, byteSize, proof } = req.body ?? {};
    if (!hashOK(hash) || !hashOK(proof) || !Number.isSafeInteger(byteSize) || byteSize < 1 || byteSize > photoLimit)
      throw fault('请核对图片摘要和大小');
    const same = await photos.match(p, hash, byteSize, { photosOnly: true });
    if (!same) return { state: 'upload' };
    if (photoProof(scope(p), same.bytes) !== proof) throw fault('原图凭据不符', 403);
    return { state: 'reuse', ref: same.ref };
  });
  route('put', '/photos/:hash', async (p, req) => {
    const { hash } = req.params,
      bytes = req.body;
    if (!Buffer.isBuffer(bytes) || !bytes.length || sha256(bytes) !== hash) throw fault('图片摘要不一致');
    photos.prune();
    if (photos.pending.has(hash)) throw fault('同图正在收纳，请重试', 409);
    photos.pending.set(hash, { busy: true });
    try {
      await thumbnail(bytes);
      const found = await photos.match(p, hash, bytes.length, { photosOnly: true });
      if (found) return { state: 'reuse', ref: found.ref };
      owner.guardWrite();
      const mediaAssetId = await photos.importPhoto(bytes, hash, '漫画分镜');
      return { state: 'stored', ref: { source: 'hosted', mediaAssetId, sha256: hash } };
    } finally {
      photos.pending.delete(hash);
    }
  });
  route('post', '', async (p, { body }) => {
    const replay = books.replay(p, body);
    if (replay) return replay;
    books.prepare(p, body);
    for (const page of body.pages) {
      if (page.id) continue;
      const { bytes } = await readReviewImage(owner, p, page.ref, false);
      if (photoProof(scope(p), bytes) !== page.proof) throw fault('请核对本集原图凭据', 403);
      await thumbnail(bytes);
    }
    // No async work inside the project lock. Recheck both revisions after I/O.
    owner.guardWrite();
    return books.publish(p, body);
  });
  router.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.status >= 400 && err.status < 500 ? err.status : 503;
    res
      .status(status)
      .json({
        error:
          err.type === 'entity.parse.failed'
            ? '请求格式无效'
            : status === 413
              ? '图片或提交过大'
              : status === 503
                ? '暂时无法读写漫画'
                : err.message,
      });
  });
  return router;
}
