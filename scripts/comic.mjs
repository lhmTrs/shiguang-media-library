// Read JSON from stdin. Local paths and session credentials never enter the manifest.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const hash = (bytes, prefix = '') => createHash('sha256').update(prefix).update(bytes).digest('hex');
export async function comic(input, { port = 4317, socketPath } = {}) {
  const { projectId, libraryId, action, version, ...manifest } = input;
  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    (socketPath && !isAbsolute(socketPath)) ||
    !/^([0-9a-f]{8}-[0-9a-f-]{27})$/i.test(projectId)
  )
    throw Error('请提供本机端口和项目 ID');
  const host = '127.0.0.1:' + port,
    origin = 'http://' + host,
    base = '/api/comics/projects/' + projectId;
  const headers = { host, origin };
  function call(path, body) {
    const binary = Buffer.isBuffer(body);
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          socketPath,
          path,
          headers: { ...headers, 'content-type': binary ? 'application/octet-stream' : 'application/json' },
          method: binary ? 'PUT' : body ? 'POST' : 'GET',
          signal: AbortSignal.timeout(60000),
        },
        (res) => {
          const chunks = [];
          res
            .on('error', reject)
            .on('data', (c) => chunks.push(c))
            .on('end', () => {
              try {
                if (action === 'image' && path.endsWith('/image') && res.statusCode === 200)
                  return resolve(Buffer.concat(chunks));
                const data = JSON.parse(Buffer.concat(chunks).toString());
                if (res.statusCode !== 200)
                  throw Object.assign(Error(data.error || '请求失败'), { status: res.statusCode });
                if (path === '/api/session') headers.cookie = res.headers['set-cookie']?.[0]?.split(';')[0];
                resolve(data);
              } catch (e) {
                reject(e);
              }
            });
        },
      );
      req.on('error', reject).end(binary ? body : body ? JSON.stringify(body) : undefined);
    });
  }
  const session = await call('/api/session');
  if (
    session.app !== 'shiguang-local-media' ||
    !headers.cookie ||
    !session.token ||
    !session.instanceId ||
    ((libraryId || action === 'publish') && libraryId !== session.instanceId)
  )
    throw Error('请核对目标素材库 libraryId');
  headers['x-local-token'] = session.token;
  headers['x-shiguang-library-id'] = session.instanceId;
  if (action === 'index' || action === 'source')
    return { libraryId: session.instanceId, ...(await call(base + '/' + action)) };
  if (action === 'image') {
    if (!/^[0-9a-f-]{36}$/.test(manifest.id) || !libraryId) throw Error('请提供素材库和固定页 ID');
    return call(base + '/pages/' + manifest.id + '/image');
  }
  if (action === 'read') {
    const query = new URLSearchParams({ book: manifest.book ?? 'main' });
    if (version !== undefined) query.set('v', String(version));
    const data = await call(base + '?' + query);
    return {
      ...data,
      libraryId: session.instanceId,
      pages: data.pages.map(({ note, ...page }) => ({
        ...page,
        ...(manifest.includeNotes ? { note } : {}),
        image: origin + base + '/pages/' + page.id + '/image?libraryId=' + encodeURIComponent(session.instanceId),
      })),
    };
  }
  if (
    action !== 'publish' ||
    !Array.isArray(manifest.pages) ||
    !manifest.requestId ||
    !Number.isSafeInteger(manifest.expectedVersion)
  )
    throw Error('需指定 action、requestId、expectedVersion 和 pages');
  const pages = [],
    photos = [];
  for (const page of manifest.pages) {
    if (!page.file) {
      pages.push(page);
      continue;
    }
    const { file, ...layout } = page;
    const info = await stat(file);
    if (!info.isFile() || info.size > 25 * 1024 * 1024) throw Error('原图应为 25 MB 以内的文件');
    const bytes = await readFile(file),
      sha256 = hash(bytes),
      proof = hash(bytes, JSON.stringify([libraryId, projectId, 'comic']) + '\n');
    let result = await call(base + '/photos/resolve', { sha256, byteSize: bytes.length, proof });
    if (result.state === 'upload') result = await call(base + '/photos/' + sha256, bytes);
    photos.push(result.state);
    pages.push({ ...layout, ref: result.ref, proof });
  }
  const saved = await call(base, { ...manifest, pages });
  const page = Math.min(manifest.start ?? saved.pageIds.length - pages.length + 1, saved.pageIds.length);
  return {
    ...saved,
    photos,
    link: origin + '/#/p/' + projectId + '/comic?book=' + saved.book + '&v=' + saved.version + '&page=' + page,
  };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    let json = '';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) json += chunk;
    const output = await comic(JSON.parse(json), {
      port: Number(process.env.PORT ?? 4317),
      socketPath: process.env.SHIGUANG_COMIC_SOCKET,
    });
    if (Buffer.isBuffer(output)) {
      if (process.stdout.isTTY) throw Error('原图是二进制文件，请重定向到新文件');
      process.stdout.write(output);
    } else console.log(JSON.stringify(output, null, 2));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
