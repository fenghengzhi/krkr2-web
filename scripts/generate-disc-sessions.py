"""Build two Joliet sessions with ordinary cdrkit tools on GitHub's Linux host.
Only the cooked data tracks are retained. Tests wrap them independently as
CloneCD and Nero recordings, including a stereo track and recorded pregaps.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile


if os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("RUNNER_ENVIRONMENT") != "github-hosted":
    raise RuntimeError("The game disc author runs on a GitHub-hosted runner")

root = Path("out/verification/disc-volumes").resolve()
destination = root / "sessions"
destination.mkdir(exist_ok=True)
report = {
    "commit": os.environ["GITHUB_SHA"], "run": os.environ["GITHUB_RUN_ID"],
    "attempt": os.environ["GITHUB_RUN_ATTEMPT"], "commands": [], "images": [], "directories": [],
    "kernelComplete": False, "isoinfoComplete": False, "complete": False,
}


def run(*command):
    args = list(map(str, command))
    report["commands"].append(args)
    result = subprocess.run(args, capture_output=True, timeout=90)
    if result.stderr:
        print(result.stderr.decode(errors="replace"), flush=True)
    result.check_returncode()
    return result.stdout


def digest(data):
    return hashlib.sha256(data).hexdigest()


def master(directory, output, label, *options):
    run("genisoimage", "-quiet", "-R", "-J", "-input-charset", "utf-8", "-V", label,
        *options, "-o", output, directory)
    data = output.read_bytes()
    if not data or len(data) % 2048:
        raise ValueError("Incomplete ISO sectors")
    return data


def inspect(image, lba, expected):
    # Use the same ordinary Joliet invocation as the boot ISO at LBA 0.
    # Only an appended descriptor set needs the multisession offset.
    reader = ["isoinfo", *(["-T", lba] if lba else []), "-i", image, "-J"]
    listing = run(*reader, "-f")
    entries = listing.decode(errors="replace").splitlines()
    record = {"lba": lba, "listing": entries, "isoinfo": {}, "kernel": {}}
    report["directories"].append(record)
    paths = {}
    for entry in entries:
        name = entry.removesuffix(";1").lower()
        if name in paths:
            raise ValueError(f"Ambiguous Joliet path {name} at sector {lba}")
        paths[name] = entry
    for name, original in expected.items():
        path = paths.get("/" + name.lower())
        if path is None:
            record.setdefault("unlisted", []).append(name)
            continue
        payload = run(*reader, "-x", path)
        record["isoinfo"][name] = digest(payload)
        if payload != original:
            raise ValueError(f"Independent readback differs for {path}")

    # Read the *unchanged complete image* via the kernel as well. Select
    # the descriptor sector without shifting any earlier file extents.
    # norock forces the Joliet names even though genisoimage -M needs -R.
    hashes = {name: digest(data) for name, data in expected.items()}
    mount = Path(tempfile.mkdtemp(prefix="krkr-joliet-"))
    try:
        options = f"loop,ro,nosuid,nodev,noexec,norock,utf8,sbsector={lba}"
        run("sudo", "-n", "mount", "-t", "iso9660", "-o", options, image, mount)
        try:
            record["mount"] = json.loads(run("findmnt", "-J", "--mountpoint", mount))
            [volume] = record["mount"]["filesystems"]
            if volume["fstype"] != "iso9660" or "ro" not in volume["options"].split(","):
                raise ValueError(f"Not a read-only ISO mount at sector {lba}")
            for name, original in expected.items():
                payload = (mount / name).read_bytes()
                record["kernel"][name] = digest(payload)
                if payload != original:
                    raise ValueError(f"Kernel readback differs for {name} at sector {lba}")
        finally:
            run("sudo", "-n", "umount", mount)
    finally:
        # Never recursively remove a directory if unmounting failed.
        if not mount.is_mount():
            mount.rmdir()
    record["isoinfoComplete"] = record["isoinfo"] == hashes
    record["kernelComplete"] = record["kernel"] == hashes
    print(json.dumps(record), flush=True)
    return hashes


def author(mode, work):
    stage = work / "current"
    shutil.copytree(root / f"boot-{mode}-files", stage)
    project = stage / "DiscGame"
    base = b""
    inherited = b'"first recording"'
    template = (project / "data.xp3").read_bytes()
    if digest(template) != "5a1bdb7d33b7077a47ebfb889524c381216c44b65e8dc69d6c9cbb3453458644":
        raise ValueError("The original KAG XP3 is required")
    earlier = destination / "base.iso"
    if mode == "source":
        old = work / "old" / "DiscGame"
        old.mkdir(parents=True)
        shutil.move(project / "data.xp3", old / "data.xp3")
        (old / "Inherited.tjs").write_bytes(inherited)
        (old / "Press.tjs").write_bytes(b'"old"')
        base = master(old.parent, earlier, "KRKR_ORIGINAL")
        report["original"] = inspect(earlier, 0, {
            "DiscGame/data.xp3": template, "DiscGame/Press.tjs": b'"old"', "DiscGame/Inherited.tjs": inherited,
        })
    # Session one ends with four seconds of recorded music. In the
    # enhanced-CD case there is no earlier ISO to merge.
    audio = len(base) // 2048 + (150 if base else 0)
    lead_out = audio + 300
    lba = lead_out + 11250 + 150
    marker = b'"appended chapter"' if base else b'"enhanced edition"'
    (project / "Press.tjs").write_bytes(marker)
    output = destination / f"{mode}.iso"
    options = ["-C", f"0,{lba}"]
    if base:
        options += ["-M", earlier]
    update = master(stage, output, "KRKR_STORY", *options)
    if base and template in update:
        raise ValueError("A previous-session read must be necessary for the template")
    disc = work / "disc.iso"
    with disc.open("wb") as stream:
        stream.write(base)
        stream.seek(lba * 2048)
        stream.write(update)
    expected = {
        "DiscGame/data.xp3": template, "DiscGame/Press.tjs": marker,
        "DiscGame/AfterInit2.tjs": (project / "AfterInit2.tjs").read_bytes(),
        "DiscGame/patch.xp3": (project / "patch.xp3").read_bytes(),
        "Books/Scenes.zip": (stage / "Books/Scenes.zip").read_bytes(),
    }
    if base:
        expected["DiscGame/Inherited.tjs"] = inherited
    row = {
        "mode": mode, "baseBytes": len(base), "baseSha256": digest(base), "audioLba": audio,
        "leadOut": lead_out, "lba": lba, "bytes": len(update), "sha256": digest(update),
        "readback": inspect(disc, lba, expected),
    }
    report["images"].append(row)
    print(json.dumps(row), flush=True)


try:
    report["author"] = run("genisoimage", "--version").decode().strip()
    for mode in ("source", "bytecode"):
        with tempfile.TemporaryDirectory() as temp:
            author(mode, Path(temp))
    directories = report["directories"]
    for key in ("kernelComplete", "isoinfoComplete"):
        report[key] = len(directories) == 3 and all(row[key] for row in directories)
    report["complete"] = report["kernelComplete"] and report["isoinfoComplete"]
    if not report["complete"]:
        raise ValueError("Incomplete independent Joliet readback, see directories in manifest.json")
except Exception as error:
    report["error"] = str(error)
    raise
finally:
    (destination / "manifest.json").write_text(json.dumps(report, indent=2) + "\n")
