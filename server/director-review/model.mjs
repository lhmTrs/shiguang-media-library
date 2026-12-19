import {createHash} from 'node:crypto';
import {canonical, idOK} from '../project-assets/model.mjs';

export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const digest = value => sha256(canonical(value));
export const hashOK = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export function fail(code, message, status = 400, details, issues) {
  throw Object.assign(Error(message), {code, status, details, issues});
}
export const invalid = (path, message = '字段格式无效') =>
  fail('REVIEW_INVALID_INPUT', message, 400, undefined, [{path, code:'INVALID_FIELD', message}]);
export function object(value, allowed, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(path);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) invalid(path + '.' + key);
  return value;
}
export function uuid(value, path) {
  if (!idOK(value)) invalid(path);
  return value;
}
export function counter(value, path) {
  if (!Number.isSafeInteger(value) || value < 0) invalid(path);
  return value;
}
export function text(value, path, max, {nullable = false, empty = true} = {}) {
  if (nullable && value === null) return null;
  if (typeof value !== 'string' || !value.isWellFormed() || value.includes('\0') || (!empty && !value.trim())) invalid(path);
  if (Buffer.byteLength(value) > max) fail('REVIEW_PAYLOAD_TOO_LARGE', '字段超过容量上限', 413, {path});
  return value;
}
export function array(value, path, max) {
  if (!Array.isArray(value)) invalid(path);
  if (value.length > max) fail('REVIEW_PAYLOAD_TOO_LARGE', '项目数量超过上限', 413, {path});
  return value;
}
export function choice(value, values, path) {
  if (!values.includes(value)) invalid(path);
  return value;
}
export function decimalInteger(value, path, positive = false) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,19})$/.test(value) || positive && value === '0') invalid(path);
  return value;
}
export function time(value, p) {
  object(value, ['ticks','timeBase'], p);
  object(value.timeBase, ['num','den'], p + '.timeBase');
  return {ticks:decimalInteger(value.ticks,p+'.ticks'), timeBase:{
    num:decimalInteger(value.timeBase.num,p+'.timeBase.num',true),
    den:decimalInteger(value.timeBase.den,p+'.timeBase.den',true)}};
}
export function compareTime(a, b) {
  const left = BigInt(a.ticks)*BigInt(a.timeBase.num)*BigInt(b.timeBase.den);
  const right = BigInt(b.ticks)*BigInt(b.timeBase.num)*BigInt(a.timeBase.den);
  return left < right ? -1 : left > right ? 1 : 0;
}
export function stableId(value) {
  const hash = digest(value);
  return [hash.slice(0,8),hash.slice(8,12),'4'+hash.slice(13,16),'8'+hash.slice(17,20),hash.slice(20,32)].join('-');
}
