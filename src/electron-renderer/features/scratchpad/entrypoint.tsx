import { Scratchpad } from './Scratchpad';
import type { ScratchpadApi } from './session';
export default function Feature({api}:{api:ScratchpadApi}){return <Scratchpad api={api}/>;}
