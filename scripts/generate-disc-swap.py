"""Create two game media with distinct contents at identical KRKR storage paths."""
from io import BytesIO
from pathlib import Path
import codecs
import hashlib
import json
import os
import struct
import subprocess
import tempfile
import zipfile


def create_image(out, edition, value, rgb):
    def scenario(text):
        return codecs.BOM_UTF16_LE + (text + '\r\n').encode('utf-16-le')

    # Leave the game in a called label while the medium changes. The
    # caller's physical line must still match when returning on the old disc.
    act = scenario(f'*gate|Disc {edition}\r\n'
                   f'[sign disc={edition}][call target=*room][resume disc={edition}][done]\r\n'
                   f'*room\r\n[inside disc={edition}][return]\r\n'
                   '*reload\r\n[jump storage=act.ks target=*gate]')
    chapters = {'packed.ks': scenario(f'*gate\r\n[sign disc={edition}][end disc={edition}]')}
    if edition == 'B':
        chapters['priority.ks'] = scenario('[sign disc=bonus]')
    packed = BytesIO()
    with zipfile.ZipFile(packed, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('bonus.tjs', str(value))
        for name, data in chapters.items():
            archive.writestr(name, data)
    color = bytes(reversed(rgb)) + b'\0'
    bmp = struct.pack('<2sIHHI', b'BM', 58, 0, 0, 54)
    bmp += struct.pack('<IiiHHIIiiII', 40, 1, 1, 1, 24, 0, 4, 0, 0, 0, 0) + color
    files = {'Art.bmp': bmp, 'Archive.zip': packed.getvalue(), f'Routes/only{edition}.tjs': b'true',
             'Routes/scene.ks': codecs.BOM_UTF16_LE + edition.encode('utf-16-le'), 'Routes/act.ks': act}
    image = out / f'swap-{edition}.iso'
    with tempfile.TemporaryDirectory() as stage:
        for name, data in files.items():
            path = Path(stage) / name
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(data)
        subprocess.run(['genisoimage', '-quiet', '-J', '-V', 'KRKR_SWAP_' + edition, '-o', image, stage], check=True)
    listing = subprocess.check_output(['isoinfo', '-i', image, '-J', '-f']).decode().splitlines()
    names = {name.split(';', 1)[0]: name for name in listing}
    observations = {}
    for name, expected in files.items():
        data = subprocess.check_output(['isoinfo', '-i', image, '-J', '-x', names['/' + name]])
        if data != expected:
            raise ValueError(f'Extracted bytes differ for {edition}/{name}')
        observations[name] = hashlib.sha256(data).hexdigest()
        if name == 'Archive.zip':
            with zipfile.ZipFile(BytesIO(data)) as archive:
                if set(archive.namelist()) != {'bonus.tjs', *chapters} or archive.testzip() is not None:
                    raise ValueError(f'Archive members differ for {edition}')
                for member, original in chapters.items():
                    extracted = archive.read(member)
                    if extracted != original:
                        raise ValueError(f'Chapter bytes differ for {edition}/{member}')
                    observations[name + '>' + member] = hashlib.sha256(extracted).hexdigest()
    return {'file': image.name, 'sha256': hashlib.sha256(image.read_bytes()).hexdigest(), 'members': observations}


if __name__ == '__main__':
    assert os.environ.get('GITHUB_ACTIONS') == 'true' and os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted'
    output = Path('out/verification/disc-volumes')
    discs = [create_image(output, 'A', 41, bytes.fromhex('336699')),
             create_image(output, 'B', 82, bytes.fromhex('996633'))]
    (output / 'swap-discs.json').write_text(json.dumps(discs, indent=2) + '\n', encoding='utf-8')
