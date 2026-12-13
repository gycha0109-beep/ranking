# PostgreSQL native backup rehearsal against only a disposable DB fixture.
param([Parameter(Mandatory)][string]$Container)
$ErrorActionPreference='Stop'
if($Container -notmatch '^supabase_db_(rankingwiki-v2-replay-[a-f0-9]{10})$'){throw 'Disposable fixture required'}
$id=$Matches[1]
$volume="$id-native-restored"
$helper="$id-native-import"
$target="$id-native-recovery"
$archive=Join-Path (Join-Path ([IO.Path]::GetTempPath()) $id) 'native-backup.tar'
$root=Split-Path -Parent $PSScriptRoot
function RequireExit([string]$Label){if($LASTEXITCODE){throw "$Label failed ($LASTEXITCODE)"}}
function Query([string]$C,[string]$Socket,[string]$Sql){
 $r=& docker exec -u postgres $C psql -h $Socket -U postgres -d postgres -Atq -v ON_ERROR_STOP=1 -c $Sql
 RequireExit 'Read fixture state'
 return ($r -join '|')
}
if((& docker inspect --format '{{.Name}}' $Container) -ne "/$Container"){throw 'Invalid source'}
$image=& docker inspect --format '{{.Image}}' $Container
RequireExit 'Read exact image'
$sql="select count(*) from auth.users; select count(*) from private.v2_posts; select count(*) from private.v2_post_entries; select count(*) from private.v2_topics; select count(*) from private.v2_topic_snapshots; select encode(sha256(convert_to(public.v2_browse('',24)::text,'UTF8')),'hex');"
$before=Query $Container '/var/run/postgresql' $sql
if($before -notmatch '^4\|4\|8\|2\|2\|[a-f0-9]{64}$'){throw 'Unexpected fixture counts'}
if((Query $Container '/var/run/postgresql' "select count(*) from pg_tablespace where spcname not in ('pg_default','pg_global')") -ne '0'){throw 'External tablespace found'}
if((Query $Container '/var/run/postgresql' "select count(*) from pg_roles where rolname='postgres' and rolreplication") -ne '1'){throw 'Existing backup privilege unavailable'}
if(@(& docker volume ls --format '{{.Name}}') -contains $volume){throw 'Restore volume exists'}
if(@(& docker ps -a --format '{{.Names}}') | Where-Object {$_ -in @($helper,$target)}){throw 'Recovery container exists'}
$created=$false
try{
 & docker cp (Join-Path $root 'scripts/v2-native-backup.sh') "${Container}:/tmp/rw-native-backup.sh"
 RequireExit 'Copy backup script'
 & docker exec -u postgres $Container sh /tmp/rw-native-backup.sh
 RequireExit 'Native backup and manifest verification'
 & docker cp "${Container}:/tmp/rw-native-backup.tar" $archive
 RequireExit 'Export archive'
 $expected=(& docker exec $Container sha256sum /tmp/rw-native-backup.tar).Split(' ')[0]
 RequireExit 'Source archive hash'
 $actual=(Get-FileHash -Algorithm SHA256 $archive).Hash.ToLowerInvariant()
 if($expected -ne $actual){throw 'Archive checksum mismatch'}
 & docker volume create --label "rankingwiki.fixture=$id" $volume | Out-Null
 RequireExit 'Create recovery volume'
 $created=$true
 & docker create --name $helper --label "rankingwiki.fixture=$id" --network none --user 0 --entrypoint sh --mount "type=volume,src=$volume,dst=/restore" $image -c 'tar -C /restore -xpf /tmp/backup.tar && chown postgres:postgres /restore && chmod 700 /restore' | Out-Null
 RequireExit 'Create importer'
 & docker cp $archive "${helper}:/tmp/backup.tar"
 RequireExit 'Copy archive to importer'
 & docker start -a $helper
 RequireExit 'Import into independent volume'
 & docker rm $helper | Out-Null
 RequireExit 'Remove importer'
 & docker run -d --name $target --label "rankingwiki.fixture=$id" --network none --user postgres --entrypoint postgres --mount "type=volume,src=$volume,dst=/var/lib/postgresql/data" $image -D /etc/postgresql -c data_directory=/var/lib/postgresql/data -c 'listen_addresses=' -c unix_socket_directories=/tmp -c ssl=off | Out-Null
 RequireExit 'Start isolated restored database'
 $ready=$false
 for($i=0;$i -lt 20;$i++){
  & docker exec $target pg_isready -h /tmp -U postgres -d postgres | Out-Null
  if($LASTEXITCODE -eq 0){$ready=$true;break}
  if((& docker inspect --format '{{.State.Running}}' $target) -ne 'true'){break}
  Start-Sleep -Seconds 1
 }
 if(!$ready){& docker logs --tail 20 $target;throw 'Restore not ready'}
 if((Query $target '/tmp' $sql) -ne $before){throw 'Restore count/hash mismatch'}
 & docker cp (Join-Path $root 'tests/v2/security-catalog.sql') "${target}:/tmp/security-catalog.sql"
 RequireExit 'Copy security catalog'
 & docker exec -u postgres $target psql -h /tmp -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/security-catalog.sql
 RequireExit 'Restored grants/RLS'
 Write-Output 'PASS: independent native restore, manifest and archive digest, data counts, public browse hash and security catalog.'
}finally{
 foreach($name in @($helper,$target)){
  if(@(& docker ps -a --format '{{.Names}}') -contains $name){
   $labels=(& docker inspect --format '{{json .Config.Labels}}' $name | Out-String)|ConvertFrom-Json
   if($labels.'rankingwiki.fixture' -eq $id){& docker rm -f $name | Out-Null}
  }
 }
 if($created){& docker volume rm $volume | Out-Null}
 if(Test-Path $archive){Remove-Item -LiteralPath $archive}
}
