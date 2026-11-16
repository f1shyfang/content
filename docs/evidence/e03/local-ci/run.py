from pathlib import Path
import datetime
import json
import os
import subprocess
import time

root = Path.cwd()
output = root / 'artifacts/e03/local-ci'
steps = [
    ('dependencies', ['npm', 'ci']),
    ('electron-install', ['npm', 'run', 'setup:electron']),
    ('generation', ['npm', 'run', 'generate:check']),
    ('boundaries', ['npm', 'run', 'arch:boundaries']),
    ('types', ['npm', 'run', 'typecheck']),
    ('lint', ['npm', 'run', 'lint']),
    ('architecture', ['npm', 'run', 'arch:check']),
    ('negative-fixtures', ['npm', 'run', 'arch:test-negative']),
    ('tests', ['npm', 'test']),
    ('browser-install', ['npx', 'playwright', 'install', 'chromium']),
    ('recovery', ['npm', 'run', 'test:recovery']),
    ('build', ['npm', 'run', 'build']),
    ('verification-runtime', ['xvfb-run', '-a', 'npm', 'run', 'test:verification-runtime']),
    ('scaffold', ['xvfb-run', '-a', 'npm', 'run', 'test:scaffold']),
    ('electron', ['xvfb-run', '-a', 'npm', 'run', 'test:e2e']),
    ('package', ['xvfb-run', '-a', 'npm', 'run', 'test:package']),
]
record = {
    'status': 'RUNNING',
    'startedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'head': subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip(),
    'node': subprocess.check_output(['node', '--version'], text=True).strip(),
    'workflow': '.github/workflows/verify.yml',
    'hostPreparation': [
        'Use the existing host browser libraries instead of sudo apt from playwright install --with-deps. Recovery browser tests still run.',
        'Use existing extracted xdotool and ImageMagick through DUNE_NATIVE_TOOLS instead of sudo apt. All six package checks still run.',
        'Checkout, setup-node cache and upload-artifact are hosted infrastructure steps. Local logs and reports are retained here.',
    ],
    'steps': [],
}
env = dict(os.environ)
env['DUNE_NATIVE_TOOLS'] = str(root / 'artifacts/e03/native-tools')

def save():
    (output / 'run.json').write_text(json.dumps(record, indent=2) + '\n')

save()
for name, command in steps:
    item = {'name': name, 'command': command, 'status': 'RUNNING', 'startedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'log': name + '.log'}
    record['steps'].append(item)
    save()
    print('START ' + name, flush=True)
    started = time.monotonic()
    with (output / item['log']).open('w') as log:
        try:
            result = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT, env=env)
            item['exitCode'] = result.returncode
            item['status'] = 'PASS' if result.returncode == 0 else 'FAIL'
        except OSError as error:
            log.write(str(error) + '\n')
            item['status'] = 'UNAVAILABLE'
    item['seconds'] = round(time.monotonic() - started, 2)
    item['finishedAt'] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    save()
    print(item['status'] + ' ' + name, flush=True)
    if item['status'] != 'PASS' and name in ('dependencies', 'electron-install'):
        break
record['status'] = 'PASS' if len(record['steps']) == len(steps) and all(step['status'] == 'PASS' for step in record['steps']) else 'FAIL'
record['finishedAt'] = datetime.datetime.now(datetime.timezone.utc).isoformat()
save()
print(record['status'] + ' local CI', flush=True)
raise SystemExit(0 if record['status'] == 'PASS' else 1)
