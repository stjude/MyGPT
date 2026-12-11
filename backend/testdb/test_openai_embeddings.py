import json
import os
from unittest.mock import mock_open, patch

import chromadb
import httpx
import numpy as np
import pandas as pd
from chromadb.config import Settings
from chromadb.api.collection_configuration import collection_configuration_to_json
from django.test import SimpleTestCase, TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from testdb.models import Dataset, EmbeddingModel
from testdb.views.embedding_functions import (
    OpenAIEmbeddingFunction, OpenAICompatibleEmbeddingFunction, OPENAI_EMBEDDING_MODELS,
)
from testdb.views.embedding_utils import get_embedding_model_ef, add_embeddings_to_qna
from testdb.views.apis import _register_embedding_model

TEI_ENV = {
    'EMBEDDING_BASE_URL': 'http://tei:8002/v1',
    'EMBEDDING_MODEL': 'nomic-ai/nomic-embed-text-v1',
    'EMBEDDING_API_KEY': '',
    'EMBEDDING_BATCH_SIZE': '32',
    'EMBEDDING_DOCUMENT_PREFIX': 'search_document: ',
    'EMBEDDING_QUERY_PREFIX': 'search_query: ',
}


class OpenAIEmbeddingFunctionTests(SimpleTestCase):
    def setUp(self):
        self.addCleanup(patch.stopall)
        patch.dict(os.environ, {'OPENAI_API_KEY': 'test-only-key'}).start()
        self.requests = []
        self.status = 200
        self.payload = {'data': [{'index': 0, 'embedding': [0.25, 0.75]}]}
        client_factory = httpx.Client

        def handle_request(request):
            self.requests.append(request)
            payload = self.payload
            if payload is None:
                payload = {'data': [
                    {'index': i, 'embedding': [0.25, 0.75]}
                    for i, _ in enumerate(json.loads(request.content)['input'])
                ]}
            return httpx.Response(
                self.status, content=json.dumps(payload), headers={'Content-Type': 'application/json'},
            )

        def create_client(**kwargs):
            client = client_factory(transport=httpx.MockTransport(handle_request), **kwargs)
            self.addCleanup(client.close)
            return client

        patch('testdb.views.embedding_functions.httpx.Client', side_effect=create_client).start()

    def test_posts_model_and_text_and_orders_response_by_index(self):
        self.payload = {'data': [
            {'index': 1, 'embedding': [0.3, 0.4]},
            {'index': 0, 'embedding': [0.1, 0.2]},
        ]}
        embeddings = OpenAIEmbeddingFunction()(['first', 'second'])

        np.testing.assert_allclose(embeddings, [[0.1, 0.2], [0.3, 0.4]])
        request = self.requests[0]
        self.assertEqual(str(request.url), 'https://api.openai.com/v1/embeddings')
        self.assertEqual(request.headers['authorization'], 'Bearer test-only-key')
        self.assertEqual(json.loads(request.content), {
            'model': 'text-embedding-3-small',
            'input': ['first', 'second'],
            'encoding_format': 'float',
        })

    def test_batches_inputs_and_preserves_vector_count(self):
        self.payload = None
        function = OpenAIEmbeddingFunction('text-embedding-3-large')
        embeddings = function(['text'] * 101)

        self.assertEqual(len(embeddings), 101)
        self.assertEqual(len(self.requests), 2)
        self.assertEqual([len(json.loads(request.content)['input']) for request in self.requests], [100, 1])
        self.assertTrue(all(json.loads(request.content)['model'] == 'text-embedding-3-large'
                            for request in self.requests))

    def test_requires_backend_key(self):
        for key in ('', '   '):
            with self.subTest(key=key), patch.dict(os.environ, {'OPENAI_API_KEY': key}):
                with self.assertRaisesRegex(ValueError, 'OPENAI_API_KEY'):
                    OpenAIEmbeddingFunction()
        self.assertEqual(self.requests, [])

    def test_rejects_empty_text_before_request(self):
        function = OpenAIEmbeddingFunction()
        for texts in ([], [''], ['   '], ['valid', '']):
            with self.subTest(texts=texts), self.assertRaisesRegex(ValueError, 'non-empty'):
                function(texts)
        self.assertEqual(self.requests, [])

    def test_provider_errors_are_propagated(self):
        for status in (401, 429, 500):
            with self.subTest(status=status):
                self.status = status
                with self.assertRaises(httpx.HTTPStatusError):
                    OpenAIEmbeddingFunction()(['text'])

    def test_rejects_missing_or_malformed_vectors(self):
        for payload in (
            [], {}, {'data': []},
            {'data': [{'index': 1, 'embedding': [0.1]}]},
            {'data': [{'index': False, 'embedding': [0.1]}]},
            {'data': [{'index': 0, 'embedding': []}]},
            {'data': [{'index': 0, 'embedding': ['invalid']}]},
            {'data': [{'index': 0, 'embedding': [True]}]},
            {'data': [{'index': 0, 'embedding': [float('nan')]}]},
            {'data': [{'index': 0, 'embedding': [float('inf')]}]},
        ):
            with self.subTest(payload=payload):
                self.payload = payload
                with self.assertRaises(ValueError):
                    OpenAIEmbeddingFunction()(['text'])

    def test_rejects_duplicate_indices_and_inconsistent_dimensions(self):
        for data in (
            [{'index': 0, 'embedding': [0.1]}, {'index': 0, 'embedding': [0.2]}],
            [{'index': 0, 'embedding': [0.1]}, {'index': 1, 'embedding': [0.2, 0.3]}],
        ):
            with self.subTest(data=data):
                self.payload = {'data': data}
                with self.assertRaises(ValueError):
                    OpenAIEmbeddingFunction()(['first', 'second'])

    def test_chroma_indexes_queries_and_reloads_config_without_storing_key(self):
        client = chromadb.EphemeralClient(Settings(anonymized_telemetry=False))
        function = OpenAIEmbeddingFunction()
        collection = client.create_collection('test-openai-embedding', embedding_function=function)
        self.addCleanup(client.delete_collection, 'test-openai-embedding')
        collection.add(ids=['1'], documents=['document'])
        result = client.get_collection('test-openai-embedding').query(query_texts=['question'], n_results=1)

        self.assertEqual(result['ids'], [['1']])
        self.assertEqual(len(self.requests), 2)
        self.assertEqual(function.get_config(), {'model_name': 'text-embedding-3-small'})
        config = collection_configuration_to_json(collection.configuration)
        self.assertEqual(config['embedding_function']['config'], function.get_config())
        self.assertNotIn('test-only-key', json.dumps(config))

    @patch.dict(os.environ, TEI_ENV)
    def test_compatible_endpoint_batches_and_does_not_send_hosted_openai_key(self):
        self.payload = None
        function = OpenAICompatibleEmbeddingFunction(TEI_ENV['EMBEDDING_MODEL'])
        self.assertEqual(len(function(['document'] * 33)), 33)
        self.assertEqual([len(json.loads(r.content)['input']) for r in self.requests], [32, 1])
        for request in self.requests:
            self.assertEqual(str(request.url), 'http://tei:8002/v1/embeddings')
            self.assertNotIn('authorization', request.headers)
            self.assertEqual(json.loads(request.content)['model'], TEI_ENV['EMBEDDING_MODEL'])
            self.assertEqual(json.loads(request.content)['encoding_format'], 'float')
            self.assertEqual(json.loads(request.content)['input'][0], 'search_document: document')
        with patch.dict(os.environ, {'EMBEDDING_API_KEY': 'tei-only-key'}):
            OpenAICompatibleEmbeddingFunction(TEI_ENV['EMBEDDING_MODEL'])(['document'])
        self.assertEqual(self.requests[-1].headers['authorization'], 'Bearer tei-only-key')

    @patch.dict(os.environ, TEI_ENV)
    def test_compatible_chroma_reloads_query_and_document_prefixes_without_credentials(self):
        client = chromadb.EphemeralClient(Settings(anonymized_telemetry=False))
        function = OpenAICompatibleEmbeddingFunction(TEI_ENV['EMBEDDING_MODEL'])
        collection = client.create_collection('test-tei-embedding', embedding_function=function)
        self.addCleanup(client.delete_collection, 'test-tei-embedding')
        collection.add(ids=['1'], documents=['document'])
        # Prefixes belong to the collection, not the environment of the next reader.
        with patch.dict(os.environ, {'EMBEDDING_DOCUMENT_PREFIX': '', 'EMBEDDING_QUERY_PREFIX': ''}):
            result = client.get_collection('test-tei-embedding').query(query_texts=['question'], n_results=1)
        self.assertEqual(result['ids'], [['1']])
        self.assertEqual([json.loads(r.content)['input'] for r in self.requests], [
            ['search_document: document'], ['search_query: question'],
        ])
        config = collection_configuration_to_json(collection.configuration)['embedding_function']
        self.assertEqual(config['name'], 'mygpt-openai-compatible')
        self.assertEqual(config['config'], {
            'model_name': TEI_ENV['EMBEDDING_MODEL'],
            'document_prefix': 'search_document: ',
            'query_prefix': 'search_query: ',
        })

    @patch.dict(os.environ, TEI_ENV)
    def test_compatible_endpoint_rejects_bad_config_empty_inputs_and_failed_responses(self):
        for url in ('', 'file:///tmp/tei', 'http://user:password@tei/v1', 'http://tei/v1?key=secret'):
            with self.subTest(url=url), patch.dict(os.environ, {'EMBEDDING_BASE_URL': url}):
                with self.assertRaisesRegex(ValueError, 'EMBEDDING_BASE_URL'):
                    OpenAICompatibleEmbeddingFunction(TEI_ENV['EMBEDDING_MODEL'])
        for size in ('0', '-1', 'invalid'):
            with self.subTest(size=size), patch.dict(os.environ, {'EMBEDDING_BATCH_SIZE': size}):
                with self.assertRaisesRegex(ValueError, 'EMBEDDING_BATCH_SIZE'):
                    OpenAICompatibleEmbeddingFunction(TEI_ENV['EMBEDDING_MODEL'])
        function = OpenAICompatibleEmbeddingFunction(TEI_ENV['EMBEDDING_MODEL'])
        for embed in (function, function.embed_query):
            with self.assertRaisesRegex(ValueError, 'non-empty'):
                embed(['   '])
        self.assertEqual(self.requests, [])
        self.status = 503
        with self.assertRaises(httpx.HTTPStatusError):
            function(['document'])
        self.status = 200
        self.payload = {'data': []}
        with self.assertRaisesRegex(ValueError, 'number of embeddings'):
            function.embed_query(['question'])


