const { app, BrowserWindow, ipcMain, dialog } = require('electron')
const path = require('path')
const { spawn } = require('child_process')
const fs = require('fs')
const os = require('os')

let mainWindow
let isProcessing = false

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 960,
    height: 720,
    minWidth: 720,
    minHeight: 580,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    title: 'SilentCut',
    backgroundColor: '#f5f5f5',
  })
  mainWindow.loadFile('index.html')
}

app.whenReady().then(createWindow)
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })

// --- Helpers ---

function ffmpegBin() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'bin', 'ffmpeg.exe')
  }
  const local = path.join(__dirname, 'bin', 'ffmpeg.exe')
  return fs.existsSync(local) ? local : 'ffmpeg'
}

function whisperScriptPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'whisper_transcribe.py')
  }
  return path.join(__dirname, 'whisper_transcribe.py')
}

function log(msg) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('log-message', msg)
  }
}

// Spawn and stream stdout to log; filter stderr to meaningful lines only
function spawnAsync(cmd, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args)
    let stderr = ''

    proc.stdout.on('data', d => {
      d.toString().split('\n').filter(l => l.trim()).forEach(line => log(line))
    })

    proc.stderr.on('data', d => {
      const chunk = d.toString()
      stderr += chunk
      chunk.split('\n').filter(l => l.trim()).forEach(line => {
        if (/frame=|time=|speed=|Duration:|Stream #|Error|error|Warning|warning/i.test(line)) {
          log(line.trim())
        }
      })
    })

    proc.on('error', err => {
      if (err.code === 'ENOENT') reject(new Error(`実行ファイルが見つかりません: "${cmd}"`))
      else reject(err)
    })

    proc.on('close', code => resolve({ code, stderr }))
  })
}

// Collect all stderr without logging (used for silencedetect parsing)
function spawnCollect(cmd, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args)
    let stderr = ''
    proc.stderr.on('data', d => { stderr += d.toString() })
    proc.stdout.on('data', () => {})
    proc.on('error', err => {
      if (err.code === 'ENOENT') reject(new Error(`実行ファイルが見つかりません: "${cmd}"`))
      else reject(err)
    })
    proc.on('close', () => resolve(stderr))
  })
}

// --- Silence detection ---

function parseSilence(output) {
  const silences = []
  let pending = null
  for (const line of output.split('\n')) {
    const sm = line.match(/silence_start:\s*([\d.e+\-]+)/)
    const em = line.match(/silence_end:\s*([\d.e+\-]+)/)
    if (sm) pending = { start: parseFloat(sm[1]) }
    if (em && pending) {
      pending.end = parseFloat(em[1])
      silences.push(pending)
      pending = null
    }
  }
  // Video ends in silence
  if (pending) { pending.end = Infinity; silences.push(pending) }
  return silences
}

async function getVideoDuration(filePath) {
  const output = await spawnCollect(ffmpegBin(), ['-i', filePath])
  const m = output.match(/Duration:\s*(\d+):(\d+):([\d.]+)/)
  if (!m) throw new Error('動画の長さを取得できませんでした')
  return parseInt(m[1]) * 3600 + parseInt(m[2]) * 60 + parseFloat(m[3])
}

function buildKeepSegments(silences, duration, padding) {
  const segs = []
  let cursor = 0

  for (const s of silences) {
    // Keep up to (silence_start + padding) to preserve audio at boundary
    const keepEnd = Math.min(s.start + padding, duration)
    if (keepEnd > cursor + 0.05) {
      segs.push({ start: cursor, end: keepEnd })
    }
    // Resume from (silence_end - padding) to preserve audio before voice returns
    cursor = Math.min(Math.max(cursor, s.end - padding), duration)
    if (cursor >= duration) break
  }

  if (cursor < duration - 0.05) {
    segs.push({ start: cursor, end: duration })
  }

  return segs.filter(s => s.end - s.start >= 0.05)
}

// --- Processing functions ---

async function runSilenceCut(inputPath, outputPath, threshold, minDuration, padding) {
  const ff = ffmpegBin()

  log(`\n[無音検出] しきい値=${threshold}dB  最小時間=${minDuration}s`)
  const raw = await spawnCollect(ff, [
    '-i', inputPath,
    '-af', `silencedetect=noise=${threshold}dB:d=${minDuration}`,
    '-f', 'null', '-',
  ])

  const silences = parseSilence(raw)
  log(`[無音検出] ${silences.length} 件の無音区間を検出`)

  if (silences.length === 0) {
    log('[情報] 無音区間が見つかりませんでした。元ファイルをそのままコピーします。')
    fs.copyFileSync(inputPath, outputPath)
    return
  }

  const duration = await getVideoDuration(inputPath)
  log(`[情報] 動画長: ${duration.toFixed(2)}s`)

  const segments = buildKeepSegments(silences, duration, padding)
  const totalKept = segments.reduce((a, s) => a + s.end - s.start, 0)
  log(`[情報] 残す区間: ${segments.length} 件 / 合計 ${totalKept.toFixed(2)}s`)

  if (segments.length === 0) {
    throw new Error('残す区間がありません。しきい値や最小時間の設定を確認してください。')
  }

  // Write filter_complex to a temp file to avoid Windows command-line length limits
  const filterLines = []
  let concatIn = ''
  for (let i = 0; i < segments.length; i++) {
    const { start: s, end: e } = segments[i]
    filterLines.push(`[0:v]trim=start=${s.toFixed(4)}:end=${e.toFixed(4)},setpts=PTS-STARTPTS[v${i}]`)
    filterLines.push(`[0:a]atrim=start=${s.toFixed(4)}:end=${e.toFixed(4)},asetpts=PTS-STARTPTS[a${i}]`)
    concatIn += `[v${i}][a${i}]`
  }
  filterLines.push(`${concatIn}concat=n=${segments.length}:v=1:a=1[vout][aout]`)

  const tmpFilter = path.join(os.tmpdir(), 'silentcut_filter.txt')
  fs.writeFileSync(tmpFilter, filterLines.join(';\n'), 'utf8')

  log(`[FFmpeg] エンコード開始...`)
  const result = await spawnAsync(ff, [
    '-i', inputPath,
    '-filter_complex_script', tmpFilter,
    '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'fast',
    '-c:a', 'aac', '-b:a', '192k',
    '-y', outputPath,
  ])

  try { fs.unlinkSync(tmpFilter) } catch {}

  if (result.code !== 0) throw new Error(`FFmpeg エンコード失敗 (exit ${result.code})`)
  log(`[完了] カット済み動画: ${outputPath}`)
}

