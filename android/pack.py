"""Bundle only the files on the verified offline manifest, never API data or session keys."""
import hashlib
import json
from pathlib import Path
import re
import sys
import zipfile

tmp = Path(sys.argv[1])
root = Path("client/dist").resolve()
manifest = json.loads(re.search(r"const files = (\{.*?\});", (root/"offline/sw.js").read_text()).group(1))
assert "/offline/index.html" in manifest and any(k.startswith('/roster-maps/') for k in manifest)
with zipfile.ZipFile(tmp / "base.apk", "a", compression=zipfile.ZIP_DEFLATED) as apk:
    apk.write(tmp / "dex/classes.dex", "classes.dex")
    for path, digest in manifest.items():
        source = (root / path.lstrip("/")).resolve()
        if not source.is_relative_to(root) or not path.startswith(("/offline/", "/assets/", "/roster-maps/")):
            raise ValueError(path)
        data = source.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Build changed while packaging " + path)
        if path == "/offline/index.html":
            path = "/offline/android.html"
            data = data.replace(b'<link rel="manifest" href="/offline/app.webmanifest" />', b'')
        apk.writestr("assets/www" + path, data)
print("Embedded resources:", len(manifest))
