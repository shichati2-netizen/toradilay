import re
import subprocess
import sys
from zipfile import ZIP_DEFLATED, ZipFile

version = sys.argv[1]
if not re.fullmatch(r"1\.0\.\d+-\d+", version) or version == "1.0.567-1":
    raise ValueError("Invalid target test version.")
reference = "2fbee2d769f68da74719be2ccf695fe9e7acb4e6"
names = ("Enable-Test-Update.cmd", "Enable-Test-Update.ps1", "portable-update.cjs", "portable-update.ps1")
changes = {b"1.0.563-1": b"1.0.567-1", b"1.0.567-1": version.encode()}
with ZipFile("dist-electron/Kinyan-Daat-Enable-Test-Update-567.zip", "x", compression=ZIP_DEFLATED) as output:
    for name in names:
        contents = subprocess.check_output(["git", "show", f"{reference}:windows-test-updater/{name}"])
        if name == "portable-update.cjs" and any(key not in contents for key in changes):
            raise ValueError("Setup template does not contain the base and test target.")
        output.writestr(name, re.sub(rb"1\.0\.(?:563|567)-1", lambda match: changes[match[0]], contents))
