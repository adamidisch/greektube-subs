import { database } from "@/db/postgres";
import { githubMirror } from "./published-mirror-github";
export async function removedVideo(id:string){
  try{
    const rows=await database().query("SELECT 1 FROM app_state WHERE key=$1",["gt-removed:"+id]) as unknown[];
    return rows.length>0;
  }catch{
    const mirror=githubMirror();
    if(!mirror||!/^[-\w]{11}$/.test(id))throw Error("Cannot verify deletion");
    return (await mirror.get("removed/"+id+".json"))!==null;
  }
}
