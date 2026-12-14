"""Build the ECS release without local credentials, field data or snapshot files."""

from io import BytesIO
from pathlib import Path, PurePosixPath
import subprocess
import tarfile
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[2]
DEPLOY = Path('backend/deploy')
RUNTIME = [
    'requirements-backend.txt',
    'backend/__init__.py',
    'backend/api.py',
    'backend/db.py',
    'backend/maintenance.py',
    'backend/pangu.py',
    'backend/trip_ingest.sql',
    'backend/trip_queue.py',
    'backend/trip_upload.py',
    'backend/trip_worker.py',
    'scripts/damage_appearance.py',
    'scripts/damage_matching.py',
    'scripts/inspection_archive.py',
    'scripts/process_trip.py',
    'scripts/track_video.py',
    'scripts/trip_observations.py',
    'web/assistant.html',
    'web/config.js',
    'web/coords.py',
    'web/desk.html',
    'web/map.html',
    'web/overview.html',
    (DEPLOY / 'backend.env.example').as_posix(),
    (DEPLOY / 'roadsense.nginx.conf').as_posix(),
    (DEPLOY / 'roadsense.service').as_posix(),
    (DEPLOY / 'roadsense-worker.service').as_posix(),
    (DEPLOY / 'requirements-worker.txt').as_posix(),
]


def ui_assets() -> list[str]:
    result = subprocess.check_output(
        ['git', '-c', 'core.fsmonitor=false', 'ls-files', '-z', '--', 'web/ui/'], cwd=ROOT,
    )
    return [
        name for name in result.decode('utf-8').split('\0')
        if name and 'snapshot' not in PurePosixPath(name).parts and not name.endswith('/snapshot.js')
    ]


def main() -> None:
    destination = ROOT / '.tools/roadsense-deploy'
    destination.mkdir(parents=True, exist_ok=True)
    archive = destination / 'roadsense-ecs.tar.gz'
    with TemporaryDirectory(dir=destination) as staging:
        temporary_archive = Path(staging) / archive.name
        with tarfile.open(temporary_archive, 'w:gz') as package:
            for name in [*RUNTIME, *ui_assets()]:
                source = ROOT / name
                if source.is_symlink() or not source.is_file() or not source.resolve().is_relative_to(ROOT):
                    raise ValueError(f'Invalid release file: {name}')
                package.add(source, arcname=name, recursive=False)

            # Overview and Desk also run as static pages, so both reference this script.
            placeholder = b'window.ROAD_INSPECTION_SNAPSHOT = [];\n'
            entry = tarfile.TarInfo('web/ui/snapshot.js')
            entry.size = len(placeholder)
            package.addfile(entry, BytesIO(placeholder))
        temporary_archive.replace(archive)
    print(archive)


if __name__ == '__main__':
    main()
