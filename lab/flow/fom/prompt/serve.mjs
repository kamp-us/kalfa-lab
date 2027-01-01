import { mkdirSync, lstatSync, readFileSync, readdirSync, rmdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { Effect } from 'effect'
import { live } from './live.mjs'

// Keep the socket path short even if the checkout is deeply nested. No TCP,
// shared users or background daemon: explicitly start and stop this process.
const [directory, script] = process.argv.slice(2).map(path => resolve(path))
process.umask(0o077)
mkdirSync(directory, {recursive:true, mode:0o700})
const info = lstatSync(directory)
if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & 0o077) {
  throw Error('Choose a private room directory owned by you (mode 700).')
}
process.chdir(directory)
const marker = 'fabsh lab room 1\n'
if (!readdirSync('.').length) writeFileSync('.fabsh',marker,{flag:'wx'})
if (readFileSync('.fabsh','utf8') !== marker) throw Error('Choose a fresh room directory.')
mkdirSync('.writer')
try {
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const submit = yield* live(directory,script)
    yield* Effect.promise(() => serve(submit))
  })))
} finally { rmdirSync('.writer') }

async function serve(submit) {
  const sockets = new Set()
  let tail = Promise.resolve()
  let stopping = false
  const server = createServer(socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    const input = createInterface({input:socket, crlfDelay:Infinity})
    input.on('error', () => socket.destroy())
    input.on('line', line => {
      if (stopping) return
      // One room, one writer. A closed prompt cannot cancel an accepted line.
      tail = tail.then(async () => {
        let reply
        try {
          reply = await submit(JSON.parse(line))
        } catch (error) {
          reply = {kind:'error', message:error.message}
        }
        if (socket.writable) socket.write(JSON.stringify(reply)+'\n')
      })
    })
  })
  server.listen('./room.sock')
  await once(server,'listening')
  const stopped = new Promise(resolve => {
    const stop = () => {
      if (stopping) return
      stopping = true
      server.close(resolve)
      for (const socket of sockets) socket.destroy()
    }
    process.once('SIGTERM',stop)
    process.once('SIGINT',stop)
  })
  console.log('ready')
  await stopped
  await tail
}
