export type ErrorCode = 'INVALID_INPUT'|'FORBIDDEN'|'NOT_FOUND'|'CONFLICT'|'LIMIT_EXCEEDED'|'BUSY'|'STORE_UNAVAILABLE'|'INTERNAL'|'UNAVAILABLE'|'TIMEOUT';
export type Result<T> = {ok:true;value:T}|{ok:false;error:{code:ErrorCode;message:string;requestId:string}};
