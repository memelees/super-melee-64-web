"""Adapt 999sian/melee-pc's platforms/browser/dvd.c for the headless engine."""
from pathlib import Path
import sys
source = Path(sys.argv[1]).read_text()
begin = source.index('EM_JS(int, browser_disc_read')
end = source.index('// clang-format on',begin)
source = source[:begin]+'''// All backing data has been read into the local cache before the first tick.
EM_JS(int, browser_disc_read, (void* dst,unsigned offset,unsigned size), {
 dst >>>= 0; offset >>>= 0; size >>>= 0;
 if (!Module.discFile || offset+size>Module.discFile.size || dst+size>HEAPU8.length)
    throw Error("Invalid fighter archive range");
 if (!size) return 0;
 const data=Module.readDiscSync(offset,size);
 if (!data || data.length!==size) throw Error("Incomplete fighter archive");
 HEAPU8.set(data,dst);
 return size;
});
''' +source[end:]
source = source.replace('if (f <= d ||', 'if (be32(h+28) != 0xc2339f3d || d<0x440 || fst_size<12 || f <= d ||')
source = source.replace('    return entries > 0 && entries * 12 < fst_size;', '''    if (!entries || entries > (fst_size-1)/12 || !isdir(0)) return false;
    for (unsigned i=1; i<entries; ++i) {
        const unsigned n=field(i,0)&0xffffff;
        if (n>=fst_size-entries*12 || !memchr(name(i),0,fst_size-entries*12-n)) return false;
        if (isdir(i)) {
            if (field(i,2)<=i || field(i,2)>entries || field(i,1)>=i || !isdir(field(i,1))) return false;
        } else if (field(i,2)>UINT32_MAX-field(i,1)) return false;
    }
    return true;''')
source = source.replace('if (i == end)', 'if (i >= end)')
source = source.replace('    extern void browser_yield(void);\n    browser_yield();','')
source = source.replace(' (a cache miss suspends the wasm)', '')
Path(sys.argv[2]).write_text(source)
