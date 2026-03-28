import 'dotenv/config'
import { spawnSync } from 'child_process'
import { existsSync, statSync, unlinkSync, createReadStream, mkdirSync, writeFileSync } from 'fs'
import path from 'path'
import os from 'os'
import OpenAI from 'openai'

// ── Setup ─────────────────────────────────────────────────────────────────────

const url = process.argv[2]

if (!url) {
  console.error('Usage: node scripts/transcribe.js <youtube-url>')
  process.exit(1)
}

if (!process.env.OPENAI_API_KEY) {
  console.error('Error: OPENAI_API_KEY is not set in .env')
  process.exit(1)
}

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY })

const YTDLP = existsSync('/home/joancose00/.local/bin/yt-dlp')
  ? '/home/joancose00/.local/bin/yt-dlp'
  : 'yt-dlp'

// 8-minute chunks — gpt-4o-mini-transcribe has an output token limit; smaller chunks prevent silent truncation
const CHUNK_SECONDS = 8 * 60

// ── Helpers ───────────────────────────────────────────────────────────────────

function getAudioDuration(filePath) {
  const result = spawnSync('ffprobe', [
    '-v', 'quiet',
    '-print_format', 'json',
    '-show_format',
    filePath,
  ], { encoding: 'utf8' })

  if (result.status !== 0) throw new Error('ffprobe failed — is ffmpeg installed?')
  return parseFloat(JSON.parse(result.stdout).format.duration)
}

// Re-encode to 16kHz mono 32kbps — cuts file size ~4x and makes splitting frame-accurate
function reencodeAudio(inputPath, outputPath) {
  const result = spawnSync('ffmpeg', [
    '-i', inputPath,
    '-ar', '16000',
    '-ac', '1',
    '-b:a', '32k',
    '-y',
    outputPath,
  ], { stdio: 'pipe' })

  if (result.status !== 0) throw new Error('ffmpeg re-encode failed')
}

function splitAudio(inputPath, tmpBase, duration) {
  const numChunks = Math.ceil(duration / CHUNK_SECONDS)
  console.log(`Splitting into ${numChunks} chunk(s) of up to ${CHUNK_SECONDS / 60} minutes…\n`)

  const chunkPaths = []
  for (let i = 0; i < numChunks; i++) {
    const chunkPath = `${tmpBase}-chunk-${i}.mp3`
    const result = spawnSync('ffmpeg', [
      '-i', inputPath,
      '-ss', String(i * CHUNK_SECONDS),
      '-t', String(CHUNK_SECONDS),
      '-ar', '16000',
      '-ac', '1',
      '-b:a', '32k',
      '-y',
      chunkPath,
    ], { stdio: 'pipe' })

    if (result.status !== 0) throw new Error(`Failed to create chunk ${i}`)
    const sizeMB = statSync(chunkPath).size / (1024 * 1024)
    console.log(`  Chunk ${i + 1}/${numChunks}: ${sizeMB.toFixed(1)} MB`)
    chunkPaths.push(chunkPath)
  }
  return chunkPaths
}

async function transcribeFile(filePath, index, total) {
  const label = total > 1 ? ` (chunk ${index + 1}/${total})` : ''
  process.stdout.write(`Transcribing${label}… `)
  const response = await openai.audio.transcriptions.create({
    file: createReadStream(filePath),
    model: 'gpt-4o-mini-transcribe',
    response_format: 'text',
  })
  const text = typeof response === 'string' ? response : (response.text ?? '')
  const words = text.trim().split(/\s+/).filter(Boolean).length
  console.log(`${words} words`)
  return text
}

// ── Get video title ───────────────────────────────────────────────────────────

const titleResult = spawnSync(YTDLP, ['--print', 'title', '--no-playlist', url], { encoding: 'utf8' })
const videoTitle = titleResult.stdout.trim() || `transcript-${Date.now()}`
const safeTitle = videoTitle.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 80)

// ── Download ──────────────────────────────────────────────────────────────────

const tmpBase = path.join(os.tmpdir(), `yt-${Date.now()}`)
const rawAudioPath = `${tmpBase}-raw.mp3`
const audioPath = `${tmpBase}.mp3`

console.log(`\nVideo: ${videoTitle}`)
console.log(`URL:   ${url}\n`)
console.log('Downloading audio…')

const dl = spawnSync(YTDLP, [
  '--extract-audio',
  '--audio-format', 'mp3',
  '--audio-quality', '5',
  '--no-playlist',
  '--output', `${tmpBase}-raw.%(ext)s`,
  url,
], { stdio: 'inherit' })

if (dl.status !== 0) {
  console.error('\nDownload failed. Make sure the URL is valid.')
  process.exit(1)
}

if (!existsSync(rawAudioPath)) {
  console.error('\nExpected audio file not found after download.')
  process.exit(1)
}

// Re-encode to 16kHz mono 32kbps — smaller files, accurate splitting
process.stdout.write('Re-encoding for transcription… ')
reencodeAudio(rawAudioPath, audioPath)
unlinkSync(rawAudioPath)

const sizeMB = statSync(audioPath).size / (1024 * 1024)
const duration = getAudioDuration(audioPath)
const minutes = (duration / 60).toFixed(1)
console.log(`done (${sizeMB.toFixed(1)} MB, ${minutes} min)\n`)

// ── Transcribe (with auto-chunking if needed) ─────────────────────────────────

let filesToTranscribe = [audioPath]
let didChunk = false

if (duration > CHUNK_SECONDS) {
  filesToTranscribe = splitAudio(audioPath, tmpBase, duration)
  didChunk = true
  console.log()
}

const parts = []
for (let i = 0; i < filesToTranscribe.length; i++) {
  const text = await transcribeFile(filesToTranscribe[i], i, filesToTranscribe.length)
  parts.push(text)
}

// ── Cleanup ───────────────────────────────────────────────────────────────────

unlinkSync(audioPath)
if (didChunk) filesToTranscribe.forEach(f => existsSync(f) && unlinkSync(f))

// ── Save output ───────────────────────────────────────────────────────────────

const transcript = parts.join('\n\n')

const outputsDir = path.join(process.cwd(), 'outputs')
mkdirSync(outputsDir, { recursive: true })

const outputPath = path.join(outputsDir, `${safeTitle}.txt`)
writeFileSync(outputPath, `${videoTitle}\n${url}\n\n${transcript}`, 'utf8')

console.log('\n' + '─'.repeat(60))
console.log(transcript)
console.log('─'.repeat(60))
console.log(`\nDone. (~${transcript.split(/\s+/).length} words)`)
console.log(`Saved to: ${outputPath}`)
