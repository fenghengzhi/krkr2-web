"""Independent hosted author for method 95 using Python zipfile and liblzma."""

import hashlib
import io
import json
import lzma
from pathlib import Path
import platform
import struct
import sys
import zipfile
import zlib

job = json.loads(Path(sys.argv[1]).read_text())
output = Path(sys.argv[2])
result = {"python": platform.python_version() + " / lzma.FORMAT_XZ", "records": []}


def release(identifier, members):
    # zipfile writes the directory, offsets, flags and names. It doesn't have
    # a method-95 writer, so store each XZ stream verbatim and update the two
    # headers with its method, original size and original CRC.
    path = output / (identifier + ".zip")
    expected = {}
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_STORED) as archive:
        for name, chunks in members:
            enc = lzma.LZMACompressor(format=lzma.FORMAT_XZ, check=lzma.CHECK_CRC64, preset=1)
            digest, size, crc = hashlib.sha256(), 0, 0
            with archive.open(name, "w") as dest:
                for chunk in chunks:
                    digest.update(chunk)
                    size += len(chunk)
                    crc = zlib.crc32(chunk, crc)
                    dest.write(enc.compress(chunk))
                dest.write(enc.flush())
            expected[name] = (size, crc, digest.hexdigest())
    data = bytearray(path.read_bytes())
    with zipfile.ZipFile(path) as archive:
        at = archive.start_dir
        for info in archive.infolist():
            local = info.header_offset
            if data[at:at+4] != b"PK\x01\x02" or data[local:local+4] != b"PK\x03\x04" or info.flag_bits & 8:
                raise ValueError("Unexpected zipfile structure")
            size, crc, _ = expected[info.filename]
            for header in (local, at + 2):
                struct.pack_into("<H", data, header + 4, 63)
                struct.pack_into("<H", data, header + 8, 95)
                struct.pack_into("<I", data, header + 14, crc)
                struct.pack_into("<I", data, header + 22, size)
            at += 46 + sum(struct.unpack_from("<HHH", data, at + 28))
        if data[at:at+4] != b"PK\x05\x06":
            raise ValueError("Incomplete method-95 directory")
    path.write_bytes(data)
    entries = []
    with zipfile.ZipFile(path) as archive:
        if archive.namelist() != list(expected):
            raise ValueError("Member inventory changed")
        for info in archive.infolist():
            local = info.header_offset
            if info.compress_type != 95 or struct.unpack_from("<H", data, local + 8)[0] != 95:
                raise ValueError("Wrong compression method")
            start = local + 30 + sum(struct.unpack_from("<HH", data, local + 26))
            packed = data[start:start + info.compress_size]
            digest, size, crc = hashlib.sha256(), 0, 0
            with lzma.LZMAFile(io.BytesIO(packed), format=lzma.FORMAT_XZ) as decoded:
                while chunk := decoded.read(65536):
                    digest.update(chunk)
                    size += len(chunk)
                    crc = zlib.crc32(chunk, crc)
            if (size, crc, digest.hexdigest()) != expected[info.filename] or info.CRC != crc or info.file_size != size:
                raise ValueError("Independent XZ readback failed for " + info.filename)
            entries.append({"name": info.filename, "size": size, "packed": len(packed), "method": 95,
                            "crc32": crc, "sha256": digest.hexdigest(), "packedSha256": hashlib.sha256(packed).hexdigest()})
    result["records"].append({"id": identifier, "file": path.name, "bytes": len(data), "complete": True,
                              "sha256": hashlib.sha256(data).hexdigest(), "entries": entries})
    (output / "readback.json").write_text(json.dumps(result, indent=2) + "\n")


def numbered_blocks():
    seed = Path(job["seedFile"]).read_bytes()
    for at in range(0, job["largeSize"], len(seed)):
        block = bytearray(seed)
        number = at // len(seed)
        struct.pack_into("<II", block, 0, number, number ^ 0xa5a5a5a5)
        yield block[:job["largeSize"] - at]


def checked(data, size, digest):
    if len(data) != size or hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("Original authoring input changed")
    return data


bookmarks = {row["name"]: checked(Path(row["file"]).read_bytes(), row["size"], row["sha256"]) for row in job["reference"]}
for game in job["games"]:
    with zipfile.ZipFile(game["file"]) as base:
        members = [(row["name"], [checked(base.read(row["name"]), row["bytes"], row["sha256"])]) for row in game["inputs"]]
        release(game["id"], members + [("Release/Reference/" + name, [plain]) for name, plain in bookmarks.items()])
release("native-saves", [(name, [plain]) for name, plain in bookmarks.items()])
release("large", [("assets/chapter.bin", numbered_blocks())])
