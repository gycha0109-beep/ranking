import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const name = 'rankingwiki-v2-test-' + randomBytes(8).toString('hex')
const image = 'postgres:17.11'
const migration = 'supabase/migrations/20261212143538_v2_personal_ranking_storage.sql'
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))
let created = false

function docker(args, { quiet = false, check = true } = {}) {
  const result = spawnSync('docker', args, { cwd: root, encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024 })
  if (!quiet || (check && result.status !== 0)) {
    if (result.stdout) process.stdout.write(result.stdout)
    if (result.stderr) process.stderr.write(result.stderr)
  }
  if (check && (result.error || result.status !== 0)) throw new Error('Docker fixture operation failed: ' + args[0])
  return result
}

try {
  docker(['image', 'inspect', image], { quiet: true })
  docker(['run', '--pull=never', '--rm', '-d', '--name', name, '--network', 'none', '-e', 'POSTGRES_PASSWORD=fixture-only', image], { quiet: true })
  created = true
  let ready = false
  for (let i = 0; i < 30; i++) {
    if (docker(['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], { quiet: true, check: false }).status === 0) { ready = true; break }
    await sleep(1000)
  }
  if (!ready) throw new Error('Fixture DB did not become ready')
  const paths = ['tests/v2/storage_fixture.sql', migration, 'tests/v2/storage_contract.sql']
  for (let i = 0; i < paths.length; i++) {
    const remote = '/tmp/v2-' + i + '.sql'
    docker(['cp', resolve(root, paths[i]), name + ':' + remote], { quiet: true })
    docker(['exec', name, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-f', remote])
  }
  console.log('PASS: isolated PostgreSQL 17.11 storage contract')
} finally {
  if (created) docker(['rm', '-f', name], { quiet: true, check: false })
}
