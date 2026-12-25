export type UUID = string;
export type ReviewTime = { ticks: string; timeBase: { num: string; den: string } };
export type ReviewAuthor = { kind: 'user' | 'agent'; actorId: string; displayName: string };
export type ReviewActor = { kind: 'user' } | (ReviewAuthor & { kind: 'agent' });
export type ReviewEntry = {
  sourceRevision: number;
  contentIdentityState: 'unverified' | 'preparing' | 'verified' | 'changed';
  currentContentVersionId: UUID | null;
  operationId: UUID | null;
  previewAvailable: boolean;
};
export type ReviewPreparation =
  | {requestId:UUID;expectedSourceRevision:number;expectedContentVersionId:null;includeFrameIndex:false}
  | {requestId:UUID;expectedSourceRevision:number;expectedContentVersionId:UUID;includeFrameIndex:true};
export type ReviewOperation = {
  operationId: UUID; status: 'queued' | 'running' | 'succeeded' | 'failed' | 'unknown';
  contentVersionId: UUID | null; timingRevision: UUID | null; error: {code:string;message:string} | null;
};
export type ReviewContentVersion = {
  id:UUID;sha256:string;byteSize:number;createdAt:number;state:'current'|'historical';
  mediaAvailability:'available'|'unavailable'|'changed';snapshotState:'missing'|'unverified'|'verified';
};
export type ReviewTiming = {
  state:'not_prepared'|'pending'|'ready'|'unverified'|'failed';timingRevision:UUID|null;contentSha256:string;
  videoStreamIndex:number|null;precision:'frame_index_verified'|'time_only'|'estimated';
  frameRateMode:'cfr'|'vfr'|'unknown';nominalFrameRate:ReviewTime['timeBase']|null;averageFrameRate:ReviewTime['timeBase']|null;
  totalFrames:number|null;videoEnd:ReviewTime|null;containerEnd:ReviewTime|null;
  frameIndexAvailable:boolean;reasonCode:string|null;originalStartPts:string|null;
};
export type ReviewFrame = {frameIndex:number;start:ReviewTime;endExclusive:ReviewTime;originalPts:string;keyFrame:boolean};
export type ReviewImageInput = {assetId:UUID;assetVersionId:UUID;sha256:string;originalLabel?:string|null};
export type ReviewHostedInput = {source:'hosted';mediaAssetId:UUID;sha256:string;originalLabel?:string|null};
export type ReviewReferenceInput = ReviewImageInput | ReviewHostedInput;
export type ReviewReferenceProofs = Record<UUID,string>;
type ReviewPreview = {availability:'available'|'missing'|'mismatch';previewUrl:string|null};
export type ReviewImage = ReviewImageInput & ReviewPreview;
export type ReviewText = {text:string|null;sha256:string|null;state:'available'|'missing'};
export type ReviewPlanRange = {start:string;end:string;timeBase:ReviewTime['timeBase']};
export type ReviewShot = {
  id:UUID;formalShotId:string|null;shotNumber:string;title:string|null;intent:string|null;original:ReviewText;
  plannedInSource:ReviewPlanRange|null;plannedInClip:ReviewPlanRange|null;cameraMapRefs:ReviewImage[];
};
export type ReviewByteRange = {startByte:number;endByte:number};
export type ReviewEvidence = {
  origin:'manual_backfill'|'provider_receipt';verifier:ReviewAuthor;verifiedAt:number|null;
  claims:{fieldPath:string;state:'verified'|'unverified'|'missing';basisLabel:string|null;basisObjectId:string|null;basisSha256:string|null}[];
};
export type ReviewSnapshotSummary = {
  id:UUID;revision:number;createdAt:number;createdBy:ReviewAuthor;recordMode:'manual_backfill';
  verificationState:'verified'|'unverified';sha256:string;
};
export type ReviewSnapshot = ReviewSnapshotSummary & {
  schemaVersion:1;
  sourceRecord:{sourceType:'manual_document'|'library_history'|'generation_receipt';sourceObjectId:string|null;sourceRevision:string|null;label:string|null;sourceDigest:string|null};
  designShots:ReviewShot[];storyboardDocument:ReviewText;wholeClipIntent:string|null;
  submission:{fullText:string|null;sha256:string|null;state:'available'|'missing';segmentation:{
    mode:'verified_ranges'|'unsegmented';globalRanges:ReviewByteRange[];shotRanges:{shotId:UUID;ranges:ReviewByteRange[]}[]}};
  references:{orderVersion:string;manifestSha256:string;items:(ReviewReferenceInput & ReviewPreview & {order:number;role:'reference'|'first_frame'|'last_frame'})[]};
  generation:{provider:string|null;modelId:string|null;requestedParameters:Record<string,string|number|boolean>|null;taskId:string|null};
  evidence:ReviewEvidence;
};
export type ReviewSnapshotInput = Omit<ReviewSnapshot,keyof ReviewSnapshotSummary|'designShots'|'references'> & {
  recordMode:'manual_backfill';
  designShots:(Omit<ReviewShot,'cameraMapRefs'> & {cameraMapRefs:ReviewImageInput[]})[];
  references:{orderVersion:string;manifestSha256?:string|null;items:(ReviewReferenceInput & {order:number;role:'reference'|'first_frame'|'last_frame'})[]};
};
export type ReviewContext = {
  shot:ReviewShot|null;originalText:string|null;submission:{mode:'verified_ranges'|'unsegmented';shotText:string|null;fullText:string|null;globalText:string[]};
  cameraMaps:ReviewImage[];references:ReviewSnapshot['references']['items'];evidence:ReviewEvidence|null;
};
export type ReviewResolutionState = 'corrected'|'estimated'|'uncorrected'|'unmapped'|'ambiguous';
export type ReviewResolution = {
  mappingId:UUID|null;segmentIds:UUID[];designShotIds:UUID[];state:ReviewResolutionState;precision:ReviewTiming['precision'];
};
export type ReviewSegmentInput = {
  id:UUID;range:{start:ReviewTime;endExclusive:ReviewTime}|null;
  frameRange:{startFrame:number;endFrameExclusive:number}|null;designShotIds:UUID[];
  state:'uncorrected'|'estimated'|'corrected';basis:'clip_plan'|'manual_observation';note?:string;
};
export type ReviewSegment = ReviewSegmentInput & {note:string;author:ReviewAuthor;createdAt:number};
export type ReviewShotCoverageInput = {
  designShotId:UUID;status:ReviewSegment['state']|'not_generated';segmentIds:UUID[];reason?:string|null;
};
export type ReviewShotCoverage = ReviewShotCoverageInput & {confirmedBy:ReviewAuthor|null;confirmedAt:number|null;reason:string|null};
export type ReviewMapping = {
  id:UUID|null;revision:number;snapshotId:UUID|null;timingRevision:UUID|null;segments:ReviewSegment[];shotCoverage:ReviewShotCoverage[];
};
export type ReviewWrite = {requestId:UUID;expectedContentVersionId:UUID};
export type ReviewMappingWrite = ReviewWrite & {
  expectedRevision:number;snapshotId:UUID|null;timingRevision:UUID|null;segments:ReviewSegmentInput[];shotCoverage:ReviewShotCoverageInput[];
};
export type ReviewNoteKind = 'marker'|'observation'|'judgment';
export type ReviewNoteCategory = 'storyboard'|'prompt'|'generation'|'unclear'|null;
export type ReviewNoteResolutionState = ReviewResolutionState|'explicit_selection';
export type ReviewCaptureInput = {
  time:ReviewTime;observedFrameIndex:number|null;frameObservation:'presented'|'estimated'|'unknown';
  timingRevision:UUID|null;mappingId:UUID|null;snapshotId:UUID|null;selectedDesignShotIds:UUID[];
  backfill?:{sourceRevision:number;preparationOperationId:UUID;contentProof:{
    libraryId:string;projectId:UUID;sourceId:UUID;sourceRevision:number;contentVersionId:UUID;sha256:string;
  }};
};
export type ReviewNoteCapture = ReviewCaptureInput & {
  designShotIdsAtCapture:UUID[];segmentIdsAtCapture:UUID[];resolutionAtCapture:ReviewNoteResolutionState;
};
export type ReviewNoteRevision = {
  id:UUID;clientNoteId:UUID;contentVersionId:UUID;revision:number;kind:ReviewNoteKind;text:string;
  category:ReviewNoteCategory;author:ReviewAuthor;createdAt:number;updatedAt:number;
  capture:ReviewNoteCapture;selectedDesignShotIds:UUID[];
};
export type ReviewNote = ReviewNoteRevision & {
  currentResolution:Omit<ReviewResolution,'state'> & {
    snapshotId:UUID|null;state:ReviewNoteResolutionState;changedSinceCapture:boolean;
  };
};
export type ReviewNoteWrite = ReviewWrite & {
  clientNoteId:UUID;capture:ReviewCaptureInput;kind:ReviewNoteKind;text:string;category:ReviewNoteCategory;
};
export type ReviewNoteRevise = ReviewWrite & {
  expectedRevision:number;kind:ReviewNoteKind;text:string;category:ReviewNoteCategory;selectedDesignShotIds?:UUID[];
};
export type ReviewPage<T> = {items:T[];total:number;offset:number;limit:number};
export type ReviewNotesPage = ReviewPage<ReviewNote> & {currentMappingId:UUID|null;notesRevision:string};
export type ReviewWorkspaceNotes =
  | {state:'not_implemented';current:{items:[];total:0;complete:true};remaining:{total:0;offset:0;limit:100}}
  | {state:'ready';current:{items:ReviewNote[];total:number;complete:boolean;nextOffset:number|null;notesRevision:string};
      remaining:{total:number;offset:0;limit:100}};
export type ReviewWorkspace = {
  contentVersion:ReviewContentVersion;snapshotSummary:ReviewSnapshotSummary|null;timing:ReviewTiming;
  mapping:ReviewMapping;notes:ReviewWorkspaceNotes;
  currentContext:ReviewContext & {resolution:ReviewResolutionState;segmentIds:UUID[];designShotIds:UUID[];precision:ReviewTiming['precision']};
  notices:string[];
};
