import os
import logging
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


def test_tqdm_progress_is_written_to_python_logs(caplog):
    from tqdm import tqdm

    from testdb.views.vector_db import _TqdmLogStream

    with caplog.at_level(logging.INFO, logger='testdb.views.vector_db'):
        list(tqdm(
            range(2),
            desc='Adding documents',
            unit_scale=100,
            file=_TqdmLogStream(logging.getLogger('testdb.views.vector_db')),
            mininterval=0,
            disable=False,
        ))

    assert 'Adding documents' in caplog.text
    assert '200/200' in caplog.text


def test_rerank_progress_reaches_log_file_and_console(tmp_path):
    log_dir = tmp_path / 'logs'
    result = _run_backend_logging(log_dir, """
        import logging
        from unittest.mock import patch
        import django
        import numpy as np

        django.setup()
        from testdb.views.rerank_utils import _load_cross_encoder, rerank_answer_sources
        with patch('testdb.views.rerank_utils.CrossEncoder') as encoder:
            encoder.return_value.predict.return_value = np.array([[0.1, 0.8, 0.1]])
            _load_cross_encoder('example/model')
            assert rerank_answer_sources(['private source'], 'private answer') == [['entailment']]
        logging.shutdown()
    """)

    for output in (result.stderr, (log_dir / 'backend.log').read_text(encoding='utf-8')):
        assert 'Loaded cross-encoder model: example/model' in output
        assert 'Reranking answer sources: 1/1' in output
        assert 'private source' not in output
        assert 'private answer' not in output


def test_backend_diagnostics_and_errors_reach_file_and_console(tmp_path):
    log_dir = tmp_path / 'logs'
    result = _run_backend_logging(log_dir, """
        import logging
        from unittest.mock import patch
        import django

        django.setup()
        from testdb.views.document_processing import getPDFContent
        from testdb.views.helpers import find_cutoff_distance
        assert find_cutoff_distance([1, 2, 4]) == 2
        with patch('testdb.views.document_processing.PdfReader', side_effect=ValueError('bad PDF')):
            assert getPDFContent('example.pdf') == []
        logging.shutdown()
    """)

    for output in (result.stderr, (log_dir / 'backend.log').read_text(encoding='utf-8')):
        assert 'distances_diff: [1, 2]' in output
        assert 'Error reading PDF example.pdf' in output
        assert 'ValueError: bad PDF' in output
