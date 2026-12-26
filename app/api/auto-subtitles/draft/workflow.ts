export async function draftWorkflow(id:string,ticket:string,authorized:number) {
  "use workflow";
  // No caption text in the workflow log. Freeze the authorized maximum on start.
  while(await advance(id,ticket,authorized)) { /* durable checkpoint */ }
}
async function advance(id:string,ticket:string,authorized:number):Promise<boolean>{
  "use step";
  const {advanceDraft}=await import("./server");
  return advanceDraft(id,ticket,authorized);
}
advance.maxRetries=0;
