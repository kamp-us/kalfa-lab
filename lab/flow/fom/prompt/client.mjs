import { once } from 'node:events'
import { createConnection } from 'node:net'
import { createInterface } from 'node:readline'

const [directory, mode, path] = process.argv.slice(2)
const terminal = Boolean(process.stdin.isTTY && process.stdout.isTTY)
let socket, prompt
try {
  process.chdir(directory)
  socket = createConnection('./room.sock')
  await once(socket,'connect')
  const replies = createInterface({input:socket,crlfDelay:Infinity})[Symbol.asyncIterator]()
  socket.on('error', () => socket.destroy())
  socket.on('close', () => prompt?.close())
  async function submit(command) {
    socket.write(JSON.stringify(command)+'\n')
    const reply = await replies.next()
    if (reply.done) throw Error('Lost the room before receiving an answer. For a Save, check ./fabsh --answers DIR before repeating it.')
    return JSON.parse(reply.value)
  }
  if (mode === '--answers') {
    const rows = await submit({op:'answers'})
    if (!Array.isArray(rows)) throw Error(rows.message ?? 'Could not check the room’s Save history')
    if (!process.stdout.isTTY) console.log(JSON.stringify(rows))
    else if (!rows.length) console.log('No recorded Saves in this room.')
    else rows.forEach(({book,text,reply},index) => {
      const outcome = reply.kind === 'saved' ? `Saved note ${reply.id}` : render(reply)
      console.log(`${index+1}. @${book}:save --text ${JSON.stringify(text)} → ${outcome}`)
    })
  } else if (mode === '--scan') {
    const reply = await submit({op:'scan',path})
    console.log(JSON.stringify(reply))
    if (reply.kind === 'error') process.exitCode = 1
  } else {
    prompt = createInterface({input:process.stdin, output:process.stdout, terminal, prompt:'fabsh> ', crlfDelay:Infinity})
    if (terminal) prompt.prompt()
    else console.error('connected')
    for await (const text of prompt) {
      if (text.trim()) {
        const reply = await submit({op:'line',text})
        console.log(terminal ? render(reply) : JSON.stringify(reply))
      }
      if (terminal) prompt.prompt()
    }
  }
} catch (error) {
  console.error(['ENOENT','ECONNREFUSED'].includes(error.code) ? `No running room at ${directory}. Start it with ./fabsh --serve DIR.` : error.message)
  process.exitCode = 1
} finally {
  prompt?.close()
  socket?.end()
}

function render(reply) {
  switch (reply.kind) {
    case 'started': return `Started @${reply.alias}` + (reply.book ? ` with @${reply.book}` : '')
    case 'saved': return `Saved note ${reply.id} in @${reply.book}`
    case 'found': return reply.notes.map(({id,text}) => `${id}: ${JSON.stringify(text)}`).join('\n') || 'No matches'
    case 'refused': return reply.error
    case 'unknown': return `Unconfirmed (${reply.reason}). No retry sent.`
    default: return (reply.column ? `Column ${reply.column}: ` : '') + reply.message
  }
}
