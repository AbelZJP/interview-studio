class InterviewPcm extends AudioWorkletProcessor {
  frame = new ArrayBuffer(6400)
  view = new DataView(this.frame)
  offset = 0
  flushed = false

  constructor() {
    super()
    this.port.onmessage = ({ data }) => {
      if (data !== 'flush' || this.flushed) return
      this.flushed = true
      if (this.offset) {
        const tail = this.frame.slice(0, this.offset)
        this.port.postMessage(tail, [tail])
      }
      this.port.postMessage('flushed')
    }
  }

  process([channels]) {
    const samples = channels?.[0]
    if (!samples || this.flushed) return true
    for (const sample of samples) {
      const amplitude = Math.max(-1, Math.min(1, sample))
      this.view.setInt16(this.offset, Math.round(amplitude * (amplitude < 0 ? 32768 : 32767)), true)
      this.offset += 2
      if (this.offset === this.frame.byteLength) {
        this.port.postMessage(this.frame, [this.frame])
        this.frame = new ArrayBuffer(6400)
        this.view = new DataView(this.frame)
        this.offset = 0
      }
    }
    return true
  }
}
registerProcessor('interview-pcm', InterviewPcm)
