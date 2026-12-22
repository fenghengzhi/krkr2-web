"""Create actual ZIP/PPMd files on the shared Ubuntu runner. No Web codec imports."""

import hashlib
import json
from pathlib import Path
import platform
import shutil
import struct
import subprocess
import sys
import zipfile
import zlib

source, output = map(Path, sys.argv[1:])
job, work = json.loads(source.read_text()), source.parent
tool = shutil.which("7zz") or shutil.which("7z")
if not tool:
    raise RuntimeError("7-Zip not installed")
result = {"python": platform.python_version() + " / zipfile", "tool": tool, "records": []}


def run(cwd, *args):
    print(tool, *args, flush=True)
    subprocess.run([tool, *args], cwd=cwd, check=True, timeout=90)


def measure(path):
    digest, crc, size = hashlib.sha256(), 0, 0
    with path.open("rb") as stream:
        while chunk := stream.read(65536):
            digest.update(chunk)
            crc = zlib.crc32(chunk, crc)
            size += len(chunk)
    return size, crc, digest.hexdigest()


def release(identifier, members, level, order, memory_mib=16):
    folder = work / identifier
    recovered = work / (identifier + "-extracted")
    archive = output / (identifier + ".zip")
    archive.unlink(missing_ok=True)
    expected = {}
    for name, chunks in members:
        path = folder / name
        path.parent.mkdir(exist_ok=True, parents=True)
        with path.open("wb") as stream:
            for chunk in chunks:
                stream.write(chunk)
        expected[name] = measure(path)
    run(folder, "a", "-bd", "-tzip", "-mm=PPMd", "-mmt=1", "-mx=" + str(level),
        "-mmem=" + str(memory_mib) + "m", "-mo=" + str(order), str(archive), *expected)
    run(folder, "l", "-slt", str(archive))
    run(folder, "x", "-bd", "-y", "-o" + str(recovered), str(archive))

    # 7-Zip can choose Store when a small file would grow. Require PPMd
    # on the actual story, SDK bookmark and large asset for each case.
    entries = []
    with zipfile.ZipFile(archive) as index, archive.open("rb") as raw:
        files = [info for info in index.infolist() if not info.is_dir()]
        if sorted(info.filename for info in files) != sorted(expected):
            raise ValueError("Unexpected member inventory")
        for info in files:
            name, method = info.filename, info.compress_type
            size, crc, digest = measure(recovered / name)
            if (size, crc, digest) != expected[name] or info.CRC != crc or info.file_size != size:
                raise ValueError("Independent 7-Zip readback mismatch in " + name)
            raw.seek(info.header_offset)
            header = raw.read(30)
            if header[:4] != b"PK\x03\x04" or struct.unpack_from("<H", header, 8)[0] != method:
                raise ValueError("Wrong local ZIP method in " + name)
            raw.seek(sum(struct.unpack_from("<HH", header, 26)), 1)
            packed = raw.read(info.compress_size)
            if len(packed) != info.compress_size or method not in (0, 98):
                raise ValueError("Unexpected compressed data in " + name)
            entry = {"name": name, "method": method, "size": size, "packed": len(packed),
                     "sha256": digest, "crc32": crc, "packedSha256": hashlib.sha256(packed).hexdigest()}
            if method == 98:
                fields = struct.unpack_from("<H", packed)[0]
                memory, restore = 1 + ((fields >> 4) & 255), fields >> 12
                if (fields & 15) + 1 != order or memory > memory_mib or restore not in (0, 1):
                    raise ValueError("Unexpected PPMd parameters in " + name)
                if identifier == "large" and memory != memory_mib:
                    raise ValueError("Missing full-sized model in " + name)
                entry["ppmd"] = {"order": order, "memoryMiB": memory, "restore": restore}
            elif identifier == "large" or name.endswith(("native-bookmark.tjs", "/first.ks")):
                raise ValueError("Missing actual PPMd data in " + name)
            entries.append(entry)
    size, _, digest = measure(archive)
    result["records"].append({"id": identifier, "file": archive.name, "complete": True,
                              "bytes": size, "sha256": digest, "entries": entries})
    (output / "readback.json").write_text(json.dumps(result, indent=2) + "\n")


def checked(data, size, digest):
    if len(data) != size or hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("Original authoring input changed")
    return data


def numbered_blocks():
    seed = Path(job["seedFile"]).read_bytes()
    for at in range(0, job["largeSize"], len(seed)):
        block = bytearray(seed)
        number = at // len(seed)
        struct.pack_into("<II", block, 0, number, number ^ 0xa5a5a5a5)
        yield block[:job["largeSize"] - at]


bookmarks = {row["name"]: checked(Path(row["file"]).read_bytes(), row["size"], row["sha256"]) for row in job["reference"]}
for game in job["games"]:
    with zipfile.ZipFile(game["file"]) as base:
        members = [(row["name"], [checked(base.read(row["name"]), row["bytes"], row["sha256"])]) for row in game["inputs"]]
        binary = game["id"] == "bytecode"
        release(game["id"], members + [("Release/Reference/" + name, [data]) for name, data in bookmarks.items()],
                7 if binary else 5, 16 if binary else 8)
release("native-saves", [(name, [data]) for name, data in bookmarks.items()], 5, 2)
# The two extra assets exceed the one-MiB cursor threshold. Alternating
# between them must not require two resident 32-MiB models at once.
release("large", [("assets/chapter.bin", numbered_blocks()),
                  ("assets/opening.bin", [b"abcd" * 16384] * 40),
                  ("assets/ending.bin", [b"0123" * 16384] * 40)], 5, 4, 32)
