"""Install/update the independent passive monitor. Run as root on the broker VPS."""
import os
from pathlib import Path
import shutil
import subprocess


def main():
    if os.geteuid() != 0:
        raise SystemExit('Execute como root')
    source = Path(__file__).resolve().parent
    if subprocess.run(['id', '-u', 'cco-mqtt-monitor'], stdout=subprocess.DEVNULL,
                      stderr=subprocess.DEVNULL).returncode:
        subprocess.run(['useradd', '--system', '--user-group', '--no-create-home',
                        '--home-dir', '/nonexistent', '--shell', '/usr/sbin/nologin',
                        'cco-mqtt-monitor'], check=True)
    target = Path('/opt/cco-mqtt-monitor')
    target.mkdir(mode=0o755, exist_ok=True)
    for name in ('watch.py', 'client_monitor.py'):
        shutil.copyfile(source / name, target / name)
        (target / name).chmod(0o644)
    files = [('cco-mqtt-client-monitor', Path('/usr/local/sbin/cco-mqtt-client-monitor'), 0o755),
             ('cco-mqtt-client-monitor.service', Path('/etc/systemd/system/cco-mqtt-client-monitor.service'), 0o644)]
    for name, destination, mode in files:
        shutil.copyfile(source / name, destination)
        destination.chmod(mode)
    subprocess.run(['systemctl', 'daemon-reload'], check=True)
    subprocess.run(['systemctl', 'enable', 'cco-mqtt-client-monitor'], check=True)
    subprocess.run(['systemctl', 'restart', 'cco-mqtt-client-monitor'], check=True)
    subprocess.run(['systemctl', 'is-active', 'cco-mqtt-client-monitor'], check=True)


if __name__ == '__main__':
    main()
