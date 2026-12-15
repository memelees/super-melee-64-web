"""Assemble headless source from two pinned GitHub code trees, never local game files.

Usage: python3 public-sources.py <smash-royale checkout> <melee-pc checkout> <empty output>
The project sources below come from Git objects at the pins, not working edits.
"""
from pathlib import Path
import hashlib
import json
import os
import subprocess
import sys

ROYALE = '5dd75da6c3d660e9b882f6ec1e631b0572b2d99b'
ENGINE = '0cc24fee6b8e7dd7a9233daa126829d374fe1f40'
def archive(repo, revision, parts, target):
    target.mkdir(parents=True)
    with subprocess.Popen(['git', '-C', repo, 'archive', revision, '--', *parts], stdout=subprocess.PIPE) as git:
        subprocess.run(['tar','-x','-C',target],stdin=git.stdout,check=True)
    if git.returncode: raise SystemExit(f'Cannot read pinned Git sources at {revision}')

def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()

if len(sys.argv) != 4: raise SystemExit(__doc__)
royale_repo, engine_repo, out = map(lambda s:Path(s).resolve(),sys.argv[1:])
royale, engine = out/'smash-royale', out/'melee-pc'
archive(royale_repo, ROYALE, ['tools/melee3d','native/mac','native/gd-runtime'], royale)
sys.path.insert(0,str(royale/'tools/melee3d'))
import native_mac
from native_bridge import prepare_bridge
from native_compatibility import stage_module

source = royale/'native/mac'
meta = json.loads((source/'capacity.json').read_text())
patch = source/'capacity.patch'
if meta['base_revision'] != ENGINE or meta['patch_sha256'] != sha(patch):
    raise SystemExit('Patch metadata does not match pinned engine')
other = [name for name in meta['patched_files'] if not name.startswith('src/')]
archive(engine_repo, ENGINE, ['src','platforms/browser','tools/browser','extern/aurora/include',
                                'extern/aurora/lib/dolphin/mtx','extern/aurora/lib/dolphin/os',*other],engine)
# Operate strictly on the extracted tree even inside an unrelated Git checkout.
subprocess.run(['git','apply',str(patch)],check=True,cwd=engine,
               env={**os.environ,'GIT_CEILING_DIRECTORIES':str(out)})
for name,checksum in meta['patched_files'].items():
    if sha(engine/name) != checksum:
        raise SystemExit(f'Patched source differs: {name}')
for name in native_mac.GAME_MODULES:
    if not name.endswith(('.h','.c','.inc')) or name in ('m3d_title_mesh.inc','m3d_title.inc'): continue
    stage_module(source/name,engine/'src/pc'/name)
for name in native_mac.GENERATED:
    stage_module(source/'generated'/name,engine/'src/pc'/name)
prepare_bridge(out/'mac-runtime')
print(f'Prepared {engine} + {out/"mac-runtime"}')
