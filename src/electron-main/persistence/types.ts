/** Private executor shape. Features receive only the resource-specific capability below. */
export interface FixedResourceIO {read():Promise<string|null>;replace(contents:string):Promise<void>}
/** Runtime identity stays inside Main persistence; never exported by the public value API. */
export const resourceHandleBrand:unique symbol=Symbol('fixed-resource-owner');
/** Invariant identity prevents assigning another resource or widening a capability to string. */
export interface ResourceHandle<Resource extends string> extends FixedResourceIO {
 readonly [resourceHandleBrand]: {readonly resource:Resource;readonly invariant:(resource:Resource)=>Resource};
}
