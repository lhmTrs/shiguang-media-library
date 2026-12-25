import type {UUID, ReviewSnapshotInput, ReviewReferenceProofs, ReviewReferenceInput} from './director-review.mjs';

type Scope = {libraryId:UUID;projectId:UUID;sourceId:UUID;contentVersionId:UUID};
type Slot = {file:Blob;role?:'reference'|'first_frame'|'last_frame';originalLabel?:string|null};
type Result = {state:'upload';uploadId:UUID} | {state:'pending';retryAfterMs:number}
  | {state:'reuse'|'stored';ref:ReviewReferenceInput};
export function prepareReferencePhotos(
  scope:Scope,slots:Slot[],request:(suffix:string, init:RequestInit)=>Promise<Result>,
  options?:{signal?:AbortSignal}
): Promise<{references:ReviewSnapshotInput['references'];referenceProofs:ReviewReferenceProofs}>;
