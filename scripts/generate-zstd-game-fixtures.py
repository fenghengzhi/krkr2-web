"""Independent hosted Python author and readback for ZIP methods 93 and 20."""

import hashlib
import io
import json
import os
from pathlib import Path
import platform
import shutil
import struct
import sys
import zipfile
import zlib

from compression import zstd


def digest_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while block := stream.read(65536):
            digest.update(block)
    return digest.hexdigest()


def fixture_name(identifier, method):
    suffix = "" if method == 93 else "-method20"
    return identifier + suffix + ".zip"


def frame_header(prefix):
    if len(prefix) < 5 or prefix[:4] != b"\x28\xb5\x2f\xfd":
        raise ValueError("Missing independently authored Zstandard frame")
    descriptor = prefix[4]
    single = bool(descriptor & 32)
    size_flag = descriptor >> 6
    offset = 5
    if descriptor & 24:
        raise ValueError("Unexpected reserved Zstandard header bits")
    window = None
    if not single:
        if len(prefix) <= offset:
            raise ValueError("Missing Zstandard window descriptor")
        value = prefix[offset]
        offset += 1
        base = 1 << (10 + (value >> 3))
        window = base + (base >> 3) * (value & 7)
    dictionary_bytes = [0, 1, 2, 4][descriptor & 3]
    size_bytes = ([1, 2, 4, 8] if single else [0, 2, 4, 8])[size_flag]
    if len(prefix) < offset + dictionary_bytes + size_bytes:
        raise ValueError("Truncated Zstandard frame header")
    dictionary = int.from_bytes(prefix[offset:offset + dictionary_bytes], "little")
    offset += dictionary_bytes
    content = int.from_bytes(prefix[offset:offset + size_bytes], "little") if size_bytes else None
    if size_flag == 1:
        content += 256
    if single:
        window = content
    independent = zstd.get_frame_info(prefix)
    if independent.decompressed_size != content or independent.dictionary_id != dictionary:
        raise ValueError("Independent frame metadata disagrees with recorded header bytes")
    if dictionary or window is None or window > 64 * 1024 ** 2:
        raise ValueError("Unexpected independent author dictionary/window")
    return {"windowBytes": window, "contentSize": content,
            "dictionaryId": dictionary, "checksum": bool(descriptor & 4)}


class MemberBytes(io.RawIOBase):
    """Expose one ZIP member's compressed extent to the independent decoder."""

    def __init__(self, source, size):
        super().__init__()
        self.source = source
        self.remaining = size

    def readable(self):
        return True

    def readinto(self, output):
        count = min(len(output), self.remaining)
        if not count:
            return 0
        block = self.source.read(count)
        if not block:
            raise EOFError("Truncated compressed ZIP member")
        output[:len(block)] = block
        self.remaining -= len(block)
        return len(block)


