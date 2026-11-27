"""Run the pure artillery engine, lazy-entry and UI helper contracts in the main test suite."""
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
# Git Bash's extensionless node shim expects a TTY; invoke the native binary on Windows.
node = shutil.which('node.exe') or shutil.which('node')
if not node:
    raise SystemExit('Node.js is required for the artillery unit contracts')
result = subprocess.run([node, '--test', 'test/tanks_engine_test.cjs', 'test/tanks_entry_test.cjs',
                         'test/tanks_ui_test.cjs'], cwd=ROOT, timeout=180)
if result.returncode:
    raise SystemExit(result.returncode)
print('PASS artillery engine, entry and UI helper contracts')
