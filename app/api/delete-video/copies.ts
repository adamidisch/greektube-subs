import { del, list } from "@vercel/blob";
import { matchesLegacy } from "./storage";

export async function clearMirror(id:string,send=fetch){
  const token=process.env.GREEKTUBE_DATA_TOKEN;
  const repo=process.env.GREEKTUBE_DATA_REPO||"adamidisch/greektube-data";
  if(!token||!/^[-\w.]+\/[-\w.]+$/.test(repo))throw Error("Mirror configuration");
  async function git(path:string,body?:object,method=body?"POST":"GET"){
    const response=await send("https://api.github.com/repos/"+repo+"/git/"+path,{
      method,cache:"no-store",signal:AbortSignal.timeout(8000),redirect:"error",
      headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","Content-Type":"application/json"},
      body:body?JSON.stringify(body):undefined,
    });
    if(!response.ok)throw Error("Mirror unavailable");
    return response.json();
  }
  const head=(await git("ref/heads/main")).object.sha;
  const base=(await git("commits/"+head)).tree.sha;
  async function scan(sha:string){
    const data=await git("trees/"+sha+"?recursive=1");
    if(data.truncated||!Array.isArray(data.tree))throw Error("Incomplete tree");
    return (data.tree as {type:string;path:string}[]).filter(f=>f.type==="blob");
  }
  const owned=(f:{path:string})=>new RegExp("^subtitles/v[0-9]+/"+id+"/").test(f.path);
  const marker="removed/"+id+".json";
  const files=await scan(base);
  const drops=files.filter(owned).map(f=>({path:f.path,type:"blob",mode:"100644",sha:null}));
  if(!drops.length&&files.some(f=>f.path===marker))return;
  const tree=(await git("trees",{base_tree:base,tree:[...drops,{path:marker,type:"blob",mode:"100644",content:"true"}]})).sha;
  const commit=await git("commits",{tree,parents:[head],message:"Remove video subtitle files"});
  await git("refs/heads/main",{sha:commit.sha,force:false},"PATCH");
  const check=await scan((await git("ref/heads/main")).object.sha);
  if(check.some(owned)||!check.some(f=>f.path===marker))throw Error("Mirror not cleared");
}

export async function clearLegacy(id:string){
  if(!process.env.BLOB_READ_WRITE_TOKEN&&!(process.env.VERCEL_OIDC_TOKEN&&process.env.BLOB_STORE_ID))throw Error("No archive access");
  const scan=async()=>{
    let cursor:string|undefined;
    const matches:string[]=[];
    do{
      const page=await list({cursor,limit:1000,abortSignal:AbortSignal.timeout(8000)});
      for(const blob of page.blobs)if(matchesLegacy(blob.pathname,id))matches.push(blob.url);
      cursor=page.cursor;
      if(page.hasMore&&!cursor)throw Error("Incomplete listing");
    }while(cursor);
    return matches;
  };
  const urls=await scan();
  for(let i=0;i<urls.length;i+=100)await del(urls.slice(i,i+100),{abortSignal:AbortSignal.timeout(8000)});
  if(urls.length&&(await scan()).length)throw Error("Archive not cleared");
}
