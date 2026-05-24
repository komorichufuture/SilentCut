const dropArea       = document.getElementById('drop-area')
const fileLabel      = document.getElementById('file-label')
const outputInput    = document.getElementById('output-folder')
const selectFolderBtn = document.getElementById('select-folder-btn')
const logArea        = document.getElementById('log-area')
const btnCut         = document.getElementById('btn-cut')
const btnSub         = document.getElementById('btn-subtitle')
const btnBoth        = document.getElementById('btn-both')

const BUTTONS = [btnCut, btnSub, btnBoth]

let inputFilePath  = ''
let outputFolderPath = ''

// Color-code log lines by tag prefix
const LOG_STYLES = [
  { test: /\[エラー\]/,     color: '#ff6b6b' },
  { test: /\[完了\]/,       color: '#3ecf78' },
  { test: /===.*===/,       color: '#c084fc' },
  { test: /\[Whisper\]/,    color: '#74c0fc' },
  { test: /\[FFmpeg\]/,     color: '#fbbf24' },
  { test: /\[無音検出\]/,   color: '#a3e635' },
  { test: /\[情報\]/,       color: '#94a3b8' },
  { test: /\[音声抽出\]/,   color: '#f9a8d4' },
  { test: /\[Whisper ERR\]/,color: '#fb923c' },
]

function appendLog(msg) {
  const line = document.createElement('div')
  line.className = 'log-line'

  const match = LOG_STYLES.find(s => s.test.test(msg))
  line.style.color = match ? match.color : '#ffffff'
  line.textContent = msg

  logArea.appendChild(line)
  logArea.scrollTop = logArea.scrollHeight
}

function setButtons(enabled) {
  BUTTONS.forEach(b => { b.disabled = !enabled })
}

// --- Drag and drop ---

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.avi', '.mkv', '.wmv', '.flv', '.webm', '.m4v', '.ts', '.mts'])

dropArea.addEventListener('dragover', e => {
  e.preventDefault()
  dropArea.classList.add('drag-over')
})

dropArea.addEventListener('dragleave', e => {
  if (!dropArea.contains(e.relatedTarget)) {
    dropArea.classList.remove('drag-over')
  }
})

dropArea.addEventListener('drop', e => {
  e.preventDefault()
  dropArea.classList.remove('drag-over')

  const file = e.dataTransfer.files[0]
  if (!file) return

  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
  if (!VIDEO_EXTS.has(ext)) {
    appendLog('[エラー] 動画ファイルをドロップしてください (mp4, mov, avi, mkv, ...)')
    return
  }

  inputFilePath = file.path
  fileLabel.textContent = file.name
  fileLabel.classList.add('has-file')
  dropArea.classList.add('has-file')
  appendLog(`[情報] ファイル選択: ${file.name}`)
})

// --- Output folder ---

selectFolderBtn.addEventListener('click', async () => {
  const folder = await window.electronAPI.selectOutputFolder()
  if (folder) {
    outputFolderPath = folder
    outputInput.value = folder
  }
})

// --- Log listener ---

window.electronAPI.onLogMessage(msg => appendLog(msg))

// --- Settings ---

function getSettings() {
  return {
    threshold:    parseFloat(document.getElementById('threshold').value)    || -40,
    minDuration:  parseFloat(document.getElementById('min-duration').value) || 0.5,
    padding:      parseFloat(document.getElementById('padding').value)      || 0.1,
    whisperModel: document.getElementById('whisper-model').value,
    language:     document.getElementById('language').value,
  }
}

// --- Run ---

async function runProcess(mode) {
  if (!inputFilePath) {
    appendLog('[エラー] 動画ファイルをドロップしてください。')
    return
  }

  logArea.innerHTML = ''
  setButtons(false)

  try {
    await window.electronAPI.processVideo({
      inputPath:    inputFilePath,
      outputDir:    outputFolderPath,
      mode,
      ...getSettings(),
    })
  } catch (err) {
    appendLog(`[エラー] ${err.message}`)
  } finally {
    setButtons(true)
  }
}

btnCut.addEventListener('click',  () => runProcess('cut'))
btnSub.addEventListener('click',  () => runProcess('subtitle'))
btnBoth.addEventListener('click', () => runProcess('both'))

// --- 初回起動時 faster-whisper 自動インストール ---

window.addEventListener('load', async () => {
  const ok = await window.electronAPI.checkWhisper()
  if (!ok) {
    appendLog('[情報] faster-whisper が見つかりません。自動インストールを開始します...')
    setButtons(false)
    try {
      await window.electronAPI.installWhisper()
      appendLog('[完了] faster-whisper のインストールが完了しました。')
    } catch (err) {
      appendLog(`[エラー] ${err.message}`)
    } finally {
      setButtons(true)
    }
  }
})
