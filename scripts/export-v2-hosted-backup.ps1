# Run in the owner's local Windows terminal, not in CI or a shared workspace.
# Exports only: no migrations, role changes, password resets, or production restore.
# Uses the already-authenticated Supabase CLI 2.82.0 on this PC.
$ErrorActionPreference='Stop'
$ref='yjdubukqkcvkymabskzd'
$root=Join-Path $env:LOCALAPPDATA 'RankingWiki-PrivateRecovery'
$work=Join-Path $root ('hosted-backup-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'-'+[guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $work -Force | Out-Null
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $work /inheritance:r /grant:r "*${sid}:(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
if($LASTEXITCODE){throw 'Private backup folder ACL failed'}
$previous=Get-Location
try{
 Set-Location $work
 & supabase init --agent no --yes
 if($LASTEXITCODE){throw 'CLI init failed'}
 & supabase link --project-ref $ref --agent no --yes
 if($LASTEXITCODE){throw 'CLI link failed'}
 if((Get-Content 'supabase/.temp/project-ref' -Raw).Trim() -ne $ref){throw 'Incorrect source project'}
 $parts=[ordered]@{
  roles=@('--role-only')
  schema=@()
  data=@('--data-only','--use-copy','-x','storage.buckets_vectors','-x','storage.vector_indexes')
  'history-schema'=@('--schema','supabase_migrations')
  'history-data'=@('--schema','supabase_migrations','--data-only','--use-copy')
 }
 $manifest=@()
 foreach($part in $parts.Keys){
  $file=Join-Path $work ($part+'.sql')
  $log=Join-Path $work ($part+'.log')
  $arguments=@('db','dump','--linked','--agent','no','-f',$file)+$parts[$part]
  $line='supabase '+(($arguments|ForEach-Object {'"'+$_+'"'}) -join ' ')+' > "'+$log+'" 2>&1'
  Write-Host "Exporting $part"
  & cmd.exe /d /c $line
  if($LASTEXITCODE){throw "$part export failed; inspect the private log locally"}
  if(!(Test-Path -LiteralPath $file)){throw "Missing $part"}
  $item=Get-Item -LiteralPath $file
  if(!$item.Length){throw "Empty $part"}
  $manifest+=[pscustomobject]@{file=$item.Name;bytes=$item.Length;sha256=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()}
  Write-Host "$part exported ($($item.Length) bytes)"
 }
 $manifest | ConvertTo-Json -Depth 3 | Set-Content -LiteralPath (Join-Path $work 'manifest.json') -Encoding UTF8
 Write-Host "EXPORT PASS: $work"
 Write-Host 'Restore verification is separate; never import into the source project.'
}finally{Set-Location $previous}
