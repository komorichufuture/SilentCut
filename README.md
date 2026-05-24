# SilentCut

動画ファイルの**無音部分を自動カット**し、**SRT字幕を生成**するWindowsデスクトップアプリです。

---

## 機能

- **無音カット** — FFmpegを使用して動画の無音区間を検出・除去し、テンポよく編集された動画を出力します
- **字幕生成** — OpenAI Whisperを使用して音声を文字起こしし、SRT形式の字幕ファイルを自動生成します

---

## 動作環境

| 項目 | 要件 |
|------|------|
| OS | Windows 10 / 11（64bit） |
| Python | 3.8 以上（字幕生成機能に必要） |
| 空き容量 | 1GB 以上推奨 |

> **注意:** 字幕生成機能を使用するには、Python と `openai-whisper` パッケージのインストールが必要です。

---

## インストール方法

### 方法1: インストーラーを使う（推奨）

1. [Releases](../../releases) ページから最新の `SilentCut Setup x.x.x.exe` をダウンロードします
2. ダウンロードしたインストーラーを実行します
3. 画面の指示に従ってインストールします

### 方法2: ソースから起動する

```bash
# リポジトリをクローン
git clone https://github.com/YOUR_USERNAME/SilentCut.git
cd SilentCut

# 依存パッケージをインストール
npm install

# アプリを起動
npm start
```

### Pythonパッケージのインストール（字幕生成機能を使う場合）

```bash
pip install openai-whisper
```

---

## 使い方

1. アプリを起動します
2. **「ファイルを選択」** ボタンから動画ファイル（MP4、MOV、AVI など）を選択します
3. 使いたい機能を選びます：
   - **無音カット** — 無音の閾値・最小無音長を設定して「カット実行」をクリック
   - **字幕生成** — 言語と Whisper モデルを選択して「字幕生成」をクリック
4. 出力ファイルは元の動画と同じフォルダに保存されます

---

## ライセンス

このソフトウェアは以下のオープンソースライブラリを使用しています。

| ライブラリ | ライセンス | リンク |
|------------|-----------|--------|
| FFmpeg | LGPL v2.1 | https://ffmpeg.org/ |
| OpenAI Whisper | MIT | https://github.com/openai/whisper |
| Electron | MIT | https://www.electronjs.org/ |

本プロジェクト自体のライセンスは MIT です。
