const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

const tokenize = (text) => String(text || '').match(/\S+/g) || []

const wordWeight = (word) => {
  const letters = word.match(/[\p{L}\p{N}]/gu)?.length || 0
  const syllables = word.match(/[aeiouy]+/gi)?.length || 0
  return Math.max(0.65, letters * 0.52 + Math.min(syllables, 4) * 0.38)
}

const suppliedWords = (line, count) => {
  if (!Array.isArray(line.words) || line.words.length !== count) return null
  const words = line.words.map((word) => ({
    text: String(word.text ?? word.word ?? ''),
    start: Number(word.start ?? word.time),
    end: Number(word.end ?? word.time)
  }))
  if (words.some((word, i) => !word.text || !Number.isFinite(word.start) || !Number.isFinite(word.end) || word.end <= word.start || (i > 0 && word.start < words[i - 1].end))) {
    return null
  }
  return words
}

export function buildTimedLines(lines, duration, offset = 0) {
  const shift = Number(offset) || 0
  const source = (Array.isArray(lines) ? lines : [])
    .filter((line) => line && Number.isFinite(Number(line.time)) && String(line.text || '').trim())
    .map((line) => ({ ...line, time: Number(line.time) + shift }))
    .sort((a, b) => a.time - b.time)

  return source.map((line, index) => {
    const tokens = tokenize(line.text)
    const native = suppliedWords(line, tokens.length)
    if (native) return { ...line, words: native }

    const next = source[index + 1]
    const knownDuration = Number(duration)
    const gap = next ? next.time - line.time : Number.isFinite(knownDuration) && knownDuration > line.time ? knownDuration - line.time : 4.5
    const available = Math.max(0.35, gap)
    const weights = tokens.map(wordWeight)
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
    const natural = weights.reduce((sum, weight) => sum + clamp(0.24 + weight * 0.055, 0.32, 1.1), 0)
    // back-to-back lines fill exactly to the next line's start — the old
    // `available * 0.72` floor left a ~0.5s dead zone where the whole line
    // sat fully lit before the next one started. Long instrumental gaps
    // finish on the natural word-weight estimate instead of crawling.
    let span = available <= 8 ? available : Math.min(available, Math.max(natural, 8), 12)
    if (tokens.length === 1) span = Math.min(span, 1.4)

    let cursor = line.time
    const words = tokens.map((text, wordIndex) => {
      const start = cursor
      const end = wordIndex === tokens.length - 1
        ? line.time + span
        : start + span * weights[wordIndex] / totalWeight
      cursor = end
      return { text, start, end }
    })
    return { ...line, words }
  })
}

export function activeLineIndex(lines, position) {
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
