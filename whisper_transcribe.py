import sys
import io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding='utf-8', errors='replace')


def format_srt_time(seconds):
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)
    ms = int(round((seconds % 1) * 1000))
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def transcribe(audio_path, model_size, language, srt_path):
    from faster_whisper import WhisperModel

    print(f"[Whisper] モデル読み込み: {model_size}", flush=True)
    model = WhisperModel(model_size, device="cpu", compute_type="int8")

    print("[Whisper] 文字起こし中...", flush=True)
    segments, _ = model.transcribe(audio_path, language=language, beam_size=5)

    entries = []
    for i, seg in enumerate(segments, start=1):
        start = format_srt_time(seg.start)
        end   = format_srt_time(seg.end)
        text  = seg.text.strip()
        entries.append(f"{i}\n{start} --> {end}\n{text}\n")
        print(f"[Whisper] {start} --> {end}: {text}", flush=True)

    with open(srt_path, "w", encoding="utf-8") as f:
        f.write("\n".join(entries))

    print(f"[Whisper] 完了: {srt_path}", flush=True)


if __name__ == "__main__":
    if len(sys.argv) != 5:
        print("Usage: whisper_transcribe.py <audio.wav> <model> <language> <output.srt>", file=sys.stderr)
        sys.exit(1)

    transcribe(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4])
