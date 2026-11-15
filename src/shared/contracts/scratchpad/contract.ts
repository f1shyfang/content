import { defineContract } from '../ipc';
import { listInput,snapshot,createInput,updateInput,removeInput,mutationOutput,removeOutput,changed } from '../../schemas/scratchpad';
export const contract=defineContract({version:1,commands:{list:{input:listInput,output:snapshot},create:{input:createInput,output:mutationOutput},update:{input:updateInput,output:mutationOutput},remove:{input:removeInput,output:removeOutput}},events:{changed:changed}});
