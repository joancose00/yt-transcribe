# yt-transcribe

Downloads the audio from a YouTube video and transcribes it to text using OpenAI's `gpt-4o-mini-transcribe` model. Long videos are automatically split into chunks and reassembled.

## Requirements

- **Node.js** v18 or higher
- **yt-dlp** — downloads the audio from YouTube
- **ffmpeg** — used to split audio for long videos

### Installing yt-dlp

**macOS (Homebrew):**
```bash
brew install yt-dlp
```

**Linux:**
```bash
pip install yt-dlp
```

**Windows:**
```bash
winget install yt-dlp
```

Or download the binary directly from [github.com/yt-dlp/yt-dlp/releases](https://github.com/yt-dlp/yt-dlp/releases).

### Installing ffmpeg

**macOS:**
```bash
brew install ffmpeg
```

**Linux (Ubuntu/Debian):**
```bash
sudo apt install ffmpeg
```

**Windows:**
```bash
winget install ffmpeg
```

## Setup

1. Clone the repo and install dependencies:

```bash
npm install
```

2. Copy the example env file and add your OpenAI API key:

```bash
cp .env.example .env
```

Then open `.env` and fill in your key:

```
OPENAI_API_KEY=sk-...
```

You can get an API key at [platform.openai.com/api-keys](https://platform.openai.com/api-keys).

## Usage

```bash
node scripts/transcribe.js <youtube-url>
```

**Example:**

```bash
node scripts/transcribe.js https://www.youtube.com/watch?v=dQw4w9WgXcQ
```

The transcript is printed to stdout. To save it to a file:

```bash
node scripts/transcribe.js https://www.youtube.com/watch?v=dQw4w9WgXcQ > transcript.txt
```

## Cost

Transcription is billed at **$0.003 per minute** of audio via `gpt-4o-mini-transcribe`. A 60-minute video costs ~$0.18.

## Notes

- Videos longer than ~25 minutes are automatically split into 20-minute chunks, transcribed separately, and joined together. No manual intervention needed.
- Only the audio is downloaded — no video file is ever saved to disk.
- Temporary audio files are deleted automatically after transcription.
