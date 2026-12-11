import os
from pathlib import Path
import subprocess
import sys
import textwrap


def _run_backend_logging(log_dir, source):
    result = subprocess.run(
        [sys.executable, '-c', textwrap.dedent(source)],
        cwd=Path(__file__).resolve().parents[1],
        env={
            **os.environ,
            'DJANGO_SETTINGS_MODULE': 'django_app.settings',
            'DJANGO_LOG_DIR': str(log_dir),
        },
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert result.returncode == 0, result.stderr
    return result


def test_backend_logs_and_tracebacks_reach_console_and_file_once(tmp_path):
    log_dir = tmp_path / 'logs'
    result = _run_backend_logging(log_dir, """
        import logging
        import django

        django.setup()
        logger = logging.getLogger('testdb.views.apis')
        logger.setLevel(logging.DEBUG)
        logger.info('application-info-marker')
        logger.debug('debug-marker')
        logging.getLogger('django.request').warning('request-warning-marker')
        logging.getLogger('django.server').info('server-access-marker')
        try:
            raise ValueError('private-error-detail')
        except ValueError:
            logger.exception('application-error-marker')
        logging.shutdown()
    """)

    for output in (result.stderr, (log_dir / 'backend.log').read_text(encoding='utf-8')):
        for marker in (
            'application-info-marker', 'request-warning-marker',
            'server-access-marker', 'application-error-marker',
        ):
            assert output.count(marker) == 1
        assert 'Traceback (most recent call last):' in output
        assert 'ValueError: private-error-detail' in output
        assert 'debug-marker' not in output
    if os.name == 'posix':
        assert log_dir.stat().st_mode & 0o077 == 0


def test_backend_log_rotation_limits_file_size_and_backups(tmp_path):
    log_dir = tmp_path / 'logs'
    _run_backend_logging(log_dir, """
        import logging
        import django

        django.setup()
        for handler in logging.getLogger().handlers:
            if not isinstance(handler, logging.FileHandler):
                handler.setLevel(logging.CRITICAL + 1)
        logger = logging.getLogger('testdb.rotation')
        payload = 'x' * (1024 * 1024 - 256)
        for index in range(72):
            logger.info('rotation-%03d %s', index, payload)
        logging.shutdown()
    """)

    files = sorted(log_dir.iterdir())
    assert [path.name for path in files] == [
        'backend.log', 'backend.log.1', 'backend.log.2',
        'backend.log.3', 'backend.log.4', 'backend.log.5',
    ]
    assert all(0 < path.stat().st_size <= 10 * 1024 * 1024 for path in files)
    with (log_dir / 'backend.log').open(encoding='utf-8') as stream:
        assert any('rotation-071 ' in line for line in stream)
