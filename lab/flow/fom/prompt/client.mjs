import { once } from 'node:events'
import { createConnection } from 'node:net'
import { createInterface } from 'node:readline'

const [directory, mode, path, call] = process.argv.slice(2)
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
    if (reply.done) throw Error('Lost the room before receiving an answer. Check ./fabsh --answers DIR --all before repeating a call.')
    return JSON.parse(reply.value)
  }
  if (mode === '--questions' || mode === '--reply') {
    const response = await submit(mode === '--questions' ? {op:'questions'} : {op:'reply',id:path,text:call})
    console.log(process.stdout.isTTY ? render(response) : JSON.stringify(response))
    if (response.kind === 'error') process.exitCode = 1
  } else if (mode === '--answers') {
    const all = path === '--all'
    const rows = await submit({op:'answers',all})
    if (!Array.isArray(rows)) throw Error(rows.message ?? 'Could not check the room’s history')
    if (!process.stdout.isTTY) console.log(JSON.stringify(rows))
    else if (!rows.length) console.log(all ? 'No recorded calls in this room.' : 'No recorded Saves in this room.')
    else if (all) rows.forEach(({actor,operation,input,reply},index) => {
      console.log(`${index+1}. @${actor}:${operation} ${JSON.stringify(input)} → ${render(reply)}`)
    })
    else rows.forEach(({book,text,reply},index) => {
      const outcome = reply.kind === 'saved' ? `Saved note ${reply.id}` : render(reply)
      console.log(`${index+1}. @${book}:save --text ${JSON.stringify(text)} → ${outcome}`)
    })
  } else if (mode === '--history') {
    const reply = await submit({op:'history',text:path})
    console.log(process.stdout.isTTY ? render(reply) : JSON.stringify(reply))
    if (reply.kind === 'error') process.exitCode = 1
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
        const reply = await submit(command(text))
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

function command(text) {
  if (text.trim() === '/questions') return {op:'questions'}
  const match = /^\s*\/reply\s+(\S+)\s+(.+)$/.exec(text)
  if (match) return {op:'reply',id:match[1],text:match[2]}
  return {op:'line',text}
}

function render(reply) {
  if (Array.isArray(reply)) return reply.map(({id,actor,operation,data}) =>
    `${JSON.stringify(data)}\n/reply ${id} @${actor}:${operation}`).join('\n') || 'No open questions.'
  switch (reply.kind) {
    case 'started': return `Started @${reply.alias}` + (reply.book ? ` with @${reply.book}` : '')
    case 'saved': return `Saved note ${reply.id} in @${reply.book}`
    case 'connected': return `Connected ${reply.id}`
    case 'disconnected': return `Disconnected ${reply.id}`
    case 'present': return `Already connected by ${reply.author} (${reply.id})`
    case 'output': return JSON.stringify(reply.value)
    case 'history': return reply.events.map(({data},i) => `${i+1}. ${JSON.stringify(data)}`).join('\n') || 'No events'
    case 'found': return reply.notes.map(({id,text}) => `${id}: ${JSON.stringify(text)}`).join('\n') || 'No matches'
    case 'refused': return reply.error
    case 'success': return JSON.stringify(reply.value)
    case 'failure': return JSON.stringify(reply.error)
    case 'unknown': return `Unconfirmed (${reply.reason}). No retry sent.`
    default: return (reply.column ? `Column ${reply.column}: ` : '') + reply.message
  }
}
