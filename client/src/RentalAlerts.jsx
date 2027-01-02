import { useEffect, useRef, useState } from 'react'
import { PS5_HOUR, rentalEnd } from '../../shared/rental'
import { useCenter } from './ui'

// A short, repeated alert. A single audio context serves all stations.
function beep(context) {
  const tone = context.createOscillator()
  const volume = context.createGain()
  tone.frequency.value = 880
  tone.connect(volume).connect(context.destination)
  const start = context.currentTime
  for (const offset of [0, 0.36, 0.72]) {
    const t = start + offset
    volume.gain.setValueAtTime(0, t)
    volume.gain.linearRampToValueAtTime(0.15, t + 0.015)
    volume.gain.linearRampToValueAtTime(0, t + 0.24)
  }
  tone.start(start)
  tone.stop(start + 1)
}

export function RentalAlerts() {
  const { data, open } = useCenter()
  const audio = useRef(/** @type {AudioContext | null} */ (null))
  const [due, setDue] = useState([])
  useEffect(() => {
    // Browsers require a user gesture before they allow audio playback.
    const unlock = () => {
      if (!window.AudioContext) return
      try {
        audio.current ??= new AudioContext()
        if (audio.current.state !== 'running') audio.current.resume().catch(() => {})
      } catch {
        /* Keep the visual warning when audio is unavailable. */
      }
    }
    window.addEventListener('click', unlock, true)
    window.addEventListener('keydown', unlock, true)
    return () => {
      window.removeEventListener('click', unlock, true)
      window.removeEventListener('keydown', unlock, true)
      audio.current?.close().catch(() => {})
      audio.current = null
    }
  }, [])
  useEffect(() => {
    const rentals = data.sessions.filter((s) => s.activity === PS5_HOUR && s.state === 'open')
    const check = () => {
      const expired = rentals.filter((s) => rentalEnd(s) <= Date.now())
      setDue((prev) =>
        prev.length === expired.length && prev.every((s, i) => s === expired[i]) ? prev : expired,
      )
      const context = audio.current
      if (context?.state !== 'running') return
      const alarms = expired.filter(
        (s) => sessionStorage.getItem('hour-alert:' + s.id) !== String(rentalEnd(s)),
      )
      if (alarms.length) {
        beep(context)
        for (const s of alarms) sessionStorage.setItem('hour-alert:' + s.id, String(rentalEnd(s)))
      }
    }
    check()
    if (!rentals.length) return
    const timer = setInterval(check, 1000)
    return () => clearInterval(timer)
  }, [data.sessions])
  return due.length ? (
    <div className="stack" role="alert">
      {due.map((s) => (
        <button className="sub owed" key={s.id} onClick={() => open('session', s)}>
          {s.name} · Time’s up · View rental
        </button>
      ))}
    </div>
  ) : null
}