class Author:
    def __init__(self, output):
        self.output = output
        self.result = {
            "python": platform.python_version() + " / zipfile.ZIP_ZSTANDARD",
            "zstdVersion": list(zstd.zstd_version_info),
            "records": [],
        }
        self.save()

    def save(self):
        (self.output / "readback.json").write_text(json.dumps(self.result, indent=2) + "\n")

    def verify(self, identifier, expected, method=93, derived=None):
        path = self.output / fixture_name(identifier, method)
        entries = []
        with zipfile.ZipFile(path) as archive, path.open("rb") as raw:
            if set(archive.namelist()) != set(expected) or len(archive.infolist()) != len(expected):
                raise ValueError(f"Unexpected ZIP inventory: {path.name}")
            for info in archive.infolist():
                if info.compress_type != method:
                    raise ValueError(f"Incorrect ZIP method: {path.name}/{info.filename}")
                raw.seek(info.header_offset)
                header = raw.read(30)
                if len(header) != 30 or header[:4] != b"PK\x03\x04":
                    raise ValueError(f"Missing local ZIP header: {info.filename}")
                local_flags = struct.unpack_from("<H", header, 6)[0]
                if struct.unpack_from("<H", header, 8)[0] != method or local_flags != info.flag_bits:
                    raise ValueError(f"Local ZIP header mismatch: {info.filename}")
                name_size, extra_size = struct.unpack_from("<HH", header, 26)
                data_offset = info.header_offset + 30 + name_size + extra_size
                raw.seek(data_offset)
                digest = hashlib.sha256()
                crc = 0
                size = 0
                # CPython 3.14 preserves the original ZipInfo.compress_type,
                # but its decompressor dispatch only accepts method 93. Do
                # not change ZipInfo or monkey-patch that dispatch to claim a
                # method-20 read. Use its directory plus the independent stdlib
                # Zstandard decoder, bounded to the actual compressed extent.
                decoded = archive.open(info) if method == 93 else zstd.ZstdFile(MemberBytes(raw, info.compress_size), "rb")
                with decoded as stream:
                    while block := stream.read(65536):
                        digest.update(block)
                        crc = zlib.crc32(block, crc)
                        size += len(block)
                wanted = expected[info.filename]
                if size != wanted["size"] or digest.hexdigest() != wanted["sha256"] or crc != info.CRC:
                    raise ValueError(f"Independent readback differs: {path.name}/{info.filename}")
                raw.seek(data_offset)
                packed_digest = hashlib.sha256()
                remaining = info.compress_size
                prefix = b""
                while remaining:
                    block = raw.read(min(65536, remaining))
                    if not block:
                        raise ValueError(f"Truncated compressed member: {info.filename}")
                    if not prefix:
                        prefix = block[:18]
                    packed_digest.update(block)
                    remaining -= len(block)
                frame = frame_header(prefix)
                if frame["contentSize"] is not None and frame["contentSize"] != size:
                    raise ValueError(f"Frame size differs from independent decode: {info.filename}")
                entry = {
                    "name": info.filename, "size": size, "packed": info.compress_size,
                    "crc32": crc, "sha256": digest.hexdigest(), "method": method,
                    "flags": info.flag_bits, "localFlags": local_flags,
                    "packedSha256": packed_digest.hexdigest(), "frame": frame,
                }
                if derived:
                    previous = next(row for row in derived["entries"] if row["name"] == info.filename)
                    fields = ("size", "packed", "crc32", "sha256", "flags", "localFlags", "packedSha256", "frame")
                    if any(entry[key] != previous[key] for key in fields):
                        raise ValueError(f"Method-20 derivation changed member bytes: {info.filename}")
                entries.append(entry)
        record = {
            "id": identifier, "method": method, "file": path.name, "bytes": path.stat().st_size,
            "sha256": digest_file(path), "complete": True, "entries": entries,
            "readback": "zipfile" if method == 93 else "zipfile directory + compression.zstd.ZstdFile payload",
        }
        if derived:
            record["derivedFrom"] = {"file": derived["file"], "sha256": derived["sha256"],
                                     "methodFields": len(entries) * 2}
        self.result["records"].append(record)
        self.save()
        return record

    def legacy_method(self, identifier, expected, original):
        source = self.output / fixture_name(identifier, 93)
        target = self.output / fixture_name(identifier, 20)
        shutil.copyfile(source, target)
        with target.open("r+b") as stream:
            stream.seek(-22, 2)
            end = stream.read(22)
            if (end[:4] != b"PK\x05\x06" or struct.unpack_from("<H", end, 20)[0]
                    or struct.unpack_from("<HH", end, 4) != (0, 0)):
                raise ValueError(f"Expected ordinary classic ZIP: {target.name}")
            count = struct.unpack_from("<H", end, 10)[0]
            central = struct.unpack_from("<I", end, 16)[0]
            offset = central
            if count != len(expected):
                raise ValueError(f"Central inventory changed: {target.name}")
            for _ in range(count):
                stream.seek(offset)
                header = stream.read(46)
                if (len(header) != 46 or header[:4] != b"PK\x01\x02"
                        or struct.unpack_from("<H", header, 10)[0] != 93):
                    raise ValueError(f"Invalid central method: {target.name}")
                local = struct.unpack_from("<I", header, 42)[0]
                stream.seek(local)
                local_header = stream.read(30)
                if (len(local_header) != 30 or local_header[:4] != b"PK\x03\x04"
                        or struct.unpack_from("<H", local_header, 8)[0] != 93):
                    raise ValueError(f"Invalid local method: {target.name}")
                stream.seek(local + 8)
                stream.write(struct.pack("<H", 20))
                stream.seek(offset + 10)
                stream.write(struct.pack("<H", 20))
                offset += 46 + sum(struct.unpack_from("<HHH", header, 28))
            if offset != central + struct.unpack_from("<I", end, 12)[0]:
                raise ValueError(f"Unexpected central directory extent: {target.name}")
        self.verify(identifier, expected, 20, original)

    def finish(self, identifier, expected):
        original = self.verify(identifier, expected)
        self.legacy_method(identifier, expected, original)