async function extractAudio(inputPath, wavPath) {
  log(`\n[音声抽出] 16kHz モノラル WAV に変換中...`)
  const result = await spawnAsync(ffmpegBin(), [
    '-i', inputPath,
    '-ar', '16000', '-ac', '1',
    '-c:a', 'pcm_s16le',
    '-y', wavPath,
  ])
  if (result.code !== 0) throw new Error(`音声抽出失敗 (exit ${result.code})`)
}

async function runWhisper(audioPath, srtPath, model, language) {
  const scriptPath = whisperScriptPath()
  if (!fs.existsSync(scriptPath)) {
    throw new Error('whisper_transcribe.py が見つかりません')
  }

  log(`\n[Whisper] モデル=${model}  言語=${language}`)

  return new Promise((resolve, reject) => {
    const proc = spawn('python', [scriptPath, audioPath, model, language, srtPath], {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    })

    proc.stdout.on('data', d => {
      d.toString().split('\n').filter(l => l.trim()).forEach(line => log(line))
    })
    proc.stderr.on('data', d => {
      d.toString().split('\n').filter(l => l.trim()).forEach(line => log(`[Whisper ERR] ${line}`))
    })

    proc.on('error', err => {
      if (err.code === 'ENOENT') {
        reject(new Error(
          'Python が見つかりません。Python 3.x をインストールし、\n' +
          '  pip install faster-whisper\n' +
          'を実行してください。'
        ))
      } else {
        reject(err)
      }
    })

    proc.on('close', code => {
      if (code !== 0) reject(new Error(`Whisper スクリプト失敗 (exit ${code})`))
      else resolve()
    })
  })
}

// --- faster-whisper 自動インストール ---

ipcMain.handle('check-whisper', () => {
  return new Promise(resolve => {
    const proc = spawn('python', ['-c', 'import faster_whisper'])
    proc.on('close', code => resolve(code === 0))
    proc.on('error', () => resolve(false))
  })
})

ipcMain.handle('install-whisper', async () => {
  log('[pip] faster-whisper をインストール中... (初回のみ、数分かかる場合があります)')
  const result = await spawnAsync('python', ['-m', 'pip', 'install', 'faster-whisper'])
  if (result.code !== 0) {
    throw new Error(`pip install 失敗 (exit ${result.code})。手動で: pip install faster-whisper`)
  }
  log('[pip] インストール完了')
})

// --- IPC handlers ---

ipcMain.handle('select-output-folder', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: '出力先フォルダを選択',
  })
  return canceled ? null : filePaths[0]
})

ipcMain.handle('process-video', async (_event, params) => {
  if (isProcessing) throw new Error('処理中です。完了をお待ちください。')
  isProcessing = true

  const { inputPath, outputDir, mode, threshold, minDuration, padding, whisperModel, language } = params

  if (!fs.existsSync(inputPath)) throw new Error(`入力ファイルが見つかりません: ${inputPath}`)

  const base = path.basename(inputPath, path.extname(inputPath))
  const outDir = (outputDir && outputDir.trim()) ? outputDir : path.dirname(inputPath)

  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true })

  const cutPath = path.join(outDir, `${base}_cut.mp4`)
  const srtPath = path.join(outDir, `${base}.srt`)
  const tmpWav = path.join(os.tmpdir(), `silentcut_${Date.now()}.wav`)

  try {
    const modeLabel = mode === 'cut' ? 'カットのみ' : mode === 'subtitle' ? '字幕のみ' : '両方'
    log(`=== 処理開始: ${path.basename(inputPath)} [${modeLabel}] ===`)

    if (mode === 'cut' || mode === 'both') {
      await runSilenceCut(inputPath, cutPath, threshold, minDuration, padding)
    }

    if (mode === 'subtitle' || mode === 'both') {
      // For 'both', generate subtitles from the cut result if available
      const src = (mode === 'both' && fs.existsSync(cutPath)) ? cutPath : inputPath
      await extractAudio(src, tmpWav)
      await runWhisper(tmpWav, srtPath, whisperModel, language)
      log(`[完了] 字幕ファイル: ${srtPath}`)
    }

    log(`\n=== すべての処理が完了しました ===`)
    return { success: true }
  } catch (err) {
    log(`\n[エラー] ${err.message}`)
    throw err
  } finally {
    isProcessing = false
    try { if (fs.existsSync(tmpWav)) fs.unlinkSync(tmpWav) } catch {}
  }
})
