import { accept, packet, prepare } from "./engine.ts";
import { reservation, type callFoundation } from "./foundation.ts";
import type {draftStore} from "./store.ts";
import type {TimedCue} from "../../../subtitle-track.ts";

export type Limits={job:number;month:number;repair:boolean};
type Dependencies={
  store:ReturnType<typeof draftStore>;
  allowed: (videoId:string)=>Promise<number>;
  source:(videoId:string)=>Promise<{lang:string;cues:TimedCue[]}>;
  limits:()=>Limits;
  call:typeof callFoundation;
};

export async function step(deps:Dependencies,id:string,ticket:string){
  const {store}=deps;
  try {
    const row=await store.get(id);
    if(!row?.running||row.ticket!==ticket)return false;
    const limits=deps.limits();
    const duration=await deps.allowed(id);
    if(!row.state){
      const source=await deps.source(id);
      if(!/^en\b/i.test(source.lang))throw Error("language");
      const draft=prepare(source.cues,limits.repair);
      const last=draft.lines.at(-1)!;
      if(duration>0&&Math.abs(last.start+last.duration-duration)>Math.max(30,duration*.08))throw Error("coverage");
      await store.checkpoint(row,draft);
      return true;
    }
    if(row.state.stage==="repair"&&!limits.repair)throw Error("disabled");
    const p=packet(row.state),reserve=reservation(p);
    const period=await store.reserve(row,reserve,limits.job,limits.month);
    const start=Date.now();
    const result=await deps.call(p);
    const charged=result.usage.usd===null?reserve:Math.ceil(result.usage.usd*1e6);
    let next=row.state;
    let invalid=false;
    try{next=accept(row.state,result.result);}catch{invalid=true;}
    next.meters.push({stage:p.task,model:result.model,provider:result.provider,ms:Date.now()-start,usage:result.usage,charged});
    await store.settle(row,next,period,charged-reserve);
    if(invalid)throw Error("format");
    if(charged>reserve)throw Error("budget");
    return next.stage!=="ready";
  }catch(error){
    const reason=error instanceof Error?error.message:"";
    await store.stop(id,ticket,["source","timing","language","coverage","provider","quota","budget","context","format","disabled","locked"].includes(reason)?reason:"interrupted");
    return false;
  }
}
