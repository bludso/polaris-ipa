import type { TimedLine, TimedWord } from '@/types/music'

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const tokenize = (text: string) => text.match(/\S+/g) || []

const wordWeight = (word: string) => {
  const letters = word.match(/[\p{L}\p{N}]/gu)?.length || 0
  const syllables = word.match(/[aeiouy]+/gi)?.length || 0
  return Math.max(0.65, letters * 0.52 + Math.min(syllables, 4) * 0.38)
}

function suppliedWords(line: { words?: { text?: string; word?: string; start?: number; time?: number; end?: number }[] }, count: number) {
  if (!Array.isArray(line.words) || line.words.length !== count) return null
  const words: TimedWord[] = line.words.map((word) => ({
    text: String(word.text ?? word.word ?? ''),
    start: Number(word.start ?? word.time),
    end: Number(word.end ?? word.time)
  }))
  if (
    words.some(
      (word, index) =>
        !word.text ||
        !Number.isFinite(word.start) ||
        !Number.isFinite(word.end) ||
        word.end <= word.start ||
        (index > 0 && word.start < words[index - 1].end)
    )
  ) {
    return null
  }
  return words
}

export function buildTimedLines(lines: { time: number; text: string; words?: TimedWord[] }[], duration: number): TimedLine[] {
  const source = lines
    .filter((line) => Number.isFinite(Number(line.time)) && String(line.text || '').trim())
    .map((line) => ({ ...line, time: Number(line.time) }))
    .sort((a, b) => a.time - b.time)

  return source.map((line, index) => {
    const tokens = tokenize(line.text)
    const native = suppliedWords(line, tokens.length)
    if (native) return { ...line, words: native }

    const next = source[index + 1]
    const gap = next ? next.time - line.time : Number.isFinite(duration) && duration > line.time ? duration - line.time : 4.5
    const available = Math.max(0.35, gap)
    const weights = tokens.map(wordWeight)
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
    const natural = weights.reduce((sum, weight) => sum + clamp(0.24 + weight * 0.055, 0.32, 1.1), 0)
    let span = Math.min(available, Math.max(natural, available * 0.72), 12)
    if (tokens.length === 1) span = Math.min(span, 1.4)

    let cursor = line.time
    const words = tokens.map((text, wordIndex) => {
      const start = cursor
      const end = wordIndex === tokens.length - 1 ? line.time + span : start + (span * weights[wordIndex]) / totalWeight
      cursor = end
      return { text, start, end }
    })
    return { ...line, words }
  })
}

export function activeLineIndex(lines: { time: number }[], position: number) {
  let low = 0
  let high = lines.length - 1
  let active = -1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (lines[middle].time <= position) {
      active = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return active
}
