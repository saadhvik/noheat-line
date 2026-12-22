"""Local speech in and out for LiveKit: faster-whisper and Piper. No cloud speech service needed."""
import asyncio
import os
import re
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel
from livekit import rtc
from livekit.agents import stt, tts, utils
from livekit.agents.types import DEFAULT_API_CONNECT_OPTIONS, NOT_GIVEN

HINT = ("A New York City tenant is calling about heat or hot water. Bronx, Brooklyn, Manhattan, Queens, Staten Island. "
        "Avenue, Street, Boulevard, Grand Concourse.")


_ONES = {w: i for i, w in enumerate(["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"])} | {"oh": 0}
_TENS = {w: 10 * i for i, w in enumerate(["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"], 2)}
_WORD = "|".join([*_TENS, *_ONES])
_RUN = re.compile(rf"\b(?:{_WORD})(?:[\s,-]+(?:{_WORD}))+\b", re.IGNORECASE)


def digits(text: str) -> str:
    """'seven, two, four Wortman' -> '724 Wortman'. People read house numbers out digit by digit."""
    def join(m: re.Match) -> str:
        words, out, i = re.findall(r"[a-z]+", m[0].lower()), "", 0
        while i < len(words):
            w = words[i]
            if w in _TENS and i + 1 < len(words) and 0 < _ONES.get(words[i + 1], 0) < 10:
                out += str(_TENS[w] + _ONES[words[i + 1]])
                i += 1
            else:
                out += str(_TENS.get(w, _ONES.get(w)))
            i += 1
        return out
    text = re.sub(r"\b(\d)\.(\d\d)\b(?!\s*(?:%|percent|dollars))", r"\1\2", text)  # Whisper hears "7.24" in "seven two four"
    return _RUN.sub(join, text)


class Whisper(stt.STT):
    def __init__(self, size: str | None = None):
        super().__init__(capabilities=stt.STTCapabilities(streaming=False, interim_results=False))
        self.size = size or os.environ.get("NOHEAT_WHISPER", "small.en")
        self._m = WhisperModel(self.size, device="cpu", compute_type="int8", cpu_threads=8)

    @property
    def model(self) -> str:
        return self.size

    def text(self, pcm16k: np.ndarray) -> str:
        segments, _ = self._m.transcribe(pcm16k, language="en", beam_size=1, initial_prompt=HINT,
                                         condition_on_previous_text=False, vad_filter=False)
        return digits(" ".join(s.text.strip() for s in segments if s.no_speech_prob < 0.8).strip())

    async def _recognize_impl(self, buffer, *, language=NOT_GIVEN, conn_options=DEFAULT_API_CONNECT_OPTIONS):
        frame = rtc.combine_audio_frames(buffer)
        if frame.sample_rate != 16000:
            r = rtc.AudioResampler(frame.sample_rate, 16000, num_channels=frame.num_channels)
            frame = rtc.combine_audio_frames([*r.push(frame), *r.flush()])
        pcm = np.frombuffer(frame.data, dtype=np.int16).astype(np.float32) / 32768
        text = await asyncio.to_thread(self.text, pcm)
        return stt.SpeechEvent(type=stt.SpeechEventType.FINAL_TRANSCRIPT,
                               alternatives=[stt.SpeechData(language="en", text=text)])


class Piper(tts.TTS):
    def __init__(self, voice: str | None = None):
        from piper_tts import PiperVoice
        path = Path(voice or os.environ.get("NOHEAT_VOICE", "data/voices/en_US-lessac-medium.onnx"))
        self._v = PiperVoice.load(path)
        super().__init__(capabilities=tts.TTSCapabilities(streaming=False),
                         sample_rate=self._v.config.sample_rate, num_channels=1)

    def pcm(self, text: str) -> bytes:
        return b"".join(c.audio_int16_bytes for c in self._v.synthesize(text))

    def synthesize(self, text, *, conn_options=DEFAULT_API_CONNECT_OPTIONS):
        return _Speech(tts=self, input_text=text, conn_options=conn_options)


class _Speech(tts.ChunkedStream):
    async def _run(self, out) -> None:
        out.initialize(request_id=utils.shortuuid(), sample_rate=self._tts.sample_rate, num_channels=1,
                       mime_type="audio/pcm")
        out.push(await asyncio.to_thread(self._tts.pcm, self.input_text))
        out.flush()
