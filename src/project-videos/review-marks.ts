// 审片打点：普通预览按 M、导演台按 M 都记在这里。
// 合同 v0.2 第一批后端没有笔记写入口：打点只存本机（本项目会话和本标签页的 sessionStorage），界面标“未保存”，不能当成已保存。
// 每条照第二批补存要求留齐 clientNoteId、库/项目/源身份和源修订、按键时刻和帧证据；视频内容一变就不再沿用旧打点。
import {useCallback, useState} from 'react';
import type {ReviewMark} from '../director-desk/types';

type Stored = Record<string, {content: string; marks: ReviewMark[]}>;
const key = (projectId: string) => `shiguang.reviewMarks.v2:${projectId}`;
export type MarkInput = Pick<ReviewMark, 'libraryId' | 'sourceRevision' | 'time' | 'observedFrameIndex' | 'frameObservation' | 'contentVersionId' | 'timingRevision' | 'preparationOperationId'>;

function read(projectId: string): Stored {
  try { const value = JSON.parse(sessionStorage.getItem(key(projectId)) || '{}'); return value && typeof value === 'object' ? value : {}; }
  catch { return {}; }
}

export function useReviewMarks(projectId: string) {
  const [store, setStore] = useState<Stored>(() => read(projectId));
  const marksFor = useCallback((videoId: string, content: string) => store[videoId]?.content === content ? store[videoId].marks : [], [store]);
  const addMark = useCallback((videoId: string, content: string, input: MarkInput) => {
    if (!Number.isFinite(input.time) || input.time < 0) return;
    const clientNoteId = crypto.randomUUID();
    const mark: ReviewMark = {...input, id: clientNoteId, clientNoteId, projectId, sourceId: videoId, author: {kind: 'user'}, createdAt: Date.now(), saved: false,
      // 没有核准帧依据时帧号一律 null、frameObservation=unknown，不把估算写成实际呈现帧。
      observedFrameIndex: input.frameObservation === 'presented' ? input.observedFrameIndex : null};
    setStore(old => {
      const prior = old[videoId]?.content === content ? old[videoId].marks : [];
      const next = {...old, [videoId]: {content, marks: [...prior, mark].sort((a, b) => a.time - b.time)}};
      try { sessionStorage.setItem(key(projectId), JSON.stringify(next)); } catch { /* 内存里仍然保留 */ }
      return next;
    });
  }, [projectId]);
  return {marksFor, addMark};
}
