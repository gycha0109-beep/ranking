# Rebuild a disposable RankingWiki-only development schema and exercise V2 storage.
# No hosted DB URLs, linked project or credentials are used.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$id = 'rankingwiki-v2-replay-' + [guid]::NewGuid().ToString('N').Substring(0,10)
$work = Join-Path ([IO.Path]::GetTempPath()) $id
$container = "supabase_db_$id"
$utf8 = [Text.UTF8Encoding]::new($false)
$previous = Get-Location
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
  & supabase db start --agent no
  RequireExit 'Local schema replay'
  # Only the uniquely named local container can be targeted.
  $name = & docker inspect --format '{{.Name}}' $container
  RequireExit 'Fixture container identity'
  if($name -ne "/$container"){throw 'Unexpected container'}
  $p=[IO.File]::ReadAllText((Join-Path $root 'tests/v2/full-schema-prestate.sql'))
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
  $counts = & docker exec $container psql -U postgres -d postgres -Atc "select count(*) from private.v2_posts; select count(*) from auth.users; select count(*) from private.v2_feature_gate where enabled;"
  RequireExit 'Rollback verification'
  if(($counts -join '|') -ne '0|0|0'){throw 'Unexpected test state or enabled gate'}
  Write-Output 'PASS: RankingWiki-only historical replay and full-schema storage contract.'
} finally {
  Set-Location $previous
  if(Test-Path $work){
    # The generated project ID is never a real user project.
    & supabase stop --project-id $id --no-backup --agent no
    if($LASTEXITCODE -ne 0){Write-Warning "Check local fixture cleanup: $id"}
  }
}
