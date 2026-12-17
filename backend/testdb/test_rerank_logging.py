import logging
from unittest.mock import patch

import numpy as np
from django.test import TestCase

from testdb.models import RerankerModel
from testdb.views.rerank_utils import rerank_answer_sources, rerank_sources


class RerankLoggingTests(TestCase):
    @patch('testdb.views.rerank_utils._load_cross_encoder')
    @patch('testdb.views.rerank_utils.os.path.exists', return_value=True)
    def test_source_reranking_logs_progress_without_changing_results(self, exists, load):
        RerankerModel.objects.create(model_name='example/model', cutoff_score=0.1)
        load.return_value.predict.side_effect = [np.array([0.9]), np.array([0.05])]
        sources = [{'context': 'private one'}, {'context': 'private two'}]

        with self.assertLogs('testdb.views.rerank_utils', level='INFO') as logs:
            result = rerank_sources(sources, 'private question', 'example/model')

        self.assertEqual(result, [{'context': 'private one', 'reranked_score': 0.9, 'rank': 1}])
        self.assertEqual(load.return_value.predict.call_count, 2)
        for call in load.return_value.predict.call_args_list:
            self.assertIs(call.kwargs['show_progress_bar'], False)
        output = '\n'.join(logs.output)
        self.assertIn('Reranking sources: 0/2', output)
        self.assertIn('Reranking sources: 2/2', output)
        self.assertNotIn('private', output)

    @patch('testdb.views.rerank_utils._load_cross_encoder')
    def test_answer_reranking_logs_progress_without_changing_results(self, load):
        load.return_value.predict.side_effect = [np.array([[0.1, 0.8, 0.1]])]

        with self.assertLogs('testdb.views.rerank_utils', level='INFO') as logs:
            result = rerank_answer_sources(['private source'], 'private answer')

        self.assertEqual(result, [['entailment']])
        load.return_value.predict.assert_called_once_with(
            [('private answer', 'private source')], show_progress_bar=False,
        )
        output = '\n'.join(logs.output)
        self.assertIn('Reranking answer sources: 0/1', output)
        self.assertIn('Reranking answer sources: 1/1', output)
        self.assertNotIn('private', output)


@patch('testdb.views.rerank_utils.CrossEncoder')
def test_model_loading_reports_start_and_completion(cross_encoder, caplog):
    from testdb.views.rerank_utils import _load_cross_encoder

    with caplog.at_level(logging.INFO, logger='testdb.views.rerank_utils'):
        assert _load_cross_encoder('example/model') is cross_encoder.return_value

    assert 'Loading cross-encoder model: example/model' in caplog.text
    assert 'Loaded cross-encoder model: example/model' in caplog.text


@patch('testdb.views.rerank_utils._load_cross_encoder')
def test_failed_reranking_does_not_log_success(load, caplog):
    load.return_value.predict.side_effect = RuntimeError('inference failed')
    with caplog.at_level(logging.INFO, logger='testdb.views.rerank_utils'):
        try:
            rerank_answer_sources(['source'], 'answer')
        except RuntimeError as error:
            assert str(error) == 'inference failed'
        else:
            raise AssertionError('Expected inference failure')
    assert 'Reranking answer sources: 0/1' in caplog.text
    assert 'Reranking answer sources: 1/1' not in caplog.text


@patch('testdb.views.rerank_utils.time.monotonic', side_effect=[0, 5, 6])
def test_long_reranking_reports_intermediate_progress(clock, caplog):
    from testdb.views.rerank_utils import _log_reranking_progress

    with caplog.at_level(logging.INFO, logger='testdb.views.rerank_utils'):
        assert list(_log_reranking_progress(['a', 'b'], 'Reranking')) == ['a', 'b']
    assert 'Reranking: 1/2' in caplog.text
    assert 'Reranking: 2/2' in caplog.text