class OpenAIEmbeddingRoutingTests(TestCase):
    @patch('testdb.views.embedding_utils.Question')
    @patch('testdb.views.embedding_utils.get_embedding_model_ef')
    def test_saved_question_embeddings_use_query_hook(self, function, question):
        question.objects.filter.return_value.count.return_value = 1
        add_embeddings_to_qna('question', 'question', TEI_ENV['EMBEDDING_MODEL'])
        function.return_value.embed_query.assert_called_once_with(['question'])
        function.return_value.assert_not_called()

    @patch.dict(os.environ, TEI_ENV)
    @patch('testdb.views.embedding_utils.OpenAICompatibleEmbeddingFunction')
    @patch('testdb.views.embedding_utils.pd.read_csv')
    @patch('testdb.views.embedding_utils.get_embedding_cutoff_distance', return_value=(0.2, 0.3, 0.4))
    def test_configured_model_uses_compatible_endpoint_and_calibrates_once(self, cutoff, read_csv, function):
        read_csv.return_value = pd.DataFrame([{
            'distance_tag': 'best_q', 'question': 'q', 'answer': 'a',
            'answer_without_context': 'na', 'context_chunks': 'c1;c2',
        }])
        for _ in range(2):
            self.assertIs(get_embedding_model_ef(TEI_ENV['EMBEDDING_MODEL']), function.return_value)
        function.assert_called_with(model_name=TEI_ENV['EMBEDDING_MODEL'])
        self.assertEqual(EmbeddingModel.objects.get().model_source, 'openai-compatible')
        cutoff.assert_called_once()

    @patch.dict(os.environ, TEI_ENV)
    @patch('testdb.views.embedding_utils.OpenAICompatibleEmbeddingFunction')
    @patch('testdb.views.embedding_utils.HuggingFaceEmbeddingFunction')
    def test_configured_endpoint_never_falls_back_to_other_embedding_providers(self, hosted, compatible):
        EmbeddingModel.objects.create(model_name=TEI_ENV['EMBEDDING_MODEL'], model_source='huggingface')
        self.assertIs(get_embedding_model_ef(TEI_ENV['EMBEDDING_MODEL']), compatible.return_value)
        with patch('testdb.views.embedding_utils.OllamaEmbeddingFunction') as ollama:
            for model in ('sentence-transformers/example', 'nomic-embed-text:latest', 'all-MiniLM-L6-v2'):
                with self.subTest(model=model), self.assertRaisesRegex(ValueError, 'only allows the configured'):
                    get_embedding_model_ef(model)
            ollama.assert_not_called()
        hosted.assert_not_called()
        self.assertEqual(EmbeddingModel.objects.count(), 1)

    @patch.dict(os.environ, {
        **TEI_ENV, 'EMBEDDING_API_KEY': 'private-tei-key',
        'LLM_PROVIDER': 'vllm', 'OPENAI_API_KEY': 'test-only-key',
    })
    def test_frontend_settings_advertises_configured_resources_without_credentials(self):
        response = APIClient().get(reverse('frontend_settings'))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['settings']['embedding_model'], TEI_ENV['EMBEDDING_MODEL'])
        self.assertEqual(response.json()['settings']['llm_provider'], 'vllm')
        self.assertEqual(response.json()['settings']['embedding_provider'], 'openai-compatible')
        self.assertNotIn('private-tei-key', response.content.decode())
        self.assertNotIn('test-only-key', response.content.decode())
        self.assertNotIn(TEI_ENV['EMBEDDING_BASE_URL'], response.content.decode())

    @patch.dict(os.environ, TEI_ENV)
    def test_incomplete_embedding_service_config_does_not_restore_local_defaults(self):
        for key in ('EMBEDDING_BASE_URL', 'EMBEDDING_MODEL'):
            with self.subTest(key=key), patch.dict(os.environ, {key: ''}):
                response = APIClient().get(reverse('frontend_settings'))
                self.assertEqual(response.status_code, 503)
                self.assertIn('Set both', response.json()['error_message'])
                with self.assertRaisesRegex(ValueError, 'Set both'):
                    get_embedding_model_ef('nomic-embed-text:latest')

    @patch.dict(os.environ, TEI_ENV)
    @patch('testdb.views.apis.add_to_chroma', return_value=True)
    @patch('testdb.views.apis.add_dataset_from_upload', return_value='TEI_upload')
    def test_streaming_and_nonstreaming_uploads_index_with_configured_model(self, upload, index):
        for stream in (False, True):
            for model in (None, TEI_ENV['EMBEDDING_MODEL']):
                with self.subTest(stream=stream, model=model):
                    body = {
                        'documents_language': 'English', 'use_bm25': 'No',
                        'distance_function': 'l2', 'chunking_method': 'fixed_chunk_size',
                        'reranker': 'None', 'stream_progress': str(stream).lower(),
                    }
                    if model:
                        body['embedding_model'] = model
                    response = APIClient().post(reverse('upload_documents'), body)
                    self.assertEqual(response.status_code, 200)
                    if stream:
                        events = [json.loads(line) for line in response.streaming_content]
                        self.assertTrue(events[-1]['uploaded'])
                    else:
                        self.assertTrue(response.json()['uploaded'])
                    self.assertEqual(index.call_args.args[:2], ('TEI_upload', TEI_ENV['EMBEDDING_MODEL']))

    @patch.dict(os.environ, TEI_ENV)
    @patch('testdb.views.apis.add_to_chroma')
    @patch('testdb.views.apis.add_dataset_from_upload')
    def test_stale_upload_selections_are_rejected_before_processing(self, upload, index):
        for stream in ('true', 'false'):
            response = APIClient().post(reverse('upload_documents'), {
                'embedding_model': 'nomic-embed-text:latest', 'stream_progress': stream,
            })
            self.assertEqual(response.status_code, 400)
            self.assertEqual(
                response.json()['error_message'],
                'Unable to select an embedding model. Refresh upload settings or contact the server administrator.',
            )
        upload.assert_not_called()
        index.assert_not_called()

    @patch.dict(os.environ, TEI_ENV)
    def test_other_library_entrypoints_reject_stale_models_before_external_calls(self):
        api = APIClient()
        for url in ('add_zotero_collection', 'add_video_library', 'add_demo_dataset'):
            with self.subTest(url=url):
                method = api.get if url == 'add_demo_dataset' else api.post
                response = method(reverse(url), {'embedding_model': 'nomic-embed-text:latest'})
                self.assertEqual(response.status_code, 400)
                self.assertEqual(
                    response.json()['error_message'],
                    'Unable to select an embedding model. Refresh upload settings or contact the server administrator.',
                )

    @patch.dict(os.environ, TEI_ENV)
    @patch('testdb.views.apis.add_dataset_from_upload', return_value='Failed_TEI_upload')
    @patch('testdb.views.vector_db.get_embedding_model_ef')
    @patch('testdb.views.vector_db.chromadb.PersistentClient')
    def test_embedding_service_failure_does_not_report_a_successful_upload(self, client, function, upload):
        dataset = Dataset.objects.create(dataset_name='Failed_TEI_upload', embedding_model='')
        model = EmbeddingModel(model_name=TEI_ENV['EMBEDDING_MODEL'], model_source='openai-compatible')
        collection = client.return_value.get_or_create_collection.return_value
        collection.count.return_value = 0
        collection.add.side_effect = ValueError('Embedding service unavailable')
        document = "{'title': 'Synthetic', 'page': 1, 'content': 'Synthetic document', 'type': 'pagechunk'}\n"
        for stream in (False, True):
            with self.subTest(stream=stream), patch(
                'testdb.views.vector_db.open', mock_open(read_data=document), create=True,
            ), patch('testdb.views.vector_db.EmbeddingModel.objects.filter', return_value=[model]):
                collection.add.reset_mock()
                response = APIClient().post(reverse('upload_documents'), {
                    'embedding_model': TEI_ENV['EMBEDDING_MODEL'],
                    'documents_language': 'English', 'use_bm25': 'No',
                    'distance_function': 'l2', 'chunking_method': 'fixed_chunk_size',
                    'reranker': 'None', 'stream_progress': str(stream).lower(),
                })
                if stream:
                    events = [json.loads(line) for line in response.streaming_content]
                    self.assertTrue(events[-1]['error'])
                    self.assertFalse(any(event.get('uploaded') for event in events))
                else:
                    self.assertEqual(response.status_code, 500)
                    self.assertTrue(response.json()['error'])
                dataset.refresh_from_db()
                self.assertEqual(dataset.embedding_model, '')
                collection.add.assert_called_once()

    @patch.dict(os.environ, {'OPENAI_API_KEY': '', 'OLLAMA_SERVER': 'http://ollama:11434'})
    @patch('testdb.views.embedding_utils.OpenAIEmbeddingFunction')
    def test_existing_local_and_huggingface_routes_do_not_require_openai(self, openai_function):
        for model, source, adapter in (
            ('all-MiniLM-L6-v2', 'sentence-transformer', 'embedding_functions.DefaultEmbeddingFunction'),
            ('all-mpnet-base-v2', 'sentence-transformer', 'embedding_functions.SentenceTransformerEmbeddingFunction'),
            ('nomic-embed-text:latest', 'ollama', 'OllamaEmbeddingFunction'),
            ('sentence-transformers/example', 'huggingface', 'HuggingFaceEmbeddingFunction'),
        ):
            with self.subTest(model=model), patch('testdb.views.embedding_utils.' + adapter) as function:
                EmbeddingModel.objects.create(model_name=model, model_source=source)
                self.assertIs(get_embedding_model_ef(model), function.return_value)
                function.assert_called_once()
        openai_function.assert_not_called()

    @patch('testdb.views.embedding_utils.get_embedding_cutoff_distance', return_value=(0.2, 0.3, 0.4))
    @patch('testdb.views.embedding_utils.pd.read_csv')
    @patch('testdb.views.embedding_utils.OpenAIEmbeddingFunction')
    def test_new_standard_models_use_openai_and_calibrate(self, function, read_csv, cutoff):
        read_csv.return_value = pd.DataFrame([
            {'distance_tag': tag, 'question': 'q', 'answer': 'a',
             'answer_without_context': 'na', 'context_chunks': 'c1;c2'}
            for tag in ('best_q', 'worst_q', 'worst_a')
        ])
        for model in OPENAI_EMBEDDING_MODELS:
            with self.subTest(model=model):
                self.assertIs(get_embedding_model_ef(model), function.return_value)
                function.assert_called_with(model_name=model)
                record = EmbeddingModel.objects.get(model_name=model)
                self.assertEqual(record.model_source, 'openai')
                self.assertEqual(record.best_distance_q, 0.2)
                self.assertEqual(record.worst_distance_ac, 0.3)
                self.assertEqual(record.best_distance_nac, 0.4)
        self.assertEqual(cutoff.call_count, 9)

    @patch('testdb.views.embedding_utils.OpenAIEmbeddingFunction')
    @patch('testdb.views.embedding_utils.get_embedding_cutoff_distance')
    def test_existing_custom_openai_model_is_reused_without_recalibration(self, cutoff, function):
        EmbeddingModel.objects.create(model_name='custom-embedding', model_source='openai')
        self.assertIs(get_embedding_model_ef('custom-embedding'), function.return_value)
        function.assert_called_once_with(model_name='custom-embedding')
        cutoff.assert_not_called()

    @patch.dict(os.environ, {'OPENAI_API_KEY': ''})
    def test_missing_key_does_not_leave_uncalibrated_model_record(self):
        with self.assertRaisesRegex(ValueError, 'OPENAI_API_KEY'):
            get_embedding_model_ef('text-embedding-3-small')
        self.assertFalse(EmbeddingModel.objects.exists())

    @patch('testdb.views.embedding_utils.OpenAIEmbeddingFunction')
    @patch('testdb.views.embedding_utils.pd.read_csv')
    @patch('testdb.views.embedding_utils.get_embedding_cutoff_distance', side_effect=ValueError('provider failed'))
    def test_failed_calibration_rolls_back_new_model(self, cutoff, read_csv, function):
        read_csv.return_value = pd.DataFrame([{
            'distance_tag': 'best_q', 'question': 'q', 'answer': 'a',
            'answer_without_context': 'na', 'context_chunks': 'c',
        }])
        with self.assertRaisesRegex(ValueError, 'provider failed'):
            get_embedding_model_ef('text-embedding-3-small')
        self.assertFalse(EmbeddingModel.objects.exists())

    @patch('testdb.views.apis.get_embedding_model_ef')
    def test_registration_endpoint_preserves_source_and_calibrates_once(self, function):
        body = {'embedding_models': [
            {'name': 'custom-embedding', 'size': '-', 'source': 'openai'},
        ]}
        for _ in range(2):
            response = APIClient().post(reverse('add_embedding_models'), body, format='json')
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json(), {'added': True})
        self.assertEqual(EmbeddingModel.objects.get().model_source, 'openai')
        function.assert_called_once_with('custom-embedding', True)

    @patch('testdb.views.apis.get_embedding_model_ef', side_effect=ValueError('calibration failed'))
    def test_failed_registration_rolls_back_for_retry(self, function):
        with self.assertRaisesRegex(ValueError, 'calibration failed'):
            _register_embedding_model('custom-embedding', '-', 'openai')
        self.assertFalse(EmbeddingModel.objects.exists())
