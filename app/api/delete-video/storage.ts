// The marker has no content. It prevents imports from stale tabs, personal snapshots and legacy stores.
export const marker = "gt-removed:";
export const tables = [
  "translation_quality_reviews","owner_delivery_grants","owner_translation_manifests",
  "auto_subtitle_runs","subtitle_drafts","subtitle_draft_calls","translation_commands","supadata_source_cache","published_subtitles",
  "audio_timing_artifacts","audio_timing_jobs","video_transcripts","analytics_events","subtitle_artifacts",
];

export const filterState = `
CREATE OR REPLACE FUNCTION public.gt_filter_removed_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $gt$
DECLARE doc jsonb; removed text[]; field text; attr text; kept jsonb; target text;
BEGIN
  IF TG_TABLE_NAME IN ('personal_states','app_state') THEN
    IF TG_TABLE_NAME='app_state' THEN
      IF NEW.key NOT IN ('greektube-shared-library-v1','greektube-library-v2') THEN RETURN NEW; END IF;
    END IF;
    SELECT array_agg(substr(key,12)) INTO removed FROM public.app_state WHERE key LIKE 'gt-removed:%';
    IF removed IS NULL THEN RETURN NEW; END IF;
    doc := NEW.value::jsonb;
    FOREACH field IN ARRAY ARRAY['videos','moments'] LOOP
      IF jsonb_typeof(doc->field)='array' THEN
        attr := CASE WHEN field='videos' THEN 'id' ELSE 'videoId' END;
        SELECT coalesce(jsonb_agg(item ORDER BY ord),'[]'::jsonb) INTO kept
          FROM jsonb_array_elements(doc->field) WITH ORDINALITY AS x(item,ord)
          WHERE NOT coalesce(item->>attr = ANY(removed), false);
        IF kept IS DISTINCT FROM doc->field THEN
          doc := jsonb_set(doc,ARRAY[field],kept);
          NEW.value := doc::text;
        END IF;
      END IF;
    END LOOP;
  ELSE
    IF TG_TABLE_NAME='subtitle_artifacts' THEN
      target := CASE WHEN split_part(NEW.path,'/',1)='transcripts'
        THEN split_part(split_part(NEW.path,'/',4),'.',1) ELSE split_part(NEW.path,'/',3) END;
    ELSE target := NEW.video_id;
    END IF;
    IF EXISTS (SELECT 1 FROM public.app_state WHERE key='gt-removed:'||target) THEN
      IF TG_TABLE_NAME='analytics_events' THEN RETURN NULL; END IF;
      RAISE EXCEPTION 'Deleted video' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $gt$`;

// A failed check aborts the transaction, including all trigger changes. Table names are fixed.
export const purge = `
DO $gt$
DECLARE target text := current_setting('gt.video'); stamp text := current_setting('gt.stamp');
        rel text; shared jsonb; now_text text := clock_timestamp()::text;
BEGIN
  SELECT value::jsonb INTO shared FROM public.app_state WHERE key='greektube-shared-library-v1' FOR UPDATE;
  IF NOT EXISTS (SELECT FROM jsonb_array_elements(shared->'videos') v
                 WHERE v->>'id'=target AND v->>'addedAt'=stamp) THEN
    RAISE EXCEPTION 'Video changed' USING ERRCODE='P0002';
  END IF;
  FOREACH rel IN ARRAY ARRAY['app_state','personal_states',${tables.map(t=>"'"+t+"'").join(",")}] LOOP
    IF to_regclass('public.'||rel) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('LOCK TABLE public.%I IN SHARE ROW EXCLUSIVE MODE',rel);
    IF NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid=to_regclass('public.'||rel) AND tgname='gt_removed_guard_v1') THEN
      EXECUTE format('CREATE TRIGGER gt_removed_guard_v1 BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.gt_filter_removed_v1()',rel);
    END IF;
  END LOOP;
  INSERT INTO public.app_state(key,value,created_at,updated_at) VALUES ('gt-removed:'||target,'{"pending":true}',now_text,now_text);
  UPDATE public.app_state SET value=value, updated_at=now_text WHERE key IN ('greektube-shared-library-v1','greektube-library-v2') AND strpos(value,target)>0;
  UPDATE public.personal_states SET value=value, updated_at=now_text WHERE strpos(value,target)>0;
  FOREACH rel IN ARRAY ARRAY[${tables.map(t=>"'"+t+"'").join(",")}] LOOP
    IF to_regclass('public.'||rel) IS NULL THEN CONTINUE; END IF;
    IF rel='subtitle_artifacts' THEN
      DELETE FROM public.subtitle_artifacts WHERE path ~ ('^(transcripts/v[0-9]+/checkpoints/'||target||'[.]json$|(owner-translations|subtitle-review)/v[0-9]+/'||target||'/)');
    ELSE
      EXECUTE format('DELETE FROM public.%I WHERE video_id=$1',rel) USING target;
    END IF;
  END LOOP;
  IF EXISTS (SELECT FROM public.app_state WHERE key='greektube-shared-library-v1'
      AND value::jsonb->'videos' @> jsonb_build_array(jsonb_build_object('id',target))) THEN
    RAISE EXCEPTION 'Removal failed';
  END IF;
END $gt$`;

export function matchesLegacy(path:string,id:string){
  const [area,version,part,file]=path.split("/");
  if(!/^v[0-9]+$/.test(version))return false;
  if(area==="transcripts")return path===area+"/"+version+"/"+id+".json" ||
    (["english","greek","checkpoints"].includes(part)&&file===id+".json"&&path.split("/").length===4);
  return ["owner-translations","subtitle-review","audio-timing-inputs"].includes(area)&&part===id&&Boolean(file);
}
