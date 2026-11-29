-- Read-only audit for migrations that exist locally but are absent from remote
-- migration history. Run this in the Supabase SQL Editor before any repair or
-- push. It contains no DDL, DML, transaction-control or SET statements.
--
-- A status of "present" verifies the expected catalog shape. "different" means
-- an artifact exists but differs in type/nullability/default or constraint form.
-- "missing" means it was not found. The summary is intentionally structural;
-- inspect the detailed rows before considering migration repair.
--
-- No functions or triggers are created by any of the five audited migrations.
with
expected_tables(version, relation) as (
  values
    ('20260817000000', 'ai_learner_state'),
    ('20260820000000', 'translator_feedback'),
    ('20260902000000', 'translator_diagnostic_sessions'),
    ('20260902000000', 'translator_diagnostic_turns'),
    ('20260902000000', 'translator_speech_quality_samples')
),
expected_columns(version, relation, column_name, expected_type, required, expects_default) as (
  values
    ('20260817000000','ai_learner_state','owner_key','uuid',true,false),
    ('20260817000000','ai_learner_state','card_id','uuid',true,false),
    ('20260817000000','ai_learner_state','mastery','double precision',true,true),
    ('20260817000000','ai_learner_state','last_seen','timestamp with time zone',false,false),
    ('20260817000000','ai_learner_state','due_at','timestamp with time zone',false,false),
    ('20260817000000','ai_learner_state','wrong_count','integer',true,true),
    ('20260817000000','ai_learner_state','last_error_type','text',false,false),
    ('20260817000000','ai_learner_state','avg_latency_ms','integer',true,true),
    ('20260817000000','ai_learner_state','hint_count','integer',true,true),
    ('20260817000000','ai_learner_state','updated_at','timestamp with time zone',true,true),

    ('20260820000000','translator_feedback','id','uuid',true,true),
    ('20260820000000','translator_feedback','owner_key','uuid',true,false),
    ('20260820000000','translator_feedback','translation_entry_id','text',true,false),
    ('20260820000000','translator_feedback','rating','text',true,false),
    ('20260820000000','translator_feedback','categories','text[]',true,true),
    ('20260820000000','translator_feedback','comment','text',false,false),
    ('20260820000000','translator_feedback','source_language','text',true,false),
    ('20260820000000','translator_feedback','target_language','text',true,false),
    ('20260820000000','translator_feedback','mode','text',true,false),
    ('20260820000000','translator_feedback','original_text','text',true,false),
    ('20260820000000','translator_feedback','translated_text','text',true,false),
    ('20260820000000','translator_feedback','transcription_model','text',false,false),
    ('20260820000000','translator_feedback','translation_model','text',false,false),
    ('20260820000000','translator_feedback','tts_model','text',false,false),
    ('20260820000000','translator_feedback','transcription_ms','integer',false,false),
    ('20260820000000','translator_feedback','translation_ms','integer',false,false),
    ('20260820000000','translator_feedback','auto_translate_ms','integer',false,false),
    ('20260820000000','translator_feedback','total_ms','integer',false,false),
    ('20260820000000','translator_feedback','tts_generation_ms','integer',false,false),
    ('20260820000000','translator_feedback','tts_speed','double precision',false,false),
    ('20260820000000','translator_feedback','transcription_fallback_used','boolean',false,false),
    ('20260820000000','translator_feedback','detected_language','text',false,false),
    ('20260820000000','translator_feedback','autoplay_enabled','boolean',false,false),
    ('20260820000000','translator_feedback','autoplay_blocked','boolean',false,false),
    ('20260820000000','translator_feedback','created_at','timestamp with time zone',true,true),

    ('20260824000000','translator_feedback','server_translation_total_ms','integer',false,false),
    ('20260824000000','translator_feedback','translation_request_ms','integer',false,false),
    ('20260824000000','translator_feedback','stop_to_translation_visible_ms','integer',false,false),
    ('20260824000000','translator_feedback','tts_request_to_ready_ms','integer',false,false),
    ('20260824000000','translator_feedback','translation_visible_to_tts_ready_ms','integer',false,false),
    ('20260824000000','translator_feedback','stop_to_tts_ready_ms','integer',false,false),
    ('20260824000000','translator_feedback','stop_to_playback_started_ms','integer',false,false),

    ('20260829000000','translator_feedback','recording_started_at','timestamp with time zone',false,false),
    ('20260829000000','translator_feedback','recording_stopped_at','timestamp with time zone',false,false),
    ('20260829000000','translator_feedback','first_transcript_delta_at','timestamp with time zone',false,false),
    ('20260829000000','translator_feedback','transcript_final_at','timestamp with time zone',false,false),
    ('20260829000000','translator_feedback','stop_to_transcript_final_ms','integer',false,false),
    ('20260829000000','translator_feedback','translation_started_at','timestamp with time zone',false,false),
    ('20260829000000','translator_feedback','translation_ready_at','timestamp with time zone',false,false),
    ('20260829000000','translator_feedback','tts_started_at','timestamp with time zone',false,false),
    ('20260829000000','translator_feedback','tts_ready_at','timestamp with time zone',false,false),
    ('20260829000000','translator_feedback','playback_started_at','timestamp with time zone',false,false),
    ('20260829000000','translator_feedback','transcription_path','text',false,false),
    ('20260829000000','translator_feedback','fallback_reason','text',false,false),

    ('20260902000000','translator_diagnostic_sessions','id','uuid',true,true),
    ('20260902000000','translator_diagnostic_sessions','owner_key','uuid',true,false),
    ('20260902000000','translator_diagnostic_sessions','installation_id','text',true,false),
    ('20260902000000','translator_diagnostic_sessions','session_id','text',true,false),
    ('20260902000000','translator_diagnostic_sessions','app_version','text',true,false),
    ('20260902000000','translator_diagnostic_sessions','build_version','text',true,false),
    ('20260902000000','translator_diagnostic_sessions','git_commit_sha','text',false,false),
    ('20260902000000','translator_diagnostic_sessions','environment','text',true,false),
    ('20260902000000','translator_diagnostic_sessions','report_revision','text',true,true),
    ('20260902000000','translator_diagnostic_sessions','created_at','timestamp with time zone',true,true),
    ('20260902000000','translator_diagnostic_sessions','updated_at','timestamp with time zone',true,true),
    ('20260902000000','translator_diagnostic_sessions','expires_at','timestamp with time zone',false,false),

    ('20260902000000','translator_diagnostic_turns','id','uuid',true,true),
    ('20260902000000','translator_diagnostic_turns','owner_key','uuid',true,false),
    ('20260902000000','translator_diagnostic_turns','installation_id','text',true,false),
    ('20260902000000','translator_diagnostic_turns','session_id','text',true,false),
    ('20260902000000','translator_diagnostic_turns','turn_id','text',true,false),
    ('20260902000000','translator_diagnostic_turns','occurred_at','timestamp with time zone',true,false),
    ('20260902000000','translator_diagnostic_turns','app_version','text',true,false),
    ('20260902000000','translator_diagnostic_turns','build_version','text',true,false),
    ('20260902000000','translator_diagnostic_turns','git_commit_sha','text',false,false),
    ('20260902000000','translator_diagnostic_turns','environment','text',true,false),
    ('20260902000000','translator_diagnostic_turns','status','text',true,false),
    ('20260902000000','translator_diagnostic_turns','failure_category','text',false,false),
    ('20260902000000','translator_diagnostic_turns','report_revision','text',true,true),
    ('20260902000000','translator_diagnostic_turns','event_origin','text',false,false),
    ('20260902000000','translator_diagnostic_turns','event_kind','text',false,false),
    ('20260902000000','translator_diagnostic_turns','qa_scenario_id','text',false,false),
    ('20260902000000','translator_diagnostic_turns','diagnostic_events','jsonb',true,true),
    ('20260902000000','translator_diagnostic_turns','consent_at_recording_start','jsonb',false,false),
    ('20260902000000','translator_diagnostic_turns','consent_at_turn_finalization','jsonb',false,false),
    ('20260902000000','translator_diagnostic_turns','technical_payload','jsonb',true,false),
    ('20260902000000','translator_diagnostic_turns','created_at','timestamp with time zone',true,true),
    ('20260902000000','translator_diagnostic_turns','updated_at','timestamp with time zone',true,true),
    ('20260902000000','translator_diagnostic_turns','expires_at','timestamp with time zone',false,false),

    ('20260902000000','translator_speech_quality_samples','id','uuid',true,true),
    ('20260902000000','translator_speech_quality_samples','owner_key','uuid',true,false),
    ('20260902000000','translator_speech_quality_samples','sample_id','text',true,false),
    ('20260902000000','translator_speech_quality_samples','session_id','text',true,false),
    ('20260902000000','translator_speech_quality_samples','turn_id','text',true,false),
    ('20260902000000','translator_speech_quality_samples','recognized_transcript','text',false,false),
    ('20260902000000','translator_speech_quality_samples','corrected_transcript','text',false,false),
    ('20260902000000','translator_speech_quality_samples','corrected_translation','text',false,false),
    ('20260902000000','translator_speech_quality_samples','recognition_review_status','text',true,true),
    ('20260902000000','translator_speech_quality_samples','source_language','text',false,false),
    ('20260902000000','translator_speech_quality_samples','transcription_model','text',true,false),
    ('20260902000000','translator_speech_quality_samples','transcription_path','text',true,false),
    ('20260902000000','translator_speech_quality_samples','fallback_used','boolean',true,true),
    ('20260902000000','translator_speech_quality_samples','audio_object_path','text',false,false),
    ('20260902000000','translator_speech_quality_samples','audio_mime_type','text',false,false),
    ('20260902000000','translator_speech_quality_samples','audio_duration_ms','integer',false,false),
    ('20260902000000','translator_speech_quality_samples','audio_size_bytes','bigint',false,false),
    ('20260902000000','translator_speech_quality_samples','audio_sample_rate','integer',false,false),
    ('20260902000000','translator_speech_quality_samples','audio_channel_count','integer',false,false),
    ('20260902000000','translator_speech_quality_samples','audio_eligible','boolean',true,true),
    ('20260902000000','translator_speech_quality_samples','audio_quality_metrics','jsonb',false,false),
    ('20260902000000','translator_speech_quality_samples','consent_at_recording_start','jsonb',true,true),
    ('20260902000000','translator_speech_quality_samples','app_version','text',true,false),
    ('20260902000000','translator_speech_quality_samples','created_at','timestamp with time zone',true,true),
    ('20260902000000','translator_speech_quality_samples','updated_at','timestamp with time zone',true,true),
    ('20260902000000','translator_speech_quality_samples','expires_at','timestamp with time zone',false,false)
),
expected_indexes(version, index_name, relation, terms) as (
  values
    ('20260817000000', 'ai_learner_state_due_idx', 'ai_learner_state', array['owner_key','due_at']),
    ('20260820000000', 'translator_feedback_owner_key_idx', 'translator_feedback', array['owner_key']),
    ('20260820000000', 'translator_feedback_created_at_idx', 'translator_feedback', array['created_at','desc']),
    ('20260820000000', 'translator_feedback_rating_idx', 'translator_feedback', array['rating']),
    ('20260902000000', 'translator_diagnostic_turns_owner_created_idx', 'translator_diagnostic_turns', array['owner_key','created_at','desc']),
    ('20260902000000', 'translator_speech_quality_owner_created_idx', 'translator_speech_quality_samples', array['owner_key','created_at','desc']),
    ('20260902000000', 'translator_diagnostic_turns_expires_idx', 'translator_diagnostic_turns', array['expires_at','where']),
    ('20260902000000', 'translator_speech_quality_expires_idx', 'translator_speech_quality_samples', array['expires_at','where'])
),
expected_rls(version, relation) as (
  values
    ('20260820000000', 'translator_feedback'),
    ('20260902000000', 'translator_diagnostic_sessions'),
    ('20260902000000', 'translator_diagnostic_turns'),
    ('20260902000000', 'translator_speech_quality_samples')
),
expected_policies(version, schema_name, relation, policy_name, expected_command) as (
  values
    ('20260820000000','public','translator_feedback','translator_feedback_select_own','SELECT'),
    ('20260820000000','public','translator_feedback','translator_feedback_insert_own','INSERT'),
    ('20260820000000','public','translator_feedback','translator_feedback_update_own','UPDATE'),
    ('20260902000000','public','translator_diagnostic_sessions','owners manage translator diagnostic sessions','ALL'),
    ('20260902000000','public','translator_diagnostic_turns','owners manage translator diagnostic turns','ALL'),
    ('20260902000000','public','translator_speech_quality_samples','owners manage translator speech quality samples','ALL'),
    ('20260902000000','storage','objects','owners insert private translator speech samples','INSERT'),
    ('20260902000000','storage','objects','owners read private translator speech samples','SELECT'),
    ('20260902000000','storage','objects','owners delete private translator speech samples','DELETE')
),
-- kind: p = primary key, u = unique, f = FK to auth.users (cascade), c = check.
-- Check constraints are matched against stable identifying terms and their full
-- live definition is emitted in the detail column for review.
expected_constraints(version, relation, kind, columns, terms, description) as (
  values
    ('20260817000000','ai_learner_state','p',array['owner_key','card_id'],null,'primary key (owner_key, card_id)'),

    ('20260820000000','translator_feedback','p',array['id'],null,'primary key (id)'),
    ('20260820000000','translator_feedback','u',array['owner_key','translation_entry_id'],null,'unique (owner_key, translation_entry_id)'),
    ('20260820000000','translator_feedback','c',null,array['rating','good','problem'],'rating enum check'),
    ('20260820000000','translator_feedback','c',null,array['categories','8','transcription_wrong','other'],'categories allow-list/count check'),
    ('20260820000000','translator_feedback','c',null,array['comment','1000'],'comment length check'),
    ('20260820000000','translator_feedback','c',null,array['source_language','de','sw'],'source language check'),
    ('20260820000000','translator_feedback','c',null,array['target_language','de','sw'],'target language check'),
    ('20260820000000','translator_feedback','c',null,array['mode','auto','manual'],'mode check'),
    ('20260820000000','translator_feedback','c',null,array['original_text','10000'],'original text length check'),
    ('20260820000000','translator_feedback','c',null,array['translated_text','10000'],'translated text length check'),
    ('20260820000000','translator_feedback','c',null,array['transcription_ms','0'],'transcription timing non-negative check'),
    ('20260820000000','translator_feedback','c',null,array['translation_ms','0'],'translation timing non-negative check'),
    ('20260820000000','translator_feedback','c',null,array['auto_translate_ms','0'],'auto translation timing non-negative check'),
    ('20260820000000','translator_feedback','c',null,array['total_ms','0'],'total timing non-negative check'),
    ('20260820000000','translator_feedback','c',null,array['tts_generation_ms','0'],'TTS generation timing non-negative check'),
    ('20260820000000','translator_feedback','c',null,array['tts_speed','0.8','1.2'],'TTS speed range check'),
    ('20260820000000','translator_feedback','c',null,array['detected_language','de','sw'],'detected language check'),

    ('20260824000000','translator_feedback','c',null,array['server_translation_total_ms','0'],'server translation timing non-negative check'),
    ('20260824000000','translator_feedback','c',null,array['translation_request_ms','0'],'translation request timing non-negative check'),
    ('20260824000000','translator_feedback','c',null,array['stop_to_translation_visible_ms','0'],'translation visibility timing non-negative check'),
    ('20260824000000','translator_feedback','c',null,array['tts_request_to_ready_ms','0'],'TTS ready timing non-negative check'),
    ('20260824000000','translator_feedback','c',null,array['translation_visible_to_tts_ready_ms','0'],'visibility-to-TTS timing non-negative check'),
    ('20260824000000','translator_feedback','c',null,array['stop_to_tts_ready_ms','0'],'stop-to-TTS timing non-negative check'),
    ('20260824000000','translator_feedback','c',null,array['stop_to_playback_started_ms','0'],'playback timing non-negative check'),

    ('20260829000000','translator_feedback','c',null,array['stop_to_transcript_final_ms','0'],'transcript-final timing non-negative check'),
    ('20260829000000','translator_feedback','c',null,array['transcription_path','realtime','audio_upload_fallback'],'transcription path check'),
    ('20260829000000','translator_feedback','c',null,array['fallback_reason','100'],'fallback reason length check'),

    ('20260902000000','translator_diagnostic_sessions','p',array['id'],null,'primary key (id)'),
    ('20260902000000','translator_diagnostic_sessions','u',array['owner_key','session_id'],null,'unique (owner_key, session_id)'),
    ('20260902000000','translator_diagnostic_sessions','f',array['owner_key'],null,'owner_key references auth.users(id) on delete cascade'),
    ('20260902000000','translator_diagnostic_sessions','c',null,array['installation_id','8','150'],'installation id length check'),
    ('20260902000000','translator_diagnostic_sessions','c',null,array['session_id','8','150'],'session id length check'),
    ('20260902000000','translator_diagnostic_sessions','c',null,array['environment','development','preview','production'],'environment check'),

    ('20260902000000','translator_diagnostic_turns','p',array['id'],null,'primary key (id)'),
    ('20260902000000','translator_diagnostic_turns','u',array['owner_key','session_id','turn_id'],null,'unique (owner_key, session_id, turn_id)'),
    ('20260902000000','translator_diagnostic_turns','f',array['owner_key'],null,'owner_key references auth.users(id) on delete cascade'),
    ('20260902000000','translator_diagnostic_turns','c',null,array['installation_id','8','150'],'installation id length check'),
    ('20260902000000','translator_diagnostic_turns','c',null,array['session_id','8','150'],'session id length check'),
    ('20260902000000','translator_diagnostic_turns','c',null,array['turn_id','8','150'],'turn id length check'),
    ('20260902000000','translator_diagnostic_turns','c',null,array['environment','development','preview','production'],'environment check'),
    ('20260902000000','translator_diagnostic_turns','c',null,array['status','success','failure'],'status check'),
    ('20260902000000','translator_diagnostic_turns','c',null,array['event_origin','organic_runtime','qa_simulation'],'event origin check'),
    ('20260902000000','translator_diagnostic_turns','c',null,array['event_kind','failure','degradation','expected_fallback','info'],'event kind check'),

    ('20260902000000','translator_speech_quality_samples','p',array['id'],null,'primary key (id)'),
    ('20260902000000','translator_speech_quality_samples','u',array['owner_key','sample_id'],null,'unique (owner_key, sample_id)'),
    ('20260902000000','translator_speech_quality_samples','f',array['owner_key'],null,'owner_key references auth.users(id) on delete cascade'),
    ('20260902000000','translator_speech_quality_samples','c',null,array['recognition_review_status','unreviewed','accepted','corrected'],'recognition review status check'),
    ('20260902000000','translator_speech_quality_samples','c',null,array['source_language','de','sw'],'source language check'),
    ('20260902000000','translator_speech_quality_samples','c',null,array['transcription_path','realtime','audio_upload_fallback'],'transcription path check'),
    ('20260902000000','translator_speech_quality_samples','c',null,array['audio_duration_ms','0'],'audio duration non-negative check'),
    ('20260902000000','translator_speech_quality_samples','c',null,array['audio_size_bytes','0'],'audio size non-negative check'),
    ('20260902000000','translator_speech_quality_samples','c',null,array['audio_sample_rate','0'],'audio sample rate positive check'),
    ('20260902000000','translator_speech_quality_samples','c',null,array['audio_channel_count','0'],'audio channel count positive check')
),
table_audit as (
  select e.version, 'table'::text as artifact_kind, 'public.' || e.relation as artifact_name,
    case when to_regclass('public.' || e.relation) is null then 'missing' else 'present' end as status,
    'table'::text as expected, coalesce(to_regclass('public.' || e.relation)::text, '') as actual
  from expected_tables e
),
column_audit as (
  select e.version, 'column'::text as artifact_kind, 'public.' || e.relation || '.' || e.column_name as artifact_name,
    case
      when a.attname is null then 'missing'
      when pg_catalog.format_type(a.atttypid, a.atttypmod) <> e.expected_type
        or a.attnotnull <> e.required
        or (e.expects_default <> (d.adbin is not null)) then 'different'
      else 'present'
    end as status,
    format('%s; %s; default=%s', e.expected_type, case when e.required then 'not null' else 'nullable' end, e.expects_default) as expected,
    case when a.attname is null then '' else format('%s; %s; default=%s', pg_catalog.format_type(a.atttypid, a.atttypmod), case when a.attnotnull then 'not null' else 'nullable' end, d.adbin is not null) end as actual
  from expected_columns e
  left join pg_class r on r.oid = to_regclass('public.' || e.relation)
  left join pg_attribute a on a.attrelid = r.oid and a.attname = e.column_name and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef d on d.adrelid = r.oid and d.adnum = a.attnum
),
index_audit as (
  select e.version, 'index'::text as artifact_kind, 'public.' || e.index_name as artifact_name,
    case when i.indexrelid is null then 'missing'
         when i.indrelid <> to_regclass('public.' || e.relation)
           or exists (select 1 from unnest(e.terms) as term where lower(pg_get_indexdef(i.indexrelid)) not like '%' || lower(term) || '%') then 'different'
         else 'present' end as status,
    format('on public.%s containing %s', e.relation, array_to_string(e.terms, ', ')) as expected, coalesce(pg_get_indexdef(i.indexrelid), '') as actual
  from expected_indexes e
  left join pg_class c on c.oid = to_regclass('public.' || e.index_name)
  left join pg_index i on i.indexrelid = c.oid
),
rls_audit as (
  select e.version, 'rls'::text as artifact_kind, 'public.' || e.relation as artifact_name,
    case when c.relrowsecurity then 'present' else 'missing' end as status,
    'row level security enabled'::text as expected,
    case when c.oid is null then '' when c.relrowsecurity then 'enabled' else 'disabled' end as actual
  from expected_rls e
  left join pg_class c on c.oid = to_regclass('public.' || e.relation)
),
policy_audit as (
  select e.version, 'policy'::text as artifact_kind, e.schema_name || '.' || e.relation || '.' || e.policy_name as artifact_name,
    case when p.policyname is null then 'missing' when p.cmd <> e.expected_command then 'different' else 'present' end as status,
    'command=' || e.expected_command as expected,
    coalesce(format('command=%s roles=%s using=%s check=%s', p.cmd, p.roles, p.qual, p.with_check), '') as actual
  from expected_policies e
  left join pg_policies p on p.schemaname = e.schema_name and p.tablename = e.relation and p.policyname = e.policy_name
),
constraint_audit as (
  select e.version, 'constraint'::text as artifact_kind, 'public.' || e.relation || ': ' || e.description as artifact_name,
    case when exists (
      select 1
      from pg_constraint c
      where c.conrelid = to_regclass('public.' || e.relation)
        and c.contype = e.kind
        and (
          (e.kind in ('p','u') and array(select a.attname::text from unnest(c.conkey) with ordinality as k(attnum, ord) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum order by k.ord) = e.columns)
          or (e.kind = 'f' and array(select a.attname::text from unnest(c.conkey) with ordinality as k(attnum, ord) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum order by k.ord) = e.columns and c.confrelid = 'auth.users'::regclass and c.confdeltype = 'c')
          or (e.kind = 'c' and not exists (select 1 from unnest(e.terms) as term where lower(pg_get_constraintdef(c.oid)) not like '%' || lower(term) || '%'))
        )
    ) then 'present' else 'missing' end as status,
    e.description as expected,
    coalesce((
      select string_agg(pg_get_constraintdef(c.oid), ' | ' order by c.oid)
      from pg_constraint c
      where c.conrelid = to_regclass('public.' || e.relation) and c.contype = e.kind
    ), '') as actual
  from expected_constraints e
),
bucket_audit as (
  select '20260902000000'::text as version, 'storage bucket'::text as artifact_kind, 'storage.translator-speech-quality-private'::text as artifact_name,
    case when b.id is null then 'missing' when b.public then 'different' else 'present' end as status,
    'private bucket'::text as expected,
    case when b.id is null then '' else 'public=' || b.public::text end as actual
  from (select 1) as x
  left join storage.buckets b on b.id = 'translator-speech-quality-private'
),
base_audit as (
  select * from table_audit
  union all select * from column_audit
  union all select * from index_audit
  union all select * from rls_audit
  union all select * from policy_audit
  union all select * from constraint_audit
  union all select * from bucket_audit
),
backfill_review as (
  select '20260824000000'::text as version, 'data review'::text as artifact_kind, 'translator_feedback.server_translation_total_ms backfill'::text as artifact_name,
    'manual_review'::text as status,
    'all rows having total_ms at migration time were copied once'::text as expected,
    'A one-time UPDATE leaves no reliable schema marker; compare data separately only after structural review.'::text as actual
),
summary as (
  select version, 'migration summary'::text as artifact_kind, version::text as artifact_name,
    case when count(*) filter (where status = 'present') = count(*) then 'present'
         when count(*) filter (where status = 'present') = 0 then 'missing'
         else 'partial' end as status,
    'all structural artifacts present'::text as expected,
    format('present=%s missing=%s different=%s', count(*) filter (where status = 'present'), count(*) filter (where status = 'missing'), count(*) filter (where status = 'different')) as actual
  from base_audit
  group by version
)
select *
from (
  select * from summary
  union all
  select * from base_audit
  union all
  select * from backfill_review
) as audit_rows
order by version,
  case artifact_kind when 'migration summary' then 0 else 1 end,
  artifact_kind,
  artifact_name;
