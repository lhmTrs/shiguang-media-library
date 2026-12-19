// 审片打点：普通预览按 M、导演台按 M 都记在这里。规则和分桶在 review-marks-model.mjs（勘误第 17、18 条）。
// 第一批后端没有笔记写入口：只存本标签页的 sessionStorage，界面标“未保存”，并提示关闭标签页会丢。跨重启保留不在这一批（开发统筹定）。
import {useCallback, useState} from 'react';
import {loadMarks, makeMark, marksView, saveMarks, type MarkInput} from './review-marks-model.mjs';
import type {ReviewMark} from '../director-desk/types';

const storage = () => { try { return sessionStorage; } catch { return null; } };

export function useReviewMarks() {
  const [state, setState] = useState(() => { const loaded = loadMarks(storage()); return {marks: loaded.marks, error: loaded.error}; });
  const view = useCallback((where: Parameters<typeof marksView>[1]) => marksView(state.marks, where), [state.marks]);
  const addMark = useCallback((input: MarkInput): ReviewMark | null => {
    const mark = makeMark(input, {id: crypto.randomUUID(), now: Date.now()});
    if (!mark) return null;
    setState(old => {
      const next = [...old.marks, mark], store = storage();
      if (!store) return {marks: next, error: '这个浏览器不让存，刷新或关闭页面就会丢'};
      const saved = saveMarks(store, next);
      return {marks: saved.marks, error: saved.error ? '这个浏览器拒绝保存，刷新或关闭页面就会丢' : null};
    });
    return mark;
  }, []);
  const removeSaved = useCallback((id:string) => setState(old=>{
    const next=old.marks.filter(m=>m.id!==id), store=storage();
    if(!store) return {...old,marks:next};
    const saved=saveMarks(store,next);
    return {marks:next,error:saved.error?'原话已保存，本机暂存清理失败':null};
  }),[]);
  return {view,addMark,removeSaved,storageError:state.error};
}
export type {MarkInput};
