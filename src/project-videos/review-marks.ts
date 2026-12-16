// 审片打点：普通预览按 M、导演台按 M 都记在这里。首版不写后端，只留在本项目会话（和本标签页的 sessionStorage）里；
// 视频内容一变就不再沿用旧打点。补原话和保存属于后续批次。
import {useCallback, useState} from 'react';
import type {ReviewMark} from '../director-desk/types';

type Stored = Record<string, {content: string; marks: ReviewMark[]}>;
const key = (projectId: string) => `shiguang.reviewMarks.v1:${projectId}`;

function read(projectId: string): Stored {
  try { const value = JSON.parse(sessionStorage.getItem(key(projectId)) || '{}'); return value && typeof value === 'object' ? value : {}; }
  catch { return {}; }
}

export function useReviewMarks(projectId: string) {
  const [store, setStore] = useState<Stored>(() => read(projectId));
  const marksFor = useCallback((videoId: string, content: string) => store[videoId]?.content === content ? store[videoId].marks : [], [store]);
  const addMark = useCallback((videoId: string, content: string, time: number) => {
    if (!Number.isFinite(time) || time < 0) return;
    setStore(old => {
      const prior = old[videoId]?.content === content ? old[videoId].marks : [];
      const next = {...old, [videoId]: {content, marks: [...prior, {id: crypto.randomUUID(), time, createdAt: Date.now()}].sort((a, b) => a.time - b.time)}};
      try { sessionStorage.setItem(key(projectId), JSON.stringify(next)); } catch { /* 内存里仍然保留 */ }
      return next;
    });
  }, [projectId]);
  return {marksFor, addMark};
}
