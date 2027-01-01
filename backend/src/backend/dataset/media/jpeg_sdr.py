"""Lossless HDR gain-map stripping for JPEG display endpoints.

Chromium/Skia can render persistent 1px compositor tile-seam grid artifacts when
zooming (CSS ``transform: scale()``) JPEGs containing an embedded HDR gain map
(Apple HDR Gain Map via APP2 MPF, Android Ultra HDR via XMP ``hdrgm``, or
ISO 21496-1 gain map metadata).

LoRA training pipelines (Pillow / PyTorch / ai-toolkit) always decode only the
primary SDR JPEG stream and ignore auxiliary gain maps. Stripping the gain-map
metadata and trailing auxiliary image losslessly at serve time (without touching
the user's file on disk or re-encoding DCT coefficients) keeps browser previews
bit-for-bit aligned with training input and prevents Skia gain-map tile seams.
"""

from __future__ import annotations

import os
import struct
from pathlib import Path

_JPEG_EXTENSIONS = frozenset({".jpg", ".jpeg", ".jpe", ".jfif"})
_MAX_SDR_SCAN_BYTES = 64 * 1024 * 1024  # 64 MiB safety cap
_MAX_XMP_HEADER_BYTES = 256 * 1024

_XMP_PREFIX = b"http://ns.adobe.com/xap/1.0/\x00"
_MPF_PREFIX = b"MPF\x00"
_ISO_GAINMAP_PREFIX = b"urn:iso:std:iso:ts:21496"
_AROT_PREFIX = b"AROT"

_GAINMAP_SIGNATURES: tuple[bytes, ...] = (
    b"HDRGainMap",
    b"hdrgainmap",
    b"hdr-gain-map",
    b"hdrgm",
    b"urn:iso:std:iso:ts:21496",
    b"GainMap",
)


def _has_gainmap_signature(blob: bytes) -> bool:
    return any(sig in blob for sig in _GAINMAP_SIGNATURES)


def _is_gainmap_xmp(payload: bytes) -> bool:
    return payload.startswith(_XMP_PREFIX) and _has_gainmap_signature(payload)


def _has_jpeg_gainmap_header(path: Path) -> bool:
    """Fast header-only pre-check to avoid reading normal SDR JPEGs into memory."""
    if path.suffix.lower() not in _JPEG_EXTENSIONS:
        return False
    try:
        file_size = path.stat().st_size
    except OSError:
        return False
    if file_size < 4 or file_size > _MAX_SDR_SCAN_BYTES:
        return False

    try:
        with path.open("rb") as fh:
            if fh.read(2) != b"\xff\xd8":
                return False
            while True:
                b = fh.read(1)
                if not b or b != b"\xff":
                    return False
                while b == b"\xff":
                    b = fh.read(1)
                    if not b:
                        return False
                marker = b[0]
                if marker in (0xDA, 0xD9):  # SOS or EOI reached with no gainmap headers
                    return False
                if marker == 0x01 or 0xD0 <= marker <= 0xD7:
                    continue
                len_bytes = fh.read(2)
                if len(len_bytes) != 2:
                    return False
                seg_len = struct.unpack(">H", len_bytes)[0]
                if seg_len < 2:
                    return False
                payload_len = seg_len - 2
                if marker == 0xE2:  # APP2
                    head = fh.read(min(payload_len, 32))
                    if head.startswith(_MPF_PREFIX) or head.startswith(_ISO_GAINMAP_PREFIX):
                        return True
                    rem = payload_len - len(head)
                    if rem > 0:
                        fh.seek(rem, os.SEEK_CUR)
                elif marker == 0xE1:  # APP1
                    head = fh.read(min(payload_len, 32))
                    if head.startswith(_XMP_PREFIX) and payload_len <= _MAX_XMP_HEADER_BYTES:
                        rest = fh.read(payload_len - len(head))
                        if _has_gainmap_signature(head + rest):
                            return True
                    else:
                        rem = payload_len - len(head)
                        if rem > 0:
                            fh.seek(rem, os.SEEK_CUR)
                else:
                    fh.seek(payload_len, os.SEEK_CUR)
    except OSError:
        return False


def strip_jpeg_gainmap_bytes(data: bytes) -> bytes | None:
    """Return a lossless SDR JPEG without HDR gain-map data, or ``None`` if passthrough applies.

    Preserves EXIF, ICC profiles, quantization/Huffman tables, and every byte of
    compressed image scan data (including progressive multi-scan JPEGs). Returns
    ``None`` for standard SDR JPEGs, non-HDR MPF JPEGs, or malformed streams so
    callers can fall back to serving the original file unchanged.
    """
    n = len(data)
    if n < 4 or data[0:2] != b"\xff\xd8":
        return None

    out = bytearray(b"\xff\xd8")
    pos = 2
    has_direct_gainmap = False
    has_mpf = False
    seen_sos = False

    while pos < n:
        if data[pos] != 0xFF:
            return None
        while pos < n and data[pos] == 0xFF:
            pos += 1
        if pos >= n:
            return None
        marker = data[pos]
        pos += 1

        if marker == 0xD9:  # EOI
            if not seen_sos:
                return None
            out.extend(b"\xff\xd9")
            trailing = data[pos:]
            is_gainmap = has_direct_gainmap or (
                has_mpf and bool(trailing) and _has_gainmap_signature(trailing)
            )
            return bytes(out) if is_gainmap else None

        if marker == 0x01 or 0xD0 <= marker <= 0xD7:
            out.extend((0xFF, marker))
            continue

        if pos + 2 > n:
            return None
        seg_len = struct.unpack(">H", data[pos : pos + 2])[0]
        seg_end = pos + seg_len
        if seg_len < 2 or seg_end > n:
            return None

        if marker == 0xDA:  # SOS
            seen_sos = True
            out.extend((0xFF, marker))
            out.extend(data[pos:seg_end])
            scan_start = seg_end
            pos = seg_end
            while True:
                ff_pos = data.find(0xFF, pos)
                if ff_pos == -1 or ff_pos + 1 >= n:
                    return None
                j = ff_pos + 1
                while j < n and data[j] == 0xFF:
                    j += 1
                if j >= n:
                    return None
                nxt = data[j]
                if nxt == 0x00 or 0xD0 <= nxt <= 0xD7:
                    pos = j + 1
                    continue
                pos = ff_pos
                break
            out.extend(data[scan_start:pos])
            continue

        payload = data[pos + 2 : seg_end]
        drop_segment = False
        if marker == 0xE2:  # APP2
            if payload.startswith(_MPF_PREFIX):
                has_mpf = True
                drop_segment = True
            elif payload.startswith(_ISO_GAINMAP_PREFIX):
                has_direct_gainmap = True
                drop_segment = True
        elif marker == 0xE1 and _is_gainmap_xmp(payload):  # APP1 XMP
            has_direct_gainmap = True
            drop_segment = True
        elif marker == 0xEA and payload.startswith(_AROT_PREFIX):
            # Apple AROT offset table becomes stale once APP2 MPF is removed.
            drop_segment = True

        if not drop_segment:
            out.extend((0xFF, marker))
            out.extend(data[pos:seg_end])
        pos = seg_end

    return None


def load_sdr_jpeg_bytes(path: Path) -> bytes | None:
    """Return lossless SDR JPEG bytes if ``path`` carries an HDR gain map, else ``None``."""
    if not _has_jpeg_gainmap_header(path):
        return None
    try:
        raw = path.read_bytes()
    except OSError:
        return None
    return strip_jpeg_gainmap_bytes(raw)
