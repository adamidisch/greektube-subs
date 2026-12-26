import {PGlite} from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import {purge,filterState,tables,matchesLegacy} from '../app/api/delete-video/storage.ts';
const db=new PGlite();
const id='abc_def-G12',other='abcXdef-G12';
await db.exec('CREATE TABLE app_state(key text primary key,value text,created_at text,updated_at text);CREATE TABLE personal_states(owner_key text,value text,updated_at text);CREATE TABLE subtitle_artifacts(path text)');
for(const table of tables.filter(x=>x!=='subtitle_artifacts'))await db.exec("CREATE TABLE "+table+"(video_id text); INSERT INTO "+table+" VALUES ('"+id+"'),('"+other+"')");
const before={settings:{speed:2},videos:[{id,addedAt:'first'},{id:other}],moments:[{videoId:id},{videoId:other}]};
const after={settings:{speed:2},videos:[{id:other}],moments:[{videoId:other}]};
for(const key of ['greektube-shared-library-v1','greektube-library-v2'])await db.query('INSERT INTO app_state(key,value) VALUES($1,$2)',[key,JSON.stringify(before)]);
await db.query("insert into personal_states values('user',$1,null)",[JSON.stringify(before)]);
for(const key of [id,other])for(const path of ['transcripts/v12/checkpoints/'+key+'.json','subtitle-review/v1/'+key+'/pending.json','owner-translations/v1/'+key+'/r1/source.json']){
 await db.query('insert into subtitle_artifacts values ($1)',[path]);assert.equal(matchesLegacy(path,id),key===id);
}
const run=stamp=>db.transaction(async tx=>{
 await tx.query("select set_config('gt.video',$1,true),set_config('gt.stamp',$2,true)",[id,stamp]);
 await tx.query(filterState);await tx.query(purge);
});
await assert.rejects(run('stale'),/Video changed/);
assert.equal((await db.query('select * from published_subtitles')).rows.length,2);
await run('first');
for(const table of ['app_state','personal_states']){
 const where=table==='app_state'?" WHERE key like 'greektube%'":'';
 const check=async()=>{for(const r of (await db.query('select value from '+table+where)).rows)assert.deepEqual(JSON.parse(r.value),after)};
 await check();await db.query('update '+table+' set value=$1'+where,[JSON.stringify(before)]);await check();
}
for(const table of tables.filter(x=>x!=='subtitle_artifacts'))assert.deepEqual((await db.query('select * from '+table)).rows,[{video_id:other}]);
assert.equal((await db.query('select * from subtitle_artifacts')).rows.length,3);
await assert.rejects(db.query('insert into published_subtitles values ($1)',[id]),/Deleted video/);
await assert.rejects(db.query('insert into subtitle_artifacts values ($1)',['subtitle-review/v1/'+id+'/pending.json']),/Deleted video/);
await db.close();console.log('PASS isolated purge, rollback, exact ID, stale writes and artifact guards');
