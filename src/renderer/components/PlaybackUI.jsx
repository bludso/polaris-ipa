import React, { useEffect, useRef, useState } from 'react'
import { readPlaybackFrame } from '../audio'
import { activeLineIndex } from '../lyricsTiming'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export function formatTime(value) {
  const seconds = Math.max(0, Math.floor(Number(value) || 0))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function usePlaybackFrame(callback, interval = 0) {
  const callbackRef = useRef(callback)
  callbackRef.current = callback

  useEffect(() => {
    let frame = 0
    let dead = false
    let lastPosition = NaN
    let lastDuration = NaN
    const update = () => {
      if (dead) return
      const state = readPlaybackFrame()
      if (state.duration !== lastDuration || Math.abs(state.position - lastPosition) >= interval) {
        lastPosition = state.position
        lastDuration = state.duration
        callbackRef.current(state)
      }
      frame = requestAnimationFrame(update)
    }
    frame = requestAnimationFrame(update)
    return () => { dead = true; cancelAnimationFrame(frame) }
  }, [interval])
}

function setText(element, value) {
  if (element && element.textContent !== value) element.textContent = value
}

export function PlaybackTimecode({ playing }) {
  const timeRef = useRef(null)
  usePlaybackFrame(({ position, duration }) => {
    setText(timeRef.current, playing || position > 0 ? `${formatTime(position)} / ${formatTime(duration)}` : '0.0s')
  }, 0.25)
  return <span ref={timeRef}>0.0s</span>
}

export function PlaybackSeek({ onSeek, lyrics = false, fallbackDuration = 0 }) {
  const barRef = useRef(null)
  const fillRef = useRef(null)
  const knobRef = useRef(null)
  const currentRef = useRef(null)
  const totalRef = useRef(null)
  const widthRef = useRef(0)
  const durationRef = useRef(0)
  const progressRef = useRef(0)

  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const measure = () => { widthRef.current = bar.getBoundingClientRect().width }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])

  usePlaybackFrame(({ position, duration: liveDuration }) => {
    const duration = liveDuration || fallbackDuration
    const progress = duration > 0 ? clamp(position / duration, 0, 1) : 0
    progressRef.current = progress
    durationRef.current = duration
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${progress})`
    if (knobRef.current) knobRef.current.style.transform = `translate(-50%, -50%) translateX(${progress * widthRef.current}px)`
    const percent = String(Math.round(progress * 100))
    const bar = barRef.current
    if (bar && bar.getAttribute('aria-valuenow') !== percent) bar.setAttribute('aria-valuenow', percent)
    setText(currentRef.current, formatTime(position))
    setText(totalRef.current, formatTime(duration))
  })

  const seekFromEvent = (event) => {
    const bar = barRef.current
    if (!bar) return
    const rect = bar.getBoundingClientRect()
    const progress = clamp((event.clientX - rect.left) / rect.width, 0, 1)
    onSeek(progress * durationRef.current)
  }

  const track = (
    <div
      className={`seek-bar ${lyrics ? 'lyrics-seek' : ''}`}
      ref={barRef}
      onClick={seekFromEvent}
      role="slider"
      aria-label="Playback position"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progressRef.current * 100)}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        onSeek(clamp(readPlaybackFrame().position + (event.key === 'ArrowRight' ? 5 : -5), 0, durationRef.current))
      }}
    >
      <div className="seek-fill" ref={fillRef} />
      <div className="seek-knob" ref={knobRef} />
    </div>
  )

  if (lyrics) {
    return (
      <div className="lyrics-progress">
        {track}
        <div className="lyrics-times"><span ref={currentRef}>0:00</span><span ref={totalRef}>{formatTime(fallbackDuration)}</span></div>
      </div>
    )
  }

  return (
    <div className="pb-seek">
      <span className="t" ref={currentRef}>0:00</span>
      {track}
      <span className="t" ref={totalRef}>{formatTime(fallbackDuration)}</span>
    </div>
  )
}

function paintWord(element, sung, singing, progress) {
  if (!element) return
  if (element.dataset.sung !== String(sung)) {
    element.dataset.sung = String(sung)
    element.classList.toggle('sung', sung)
  }
  if (element.dataset.singing !== String(singing)) {
    element.dataset.singing = String(singing)
    element.classList.toggle('singing', singing)
  }
  if (singing) element.style.setProperty('--word-progress', `${progress}%`)
  else element.style.removeProperty('--word-progress')
}

export function LyricText({ lines, onSeek }) {
  const [activeIdx, setActiveIdx] = useState(-1)
  const activeRef = useRef(-1)
  const lineRefs = useRef([])
  const wordRefs = useRef([])
  const scrollerRef = useRef(null)
  const lastPosRef = useRef(0)

  const paintLine = (lineIndex, position) => {
    const line = lines[lineIndex]
    if (!line) return
    const nodes = wordRefs.current[lineIndex] || []
    line.words.forEach((word, wordIndex) => {
      const sung = lineIndex < activeRef.current || position >= word.end
      const singing = lineIndex === activeRef.current && position >= word.start && position < word.end
      const progress = singing ? clamp((position - word.start) / Math.max(0.01, word.end - word.start) * 100, 0, 100) : 0
      paintWord(nodes[wordIndex], sung, singing, progress)
    })
  }

  // new lyric set (track change): drop stale element refs, reset scroll
  useEffect(() => {
    lineRefs.current = []
    wordRefs.current = []
    activeRef.current = -1
    lastPosRef.current = 0
    setActiveIdx(-1)
    if (scrollerRef.current) scrollerRef.current.scrollTop = 0
  }, [lines])

  usePlaybackFrame(({ position }) => {
    const next = activeLineIndex(lines, position)
    const jump = Math.abs(position - lastPosRef.current) > 1.5
    lastPosRef.current = position
    if (next !== activeRef.current) {
      activeRef.current = next
      setActiveIdx(next)
    }
    paintLine(activeRef.current, position)
    // eased per-frame scroll toward the active line — no competing
    // scrollIntoView animations; seeks/track changes snap instead of crawling
    const scroller = scrollerRef.current
    const lineEl = lineRefs.current[next]
    if (scroller && lineEl) {
      const target = lineEl.offsetTop - (scroller.clientHeight - lineEl.offsetHeight) / 2
      if (jump) {
        scroller.scrollTop = target
      } else {
        const diff = target - scroller.scrollTop
        if (Math.abs(diff) > 0.5) scroller.scrollTop += diff * 0.1
      }
    }
  })

  useEffect(() => {
    activeRef.current = activeIdx
    lineRefs.current.forEach((line, index) => {
      line?.classList.toggle('active', index === activeIdx)
      line?.classList.toggle('past', index < activeIdx)
    })
    for (let index = 0; index < lines.length; index++) paintLine(index, readPlaybackFrame().position)
  }, [activeIdx, lines])

  return (
    <>
      {lines.map((line, lineIndex) => (
        <div
          key={`${line.time}-${lineIndex}`}
          ref={(element) => {
            lineRefs.current[lineIndex] = element
            if (!scrollerRef.current && element) scrollerRef.current = element.closest('.lyrics-scroll')
          }}
          className={`lyric-line ${lineIndex === activeIdx ? 'active' : ''} ${lineIndex < activeIdx ? 'past' : ''}`}
          role="button"
          tabIndex={0}
          title={`jump to ${formatTime(line.time)}`}
          onClick={() => onSeek(line.time)}
          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSeek(line.time) } }}
        >
          {line.words.map((word, wordIndex) => (
            <React.Fragment key={`${word.start}-${wordIndex}`}>
              <span
                className="lyric-word"
                ref={(element) => { wordRefs.current[lineIndex] ||= []; wordRefs.current[lineIndex][wordIndex] = element }}
                title={`jump to ${formatTime(word.start)}`}
                onClick={(event) => { event.stopPropagation(); onSeek(word.start) }}
              >{word.text}</span>
              {wordIndex < line.words.length - 1 ? ' ' : null}
            </React.Fragment>
          ))}
        </div>
      ))}
    </>
  )
}
