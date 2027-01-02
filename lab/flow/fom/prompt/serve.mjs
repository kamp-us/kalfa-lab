import { existsSync, mkdirSync, lstatSync, readFileSync, readdirSync, readlinkSync, renameSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { Effect } from 'effect'
import { live } from './live.mjs'

// Keep the socket path short even if the checkout is deeply nested. No TCP,
// shared users or background daemon: explicitly start and stop this process.
// Both a terminal and its shell wrapper can signal the same process. Keep
// the listeners through finalization, including while Programs are opening.
const stop = new AbortController()
for (const signal of ['SIGINT','SIGTERM','SIGHUP']) process.on(signal, () => stop.abort())
const [directory, script] = process.argv.slice(2).map(path => resolve(path))
process.umask(0o077)
mkdirSync(directory, {recursive:true, mode:0o700})
const info = lstatSync(directory)
if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & 0o077) {
  throw Error('Choose a private room directory owned by you (mode 700).')
}
process.chdir(directory)
const old = 'fabsh lab room 1\n', marker = 'fabsh lab room 2\n'
if (!readdirSync('.').length) writeFileSync('.fabsh',marker,{flag:'wx'})
const version = () => readFileSync('.fabsh','utf8')
if (![old,marker].includes(version())) throw Error('Choose a fresh room directory.')
function locked() { throw Error(`Room already locked: ${directory}. Only one room process can write here.`) }

// Hold a process-owned file lock until all Program scopes have closed. No
// state lives in SQLite. The kernel releases the lock even after SIGKILL.
// Never unlink the lock file: a new inode would allow two concurrent writers.
const lease = new DatabaseSync('.lease')
try {
  try { lease.exec('BEGIN EXCLUSIVE') }
  catch (cause) {
    if (cause.errcode === 5) locked() // SQLITE_BUSY
    throw cause
  }
  // Old servers acquire .writer with mkdir. An atomic link reserves that
  // name too, but unlike an old writer directory it identifies an interrupted
  // upgrade. Only the exclusive lease holder can finish that upgrade.
  const writer = lstatSync('.writer',{throwIfNoEntry:false})
  const reservation = writer?.isSymbolicLink() && readlinkSync('.writer') === '.fabsh'
  const legacy = version() === old
  if (legacy && !reservation) {
    try { symlinkSync('.fabsh','.writer') } catch (cause) {
      if (cause.code === 'EEXIST') locked()
      throw cause
    }
  } else if (!writer) mkdirSync('.writer')
  else if (!reservation && (!writer.isDirectory() || readdirSync('.writer').length)) locked()
  try {
    if (existsSync('room.sock')) {
      if (!lstatSync('room.sock').isSocket()) throw Error('Expected a room socket at room.sock')
      unlinkSync('room.sock')
    }
    if (legacy && existsSync('.fabsh.next') && readFileSync('.fabsh.next','utf8') !== marker) {
      throw Error('Incomplete room marker')
    }
    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const submit = yield* live(directory,script)
      // Only publish v2 after accepting the saved job. Keep the reservation
      // until the Programs close, including when a v1 job is refused.
      if (legacy) {
        if (!existsSync('.fabsh.next')) writeFileSync('.fabsh.next',marker,{flag:'wx'})
        renameSync('.fabsh.next','.fabsh')
      }
      if (!stop.signal.aborted) yield* Effect.promise(() => serve(submit,stop.signal))
    })))
  } finally {
    if (legacy || reservation) unlinkSync('.writer')
    else rmdirSync('.writer')
  }
} finally { lease.close() }

async function serve(submit,signal) {
  const sockets = new Set()
  let tail = Promise.resolve()
  const server = createServer(socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    const input = createInterface({input:socket, crlfDelay:Infinity})
    input.on('error', () => socket.destroy())
    input.on('line', line => {
      if (signal.aborted) return
      // One room, one writer. A closed prompt cannot cancel an accepted line.
      tail = tail.then(async () => {
        let reply, afterReply
        try {
          reply = await submit(JSON.parse(line), work => { afterReply = work })
        } catch (error) {
          reply = {kind:'error', message:error.message}
        }
        if (socket.writable) socket.write(JSON.stringify(reply)+'\n')
        // Only the saved operation result goes to the caller. Drain its
        // events on the same writer, even when that caller disconnected.
        if (afterReply) {
          try { await afterReply() }
          catch (error) { console.error(`Event delivery: ${error.message}`) }
        }
      })
    })
  })
  server.listen('./room.sock')
  await once(server,'listening')
  if (!signal.aborted) {
    console.log('ready')
    await once(signal,'abort')
  }
  const closed = new Promise(resolve => server.close(resolve))
  for (const socket of sockets) socket.destroy()
  await closed
  await tail
}
