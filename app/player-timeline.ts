/** Use identical geometry for hover, dragging and release. A captured mouse
 * can end outside the rail. Clamp the two edges before converting to seconds. */
export function timelineSeconds(clientX:number,left:number,width:number,duration:number){
  if(![clientX,left,width,duration].every(Number.isFinite)||width<=0||duration<=0)return null;
  const fraction=Math.min(1,Math.max(0,(clientX-left)/width));
  return Math.round(duration*fraction*1000)/1000;
}

export function timelineDuration(media:number,metadata:number,captions:number){
  if(Number.isFinite(media)&&media>0)return media;
  return Math.max(0,metadata||0,captions||0);
}
