import sys,json,pathlib,gzip,hashlib
root=pathlib.Path(sys.argv[1]).resolve(); out=pathlib.Path(sys.argv[2]); boundary='rw-pages-bundle-20261226'
parts=[]
def add(name,data,ctype,filename=None):
    head=f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"'+(f'; filename="{filename}"' if filename else '')+f'\r\nContent-Type: {ctype}\r\n\r\n'
    parts.extend((head.encode(),data,b'\r\n'))
add('metadata',json.dumps({'main_module':'index.js','bindings':[]},separators=(',',':')).encode(),'application/json')
files=sorted(root.rglob('*'))
for file in files:
    if not file.is_file() or file.suffix not in ('.js','.wasm'):continue
    rel=file.relative_to(root).as_posix(); raw=file.read_bytes()
    if file.suffix=='.js':raw=raw.split(b'\n//# sourceMappingURL=')[0]
    add(rel,raw,'application/wasm' if file.suffix=='.wasm' else 'application/javascript+module',rel)
parts.append(f'--{boundary}--\r\n'.encode()); blob=b''.join(parts); assert len(blob)<=25*1024*1024
out.write_bytes(gzip.compress(blob,compresslevel=9));print('Packed',len(blob),'bytes; compressed',out.stat().st_size,'bytes; SHA-256',hashlib.sha256(blob).hexdigest())