def main():
    if os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted":
        raise RuntimeError("Independent ZIP authoring requires a GitHub-hosted runner")
    if sys.version_info < (3, 14) or zipfile.ZIP_ZSTANDARD != 93:
        raise RuntimeError("Python 3.14+ with compression.zstd is required")
    job = json.loads(Path(sys.argv[1]).read_text())
    output = Path(sys.argv[2])
    author = Author(output)
    writer = {"compression": zipfile.ZIP_ZSTANDARD, "compresslevel": 3, "allowZip64": False}
    reference = {row["name"]: Path(row["file"]).read_bytes() for row in job["reference"]}
    for row in job["reference"]:
        plain = reference[row["name"]]
        if len(plain) != row["size"] or hashlib.sha256(plain).hexdigest() != row["sha256"]:
            raise ValueError(f"Original SDK bookmark input changed: {row['name']}")
    for game in job["games"]:
        expected = {row["name"]: {"size": row["bytes"], "sha256": row["sha256"]} for row in game["inputs"]}
        path = output / fixture_name(game["id"], 93)
        with zipfile.ZipFile(game["file"]) as base, zipfile.ZipFile(path, "w", **writer) as archive:
            for info in base.infolist():
                plain = base.read(info)
                wanted = expected[info.filename]
                if len(plain) != wanted["size"] or hashlib.sha256(plain).hexdigest() != wanted["sha256"]:
                    raise ValueError(f"Original KAG input changed: {info.filename}")
                archive.writestr(info.filename, plain)
            for name, plain in reference.items():
                name = "Release/Reference/" + name
                archive.writestr(name, plain)
                expected[name] = {"size": len(plain), "sha256": hashlib.sha256(plain).hexdigest()}
        author.finish(game["id"], expected)
    with zipfile.ZipFile(output / "native-saves.zip", "w", **writer) as archive:
        for name, plain in reference.items():
            archive.writestr(name, plain)
    author.finish("native-saves", {name: {"size": len(plain), "sha256": hashlib.sha256(plain).hexdigest()}
                                   for name, plain in reference.items()})
    seed = Path(job["seedFile"]).read_bytes()
    written = 0
    digest = hashlib.sha256()
    with zipfile.ZipFile(output / "large.zip", "w", **writer) as archive:
        with archive.open("assets/chapter.bin", "w") as member:
            while written < job["largeSize"]:
                block = bytearray(seed)
                number = written // len(seed)
                struct.pack_into("<II", block, 0, number, number ^ 0xa5a5a5a5)
                block = block[:min(len(block), job["largeSize"] - written)]
                member.write(block)
                digest.update(block)
                written += len(block)
    author.finish("large", {"assets/chapter.bin": {"size": written, "sha256": digest.hexdigest()}})


if __name__ == "__main__":
    main()
