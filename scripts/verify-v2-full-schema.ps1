# Rebuild a disposable RankingWiki-only development schema and exercise V2 storage.
# No hosted DB URLs, linked project or credentials are used.
param([switch]$WithEmbeddings,[switch]$WithTopics,[switch]$WithUI,[switch]$DiscoveryUIOnly,[switch]$WithPipeline,[switch]$SafetyUIOnly,[switch]$WithSecurityAdvisors,[switch]$WithDockerApp,[switch]$WithRecovery,[switch]$WithLoad,[switch]$WithWorkerRuntime,[switch]$WithWorkerDocker,[switch]$Preview)
$ErrorActionPreference = 'Stop'
$windowsHost = [Environment]::OSVersion.Platform -eq [PlatformID]::Win32NT
$root = Split-Path -Parent $PSScriptRoot
$id = 'rankingwiki-v2-replay-' + [guid]::NewGuid().ToString('N').Substring(0,10)
$work = Join-Path ([IO.Path]::GetTempPath()) $id
$container = "supabase_db_$id"
$utf8 = [Text.UTF8Encoding]::new($false)
$previous = Get-Location
$keepPreview=$false
if($Preview -and (!$WithTopics -or !$WithUI -or !$WithDockerApp -or $WithLoad -or $WithPipeline -or $WithWorkerDocker -or $WithRecovery -or $SafetyUIOnly -or $DiscoveryUIOnly)){throw 'Use -WithTopics -WithUI -WithDockerApp -Preview'}
function SaveText([string]$Path,[string]$Value) {
  [IO.File]::WriteAllText($Path,$Value.Replace("`r`n","`n"),$utf8)
}
function RequireExit([string]$Label) {
  if($LASTEXITCODE -ne 0) { throw "$Label failed ($LASTEXITCODE)" }
}
function ReplaceOnce([string]$Text,[string]$From,[string]$To) {
  $i=$Text.IndexOf($From,[StringComparison]::Ordinal)
  if($i -lt 0 -or $Text.IndexOf($From,$i+$From.Length,[StringComparison]::Ordinal) -ge 0) {
    throw 'Replay transformation anchor changed; inspect the original migration.'
  }
  return $Text.Substring(0,$i)+$To+$Text.Substring($i+$From.Length)
}
try {
  New-Item -ItemType Directory -Path $work | Out-Null
  Set-Location $work
  & supabase init --agent no --yes
  RequireExit 'Local config initialization'
  $cfgPath=Join-Path $work 'supabase/config.toml'
  $cfg=[IO.File]::ReadAllText($cfgPath)
  $cfg=[regex]::Replace($cfg,'(?m)^project_id\s*=.*$',"project_id = `"$id`"")
  # Dedicated local ports. Abort on collision instead of stopping another project.
  $cfg=$cfg.Replace('54321','55421').Replace('54322','55422').Replace('54323','55423').Replace('54324','55424').Replace('54320','55420').Replace('54327','55427').Replace('54329','55429')
  $cfg=[regex]::Replace($cfg,'(?m)^major_version\s*=.*$','major_version = 17')
  $cfg=[regex]::Replace($cfg,'(?s)(\[db.seed\]\s*[^\[]*?enabled\s*=\s*)true','${1}false')
  if($cfg -notmatch '(?s)\[db.seed\]\s*[^\[]*?enabled\s*=\s*false') { throw 'Local seed disable failed' }
  SaveText $cfgPath $cfg
  $migrations=Join-Path $work 'supabase/migrations'
  New-Item -ItemType Directory -Force -Path $migrations | Out-Null
  Copy-Item (Join-Path $root 'supabase/migrations/*.sql') $migrations
  # 1. Return type transition: only patch the temporary replay copy.
  $f=Join-Path $migrations '20260723013000_p1_2_5_comment_report_review_hardening.sql'
  $s=[IO.File]::ReadAllText($f)
  $anchor='CREATE OR REPLACE FUNCTION public.list_comment_report_queue('
  SaveText $f (ReplaceOnce $s $anchor ("DROP FUNCTION IF EXISTS public.list_comment_report_queue(INTEGER, INTEGER);`n"+$anchor))
  # 2. Pre-launch sponsor/quick-create data explicitly expected by old migrations.
  Copy-Item (Join-Path $root 'tests/v2/legacy-replay-prestate.sql') (Join-Path $migrations '20260818061959_local_synthetic_sponsor_prestate.sql')
  # 3. Exclude only the unrelated app's policies from this ranking-only local replay.
  $f=Join-Path $migrations '20260824003000_audit_r4_rls_fk_performance_hygiene.sql'
  $s=[IO.File]::ReadAllText($f)
  $a=$s.IndexOf('ALTER POLICY "ar_users_can_read_own_raw_inputs"')
  $b=$s.IndexOf('ALTER POLICY "Rankings select policy"')
  if($a -lt 0 -or $b -le $a){throw 'Replay policy anchors changed'}
  $segment=$s.Substring($a,$b-$a)
  $expected=@('ar_users_can_read_own_raw_inputs','ar_users_can_read_own_pain_evidences','ar_users_can_read_own_problem_candidates','ar_users_can_read_own_problem_evidence_links')
  $actual=@([regex]::Matches($segment,'ALTER POLICY "([^"]+)"') | ForEach-Object {$_.Groups[1].Value})
  if(($actual -join '|') -ne ($expected -join '|')){throw 'Unexpected unrelated-app policy segment'}
  SaveText $f ($s.Substring(0,$a)+"-- Local-only replay excludes the other app's policies.`n"+$s.Substring($b))
  if($WithUI -or $WithWorkerDocker) {
    if(!$WithTopics -or $WithEmbeddings){throw 'Use -WithTopics -WithUI'}
    $network='rankingwiki-v2-loopback'
    $networkInfo=(& docker network inspect $network | Out-String) | ConvertFrom-Json
    $binding=$networkInfo[0].Options.'com.docker.network.bridge.host_binding_ipv4'
    RequireExit 'Local network check'
    if($binding -ne '127.0.0.1'){throw 'Expected loopback binding'}
    $startLog=Join-Path $work 'supabase-start.log'
    if($windowsHost) {
      & cmd.exe /d /c "supabase start --network-id $network --agent no -x realtime,storage-api,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor,mailpit > `"$startLog`" 2>&1"
    } else {
      & supabase start --network-id $network --agent no -x realtime,storage-api,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor,mailpit *> $startLog
    }
    if($LASTEXITCODE -ne 0){throw 'Local full stack failed to start (inspect fixture log)'}
  } else {
    & supabase db start --agent no
  }
  RequireExit 'Local schema replay'
  # Only the uniquely named local container can be targeted.
  $name = & docker inspect --format '{{.Name}}' $container
  RequireExit 'Fixture container identity'
  if($name -ne "/$container"){throw 'Unexpected container'}
  & docker cp (Join-Path $root 'tests/v2/security-catalog.sql') "${container}:/tmp/security-catalog.sql"
  RequireExit 'Copy V2 security catalog'
  & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/security-catalog.sql
  RequireExit 'V2 security catalog'
  if($WithSecurityAdvisors){
    & supabase db advisors --local --type security --level warn --fail-on warn --agent no
    RequireExit 'Local security advisors'
    Write-Output 'PASS: local security advisor warning/error gate.'
  }
  $p=[IO.File]::ReadAllText((Join-Path $root 'tests/v2/full-schema-prestate.sql'))
  if(!$SafetyUIOnly) {
  $s=[IO.File]::ReadAllText((Join-Path $root 'tests/v2/storage_contract.sql'))
  $s=$s -replace '(?m)^BEGIN;\r?\n',''
  $s=ReplaceOnce $s "sanction_type,starts_at,ends_at) VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','account_suspension',now(),now()+interval '1 day');" "sanction_type,starts_at,ends_at,reason,admin_note) VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','account_suspension',now(),now()+interval '1 day','spam','Synthetic test sanction');"
  $s=ReplaceOnce $s "INSERT INTO public.user_sanction_states VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd','active');" "WITH ev AS (INSERT INTO public.user_sanction_events(sanction_id,event_type) VALUES('dddddddd-dddd-4ddd-8ddd-dddddddddddd','imposed') RETURNING id) INSERT INTO public.user_sanction_states(sanction_id,state,last_event_id) SELECT 'dddddddd-dddd-4ddd-8ddd-dddddddddddd','active',id FROM ev;"
  $out=Join-Path $work 'full-schema-contract.sql'
  SaveText $out ($p+"`n"+$s)
  & docker cp $out "${container}:/tmp/full-contract.sql"
  RequireExit 'Copy contract'
  & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/full-contract.sql
  RequireExit 'Full schema storage contract'
  $semantic=Join-Path $work 'semantic-contract.sql'
  SaveText $semantic ($p+"`n"+[IO.File]::ReadAllText((Join-Path $root 'tests/v2/semantic-contract.sql')))
  & docker cp $semantic "${container}:/tmp/semantic-contract.sql"
  RequireExit 'Copy semantic contract'
  & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/semantic-contract.sql
  RequireExit 'Semantic vector storage contract'
  $cases=[IO.File]::ReadAllText((Join-Path $root 'tests/v2/question-extraction-smoke.json')) | ConvertFrom-Json
  $results=[IO.File]::ReadAllText((Join-Path $root 'tests/v2/question-extraction-smoke-result.json')) | ConvertFrom-Json
  $case64=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($cases.cases[0] | ConvertTo-Json -Depth 30 -Compress)))
  $result64=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($results.suggestions[0] | ConvertTo-Json -Depth 30 -Compress)))
  $settings="select set_config('rw.test.case',convert_from(decode('$case64','base64'),'UTF8'),true);`nselect set_config('rw.test.suggestion',convert_from(decode('$result64','base64'),'UTF8'),true);"
  $question=Join-Path $work 'question-contract.sql'
  SaveText $question ($p+"`n"+$settings+"`n"+[IO.File]::ReadAllText((Join-Path $root 'tests/v2/question-contract.sql')))
  & docker cp $question "${container}:/tmp/question-contract.sql"
  RequireExit 'Copy question contract'
  & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/question-contract.sql
  RequireExit 'Question suggestion contract'
  $counts = & docker exec $container psql -U postgres -d postgres -Atc "select count(*) from private.v2_posts; select count(*) from auth.users; select count(*) from private.v2_feature_gate where enabled;"
  RequireExit 'Rollback verification'
  if(($counts -join '|') -ne '0|0|0'){throw 'Unexpected test state or enabled gate'}
  }
  if($WithEmbeddings) {
    # Commit only synthetic fixtures in this disposable database, never hosted.
    $fixtureText=[IO.File]::ReadAllText((Join-Path $root 'tests/v2/semantic-contract.sql'))
    $marker='SET LOCAL ROLE service_role;'
    $i=$fixtureText.IndexOf($marker)
    if($i -lt 0){throw 'Worker seed anchor missing'}
    $seed=Join-Path $work 'worker-seed.sql'
    SaveText $seed ($p+"`n"+$fixtureText.Substring(0,$i)+"`nRESET ROLE;`nUPDATE private.v2_embedding_models SET enabled=true WHERE model_key='dragonkue/multilingual-e5-small-ko-v2@fcfc26bf355882620c48df58be112275bd756f50';`nCOMMIT;`n")
    & docker cp $seed "${container}:/tmp/worker-seed.sql"
    RequireExit 'Copy worker seed'
    & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/worker-seed.sql
    RequireExit 'Seed worker fixture'
    $worker=Join-Path $root 'scripts/v2-embedding-worker.py'
    $first=& python $worker --fixture-container $container --limit 10
    RequireExit 'Real embedding worker'
    $first | Write-Output
    $stats=$first | ConvertFrom-Json
    if($stats.completed -ne 2 -or $stats.failed -ne 0){throw 'Expected exactly two real embeddings'}
    $second=& python $worker --fixture-container $container --limit 10
    RequireExit 'Worker idempotence'
    $second | Write-Output
    $stats=$second | ConvertFrom-Json
    if($stats.queued -ne 0 -or $stats.completed -ne 0 -or $stats.failed -ne 0){throw 'Worker repeated completed jobs'}
    $checks=& docker exec $container psql -U postgres -d postgres -Atc "select count(*) from private.v2_version_embeddings; select count(*) from private.v2_semantic_jobs where state='done'; select count(*) from private.v2_version_embeddings e cross join lateral public.v2_find_semantic_candidates(e.version_id,e.model_key) c where c.similarity between 0.0 and 1.00001; select count(*) from private.v2_semantic_suggestions;"
    RequireExit 'Real model vector search'
    if(($checks -join '|') -ne '2|2|2|0'){throw ('Unexpected real vector state: '+($checks -join '|'))}
    Write-Output 'PASS: actual local model -> DB job -> vector search; duplicate run produces no additional work.'
  }
  if($WithTopics) {
    if($WithEmbeddings){throw 'Run the two committed fixtures separately'}
    $seed=Join-Path $work 'topic-seed.sql'
    SaveText $seed ($p+"`n"+[IO.File]::ReadAllText((Join-Path $root 'tests/v2/topic-seed.sql')))
    & docker cp $seed "${container}:/tmp/topic-seed.sql"
    RequireExit 'Copy topic seed'
    & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/topic-seed.sql
    RequireExit 'Topic seed'
    $worker=Join-Path $root 'scripts/v2-topic-worker.mjs'
    $first=& node $worker --fixture-container $container
    RequireExit 'Topic snapshot worker'
    $first | Write-Output
    $stats=$first | ConvertFrom-Json
    if($stats.completed -ne 2 -or $stats.failed -ne 0){throw 'Expected two new topic snapshots'}
    $second=& node $worker --fixture-container $container
    RequireExit 'Repeated topic worker'
    $second | Write-Output
    if(($second | ConvertFrom-Json).pending -ne 0){throw 'Repeated topic work'}
    # Compare the optimized public response with the exact preceding migration.
    $legacy=[IO.File]::ReadAllText((Join-Path $root 'supabase/migrations/20261212163100_v2_browse_ui.sql'))
    $start=$legacy.IndexOf('CREATE FUNCTION public.v2_browse(')
    $end=$legacy.IndexOf('CREATE FUNCTION public.v2_my_handle()', $start)
    if($start -lt 0 -or $end -le $start){throw 'Browse reference anchor changed'}
    $reference=$legacy.Substring($start,$end-$start).Replace('CREATE FUNCTION public.v2_browse(','CREATE FUNCTION private.rw_browse_reference(')
    $eq=Join-Path $work 'browse-equivalence.sql'
    SaveText $eq ('BEGIN;'+[char]10+$reference+[char]10+[IO.File]::ReadAllText((Join-Path $root 'tests/v2/browse-equivalence.sql')))
    & docker cp $eq "${container}:/tmp/browse-equivalence.sql"
    RequireExit 'Copy browse equivalence'
    & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/browse-equivalence.sql
    RequireExit 'Browse equivalence'
    & docker cp (Join-Path $root 'tests/v2/proposal-review-contract.sql') "${container}:/tmp/proposal-review-contract.sql"
    RequireExit 'Copy proposal review test'
    & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/proposal-review-contract.sql
    RequireExit 'Proposal review test'
    & docker cp (Join-Path $root 'tests/v2/home-visuals-contract.sql') "${container}:/tmp/home-visuals-contract.sql"
    RequireExit 'Copy home visuals test'
    & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/home-visuals-contract.sql
    RequireExit 'Home visuals test'
    if($WithRecovery){
      if($WithUI -or $WithLoad -or $WithPipeline){throw 'Recovery must run as a separate DB-only fixture'}
      & (Join-Path $root 'scripts/verify-v2-native-recovery.ps1') -Container $container
      RequireExit 'Recovery rehearsal'
    }
    if(!$SafetyUIOnly) {
    & docker cp (Join-Path $root 'tests/v2/community-contract.sql') "${container}:/tmp/community-contract.sql"
    RequireExit 'Copy community contract'
    & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/community-contract.sql
    RequireExit 'Community contract'
    & docker cp (Join-Path $root 'tests/v2/discovery-contract.sql') "${container}:/tmp/discovery-contract.sql"
    RequireExit 'Copy discovery contract'
    & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/discovery-contract.sql
    RequireExit 'Discovery contract'
    & docker cp (Join-Path $root 'tests/v2/declaration-taste-contract.sql') "${container}:/tmp/declaration-taste-contract.sql"
    RequireExit 'Copy declaration and taste contract'
    & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/declaration-taste-contract.sql
    RequireExit 'Declaration and taste contract'
    & docker cp (Join-Path $root 'tests/v2/rf1-input-contract.sql') "${container}:/tmp/rf1-input-contract.sql"
    RequireExit 'Copy recommendation contract'
    & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/rf1-input-contract.sql
    RequireExit 'Recommendation contract'
    & docker cp (Join-Path $root 'tests/v2/free-text-search-contract.sql') "${container}:/tmp/free-text-search-contract.sql"
    RequireExit 'Copy free-text search contract'
    & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/free-text-search-contract.sql
    RequireExit 'Free-text search contract'
    & docker cp (Join-Path $root 'tests/v2/assisted-reports-contract.sql') "${container}:/tmp/assisted-reports-contract.sql"
    RequireExit 'Copy assisted reports contract'
    & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/assisted-reports-contract.sql
    RequireExit 'Assisted reports contract'
    }
    if($WithWorkerDocker){
      if($WithUI -or $WithPipeline -or $WithWorkerRuntime -or $WithLoad -or $WithRecovery -or $SafetyUIOnly){throw 'Use an independent worker Docker fixture'}
      $statusFile=Join-Path $work 'worker-status.json'
      if($windowsHost){ & cmd.exe /d /c "supabase status -o json --agent no > `"$statusFile`" 2>nul" }
      else { & supabase status -o json --agent no 2>$null | Set-Content -LiteralPath $statusFile -Encoding utf8 }
      RequireExit 'Worker local status'
      $localStatus=[IO.File]::ReadAllText($statusFile)|ConvertFrom-Json
      Remove-Item -LiteralPath $statusFile
      if($localStatus.API_URL -notmatch '^http://(127\.0\.0\.1|localhost):55421/?$' -or !$localStatus.SERVICE_ROLE_KEY){throw 'Local worker endpoint missing'}
      $secret=Join-Path $work 'worker-fixture-key'
      SaveText $secret $localStatus.SERVICE_ROLE_KEY
      # Synthetic local key only. No hosted secret or Docker socket is mounted.
      if(!$windowsHost){ & chmod 644 $secret; RequireExit 'Fixture key permissions' }
      $kong="supabase_kong_$id"
      if((& docker inspect --format '{{.Name}}' $kong) -ne "/$kong"){throw 'Wrong Kong fixture'}
      $tag="rankingwiki-v2-worker-test:$id"
      try{
        & docker build --target embedding -f (Join-Path $root 'Dockerfile.v2-worker') -t $tag $root
        RequireExit 'CPU worker image build'
        & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "UPDATE private.v2_embedding_models SET enabled=true WHERE model_key='dragonkue/multilingual-e5-small-ko-v2@fcfc26bf355882620c48df58be112275bd756f50'; DELETE FROM private.v2_topic_snapshots;"
        RequireExit 'Worker fixture preparation'
        foreach($batch in @(1,2)){
          foreach($role in @('embedding','topic')){
            $out=& docker run --rm --network "container:$kong" --read-only --tmpfs /tmp:rw,noexec,nosuid,size=128m,mode=1777 --cap-drop ALL --security-opt no-new-privileges --cpus 2 --memory 2g --mount "type=bind,src=$secret,dst=/run/secrets/rw_service_key,readonly" -e RW_V2_RUNTIME_ENABLED=1 -e RW_V2_LOCAL_RUNTIME_TEST=1 -e RW_V2_SUPABASE_URL=http://127.0.0.1:8000 $tag --role $role --once
            RequireExit 'Container worker HTTP cycle'
            $out|Write-Output
            $stats=$out|ConvertFrom-Json
            $expected=if($batch -eq 2){0}elseif($role -eq 'embedding'){4}else{2}
            if($stats.state -ne 'ok' -or $stats.completed -ne $expected){throw 'Unexpected worker Docker batch'}
          }
        }
        $state=& docker exec $container psql -U postgres -d postgres -Atc "select count(*) from private.v2_version_embeddings; select count(*) from private.v2_topic_snapshots;"
        RequireExit 'Container worker DB state'
        if(($state -join '|') -ne '4|2'){throw 'Worker DB state mismatch'}
        Write-Output 'PASS: Docker CPU model and ranking worker through real HTTP RPC, repeat idempotence.'
      }finally{
        Remove-Item -LiteralPath $secret -ErrorAction SilentlyContinue
        & docker image rm $tag | Out-Null
      }
    }
    if($WithWorkerRuntime){
      if($WithUI -or $WithPipeline -or $WithLoad -or $WithRecovery){throw 'Runtime rehearsal needs its own disposable DB'}
      & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "UPDATE private.v2_embedding_models SET enabled=true WHERE model_key='dragonkue/multilingual-e5-small-ko-v2@fcfc26bf355882620c48df58be112275bd756f50'; DELETE FROM private.v2_topic_snapshots;"
      RequireExit 'Prepare isolated runtime fixture'
      $runtime=Join-Path $root 'scripts/v2-runtime.py'
      foreach($role in @('embedding','topic')){
        $out=& python $runtime --role $role --once --fixture-container $container
        RequireExit 'Runtime worker'
        $out|Write-Output
        $stats=$out|ConvertFrom-Json
        $expected=if($role -eq 'embedding'){4}else{2}
        if($stats.state -ne 'ok' -or $stats.completed -ne $expected){throw 'Unexpected runtime first batch'}
      }
      foreach($role in @('embedding','topic')){
        $out=& python $runtime --role $role --once --fixture-container $container
        RequireExit 'Runtime repeat'
        $out|Write-Output
        $stats=$out|ConvertFrom-Json
        if($stats.state -ne 'ok' -or $stats.completed -ne 0){throw 'Duplicate runtime work'}
      }
      Write-Output 'PASS: independent runtime roles, actual embeddings and topic rebuild, idempotent rerun.'
    }
    if($WithPipeline) {
      if($WithUI){throw 'Run pipeline without browser fixture'}
      & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c "UPDATE private.v2_embedding_models SET enabled=true WHERE model_key='dragonkue/multilingual-e5-small-ko-v2@fcfc26bf355882620c48df58be112275bd756f50';"
      RequireExit 'Enable model in disposable fixture'
      $cycle=Join-Path $root 'scripts/v2-worker-cycle.py'
      $cycleOut=& python $cycle --fixture-container $container --limit 10
      RequireExit 'First worker cycle'
      $cycleOut | Write-Output
      $stats=$cycleOut | ConvertFrom-Json
      if($stats.state -ne 'ok' -or $stats.embedding.completed -ne 4 -or $stats.topics.completed -ne 0){throw 'Unexpected first cycle counts'}
    }
    if($WithLoad){
      if(!$WithUI -or !$WithDockerApp -or $SafetyUIOnly -or $DiscoveryUIOnly -or $WithPipeline){throw 'Use -WithTopics -WithUI -WithDockerApp -WithLoad'}
      & docker cp (Join-Path $root 'tests/v2/load-seed.sql') "${container}:/tmp/load-seed.sql"
      RequireExit 'Copy load seed'
      & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/load-seed.sql
      RequireExit 'Seed 10k posts'
    }
    if($Preview){
      & docker cp (Join-Path $root 'tests/v2/design-preview-seed.sql') "${container}:/tmp/design-preview-seed.sql"
      RequireExit 'Copy design preview content'
      & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/design-preview-seed.sql
      RequireExit 'Seed synthetic design preview'
      & node $worker --fixture-container $container
      RequireExit 'Build design preview snapshots'
    }
    if($WithUI) {
      $statusFile=Join-Path $work 'local-status.json'
      if($windowsHost) {
        & cmd.exe /d /c "supabase status -o json --agent no > `"$statusFile`" 2>nul"
      } else {
        & supabase status -o json --agent no 2>$null | Set-Content -LiteralPath $statusFile -Encoding utf8
      }
      RequireExit 'Local status'
      $localStatus=[IO.File]::ReadAllText($statusFile) | ConvertFrom-Json
      Remove-Item -LiteralPath $statusFile
      if($localStatus.API_URL -notmatch '^http://(127\.0\.0\.1|localhost):55421/?$'){throw 'Unexpected local API URL'}
      $env:NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:55421'
      $env:NEXT_PUBLIC_SUPABASE_ANON_KEY=$localStatus.ANON_KEY
      $env:SUPABASE_SERVICE_ROLE_KEY=$localStatus.SERVICE_ROLE_KEY
      if(!$env:NEXT_PUBLIC_SUPABASE_ANON_KEY -or !$env:SUPABASE_SERVICE_ROLE_KEY){throw 'Local auth keys missing'}
      $env:NEXT_PUBLIC_SITE_URL='http://127.0.0.1:3047'
      $env:RANKINGWIKI_V2_ENABLED='1'
      # Exercise starter engagement only for the full isolated browser run.
      $withStarterBrowser=$WithDockerApp -and !$Preview -and !$SafetyUIOnly -and !$DiscoveryUIOnly -and !$WithLoad
      $env:RW_V2_STARTER_PREVIEW=if($withStarterBrowser){'1'}else{'0'}
      $env:RW_V2_STARTER_DB_READS=$env:RW_V2_STARTER_PREVIEW
      $env:RW_UI_FIXTURE_CONTAINER=$container
      $env:ADMIN_BOOTSTRAP_EMAIL=''
      $env:NEXT_TELEMETRY_DISABLED='1'
      if($windowsHost) {
        $env:RW_PLAYWRIGHT_MODULE=Join-Path $env:TEMP 'rankingwiki-v2-browser-tools/node_modules/playwright'
        $env:RW_CHROME_PATH=Join-Path $env:LOCALAPPDATA 'ms-playwright/chromium-1243/chrome-win64/chrome.exe'
      }
      if(!$env:RW_PLAYWRIGHT_MODULE -or !(Test-Path $env:RW_PLAYWRIGHT_MODULE)){throw 'Local browser dependencies missing'}
      if($env:RW_CHROME_PATH -and !(Test-Path $env:RW_CHROME_PATH)){throw 'Local Chromium missing'}
      $portCheck=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,3047)
      try { $portCheck.Start() } catch { throw 'Local test port occupied' } finally { $portCheck.Stop() }
      $app=$null
      $dockerApp="rankingwiki-v2-app-$id"
      $image="rankingwiki-v2-test:$id"
      try {
        if($WithDockerApp){
          # Archive only committed source; no host env, build caches or credentials.
          $context=Join-Path $work 'app-source'
          New-Item -ItemType Directory -Path $context | Out-Null
          $archive=Join-Path $work 'source.tar'
          & git -C $root archive --format=tar --output=$archive HEAD
          RequireExit 'Archive committed app'
          & tar -xf $archive -C $context
          RequireExit 'Extract app context'
          & docker build -f (Join-Path $context 'Dockerfile.v2-test') --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY -t $image $context
          RequireExit 'Docker production build'
          $env:RW_FIXTURE_KONG="supabase_kong_$id"
          $env:RW_V2_VISUAL_PREVIEW=if($Preview){'1'}else{'0'}
          $env:RANKINGWIKI_V2_RF1_ENABLED='0'
          $env:RANKINGWIKI_V2_SEMANTIC_SEARCH_ENABLED='0'
          & docker run -d --name $dockerApp --label "rankingwiki.fixture=$id" --network $network -p 127.0.0.1:3047:3047 --cap-drop ALL --security-opt no-new-privileges --env NEXT_PUBLIC_SUPABASE_URL --env NEXT_PUBLIC_SUPABASE_ANON_KEY --env NEXT_PUBLIC_SITE_URL --env SUPABASE_SERVICE_ROLE_KEY --env RANKINGWIKI_V2_ENABLED --env RANKINGWIKI_V2_RF1_ENABLED --env RANKINGWIKI_V2_SEMANTIC_SEARCH_ENABLED --env RW_FIXTURE_KONG --env RW_V2_VISUAL_PREVIEW --env RW_V2_STARTER_PREVIEW --env RW_V2_STARTER_DB_READS --env ADMIN_BOOTSTRAP_EMAIL $image
          RequireExit 'Start Docker app'
        } else {
          $appLog=Join-Path $work 'next-app.log'
          $appErr=Join-Path $work 'next-app-error.log'
          $app=Start-Process -FilePath 'node' -ArgumentList @('node_modules/next/dist/bin/next','dev','-H','127.0.0.1','-p','3047') -WorkingDirectory $root -PassThru -RedirectStandardOutput $appLog -RedirectStandardError $appErr
        }
        $ready=$false
        for($i=0;$i -lt 45;$i++) {
          if($app -and $app.HasExited){throw 'Next app exited'}
          try {$r=Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3047/api/v2/browse' -TimeoutSec 5; if($r.StatusCode -eq 200){$ready=$true;break}}catch{}
          Start-Sleep -Seconds 1
        }
        if(!$ready){
          if($WithDockerApp){ & docker logs --tail 30 $dockerApp } else { Get-Content $appErr -Tail 10 }
          throw 'Next app not ready'
        }
        if($WithDockerApp){ Write-Output 'PASS: production Next.js image connected to isolated Supabase fixture.' }
        if($Preview){
          $keepPreview=$true
          Write-Output "PREVIEW_READY http://127.0.0.1:3047/v2 fixture=$id"
          return
        }
        if($WithLoad){ & node (Join-Path $root 'scripts/verify-v2-http-load.mjs') } elseif($SafetyUIOnly){ & node (Join-Path $root 'scripts/verify-v2-browser.mjs') --safety-only } elseif($DiscoveryUIOnly){ & node (Join-Path $root 'scripts/verify-v2-browser.mjs') --discovery-only } else { & node (Join-Path $root 'scripts/verify-v2-browser.mjs') }
        RequireExit 'Browser authentication and UI integration'
      } finally {
        if($WithDockerApp -and !$keepPreview){
          $owner=& docker inspect --format '{{index .Config.Labels "rankingwiki.fixture"}}' $dockerApp 2>$null
          if($LASTEXITCODE -eq 0 -and $owner -eq $id){ & docker rm -f $dockerApp | Out-Null }
          & docker image rm $image 2>$null | Out-Null
        } elseif($app -and !$app.HasExited){
          if($windowsHost){ & taskkill.exe /PID $app.Id /T /F | Out-Null }
          else { & pkill -TERM -P $app.Id; Stop-Process -Id $app.Id -ErrorAction SilentlyContinue }
        }
      }
    }

    if($WithLoad){ Write-Output 'PASS: isolated HTTP load fixture.'; return }
    & docker cp (Join-Path $root 'tests/v2/topic-withdraw.sql') "${container}:/tmp/topic-withdraw.sql"
    RequireExit 'Copy withdrawal test'
    & docker exec $container psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/topic-withdraw.sql
    RequireExit 'Topic withdrawal and stale result rejection'
    if($WithPipeline) {
      $cycleOut=& python $cycle --fixture-container $container --limit 10
      RequireExit 'Worker cycle after withdrawal'
      $cycleOut | Write-Output
      $stats=$cycleOut | ConvertFrom-Json
      if($stats.state -ne 'ok' -or $stats.embedding.completed -ne 0 -or $stats.topics.completed -ne 1){throw 'Unexpected withdrawal cycle counts'}
      $check=& docker exec $container psql -U postgres -d postgres -Atc "select count(*) from private.v2_version_embeddings;"
      RequireExit 'Hidden embedding cleanup'
      if($check -ne '3'){throw 'Expected three remaining embeddings'}
      $cycleOut=& python $cycle --fixture-container $container --limit 10
      RequireExit 'Repeat worker cycle'
      $cycleOut | Write-Output
      $stats=$cycleOut | ConvertFrom-Json
      if($stats.state -ne 'ok' -or $stats.embedding.queued -ne 0 -or $stats.embedding.completed -ne 0 -or $stats.topics.pending -ne 0){throw 'Duplicate cycle work'}
      Write-Output 'PASS: combined local worker cycle, hidden embedding cleanup and no duplicate work.'
      $third='{"completed":1}'
    } else {
      $third=& node $worker --fixture-container $container
      RequireExit 'Recompute after withdrawal'
    }
    $third | Write-Output
    if(($third | ConvertFrom-Json).completed -ne 1){throw 'Expected changed topic only'}
    $state=& docker exec $container psql -U postgres -d postgres -Atc "select public.v2_get_topic(id)->>'state' from private.v2_topics where question->>'intent'='overall preference';"
    RequireExit 'Recomputed topic state'
    if($state -ne 'provisional'){throw 'Expected provisional state after withdrawal'}
    Write-Output 'PASS: publish, confirmed topic, author selection, actual JS snapshot, stale rejection, withdrawal, recomputation.'
  }
  if($SafetyUIOnly){ Write-Output 'PASS: targeted browser fixture replay.' } else { Write-Output 'PASS: RankingWiki-only historical replay and full-schema storage contract.' }
} finally {
  Set-Location $previous
  if((Test-Path $work) -and !$keepPreview){
    # The generated project ID is never a real user project.
    & supabase stop --project-id $id --no-backup --agent no
    if($LASTEXITCODE -ne 0){Write-Warning "Check local fixture cleanup: $id"}
  }
}
