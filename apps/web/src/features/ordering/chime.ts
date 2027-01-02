let audio: AudioContext | null = null

/** Two short notes. Browsers only allow sound after someone has tapped, so call it from a tap first. */
export function chime(): void {
  audio ??= new AudioContext()
  void audio.resume()
  const start = audio.currentTime
  for (const [i, frequency] of [880, 1320].entries()) {
    const note = audio.createOscillator()
    const volume = audio.createGain()
    const at = start + i * 0.18
    note.frequency.value = frequency
    volume.gain.setValueAtTime(0.4, at)
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.35)
    note.connect(volume).connect(audio.destination)
    note.start(at)
    note.stop(at + 0.36)
  }
}
