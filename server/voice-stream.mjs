import WebSocket, { WebSocketServer } from 'ws'

export const validApiKey = (key) => typeof key === 'string' && /^[\x21-\x7e]{1,256}$/.test(key)

export class VoiceUpstreamError extends Error {
  constructor(status, code = '') {
    super('上游语音请求失败')
    this.status = status
    this.code = code
  }
}

export async function collectAudio(response, parseLine) {
  if (!response.ok || !response.body) throw Error('语音合成请求失败')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const chunks = []
  let pending = ''
  let received = 0
  let complete = false

  function consume(line) {
    if (complete) return
    const event = parseLine(line.trim())
    if (!event) return
    if (event.data) chunks.push(Buffer.from(event.data, 'base64'))
    complete = event.complete
  }

  try {
    while (!complete) {
      const { value, done } = await reader.read()
      if (done) {
        consume(pending + decoder.decode())
        break
      }
      received += value.byteLength
      if (received > 5_000_000) throw Error('音频响应超过限制')
      const lines = (pending + decoder.decode(value, { stream: true })).split('\n')
      pending = lines.pop() || ''
      lines.forEach(consume)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  if (!complete || !chunks.length) throw Error('语音合成未完成')
  return Buffer.concat(chunks)
}

export function attachAsr(http, isLocal, providers) {
  const server = new WebSocketServer({ noServer: true, maxPayload: 8192 })
  http.on('upgrade', (req, socket, head) => {
    if (req.url !== '/api/voice/asr-stream') return
    if (!req.headers.origin || !isLocal(req)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    server.handleUpgrade(req, socket, head, (client) => bridgeAsr(client, providers))
  })
  http.once('close', () => {
    for (const client of server.clients) client.terminate()
    server.close()
  })
}

export function bridgeAsr(client, providers) {
  let session
  let ready = false
  let ending = false
  const timer = setTimeout(() => client.close(1008), 5000)

  function send(event) {
    if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(event))
  }
  function fail() {
    if (client.readyState !== WebSocket.OPEN) return
    send({ code: 1 })
    client.close(1011)
  }
  client.once('close', () => {
    clearTimeout(timer)
    session?.socket.terminate()
  })
  client.on('error', () => client.terminate())

  client.once('message', (message, binary) => {
    clearTimeout(timer)
    try {
      const { apiKey, provider, baseUrl } = binary ? {} : JSON.parse(message.toString())
      const connect = providers.get(provider)
      if (!connect || !validApiKey(apiKey)) return fail()
      session = connect(apiKey, baseUrl)
    } catch {
      return fail()
    }

    const { socket, start, read, audio, finish } = session
    socket.on('error', fail)
    socket.once('close', () => { if (client.readyState === WebSocket.OPEN) client.close() })
    socket.once('open', () => {
      try { start() } catch { fail() }
    })
    socket.on('message', (raw) => {
      try {
        const event = read(raw)
        if (!event) return
        if (event.ready && !ready) {
          ready = true
          send({ code: 0 })
        }
        if (event.result) send({ code: 0, result: event.result })
        if (event.final) {
          send({ code: 0, final: 1 })
          client.close()
        }
      } catch {
        fail()
      }
    })
    client.on('message', (value, isBinary) => {
      if (!ready || ending || socket.readyState !== WebSocket.OPEN) return
      try {
        if (isBinary) {
          if (!value.length || value.length > 6400 || value.length % 2 || socket.bufferedAmount > 64000) return fail()
          audio(value)
        } else if (value.toString() === '{"type":"end"}') {
          ending = true
          finish()
        }
      } catch {
        fail()
      }
    })
  })
}
