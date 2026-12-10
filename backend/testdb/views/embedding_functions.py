# imports for embedding functions
from typing import cast, Union
import os
import math
from urllib.parse import urlsplit
import httpx
import numpy as np
from chromadb.api.types import Documents, EmbeddingFunction, Embeddings
from chromadb.utils.embedding_functions import register_embedding_function

OPENAI_EMBEDDING_MODELS = (
    'text-embedding-3-small',
    'text-embedding-3-large',
    'text-embedding-ada-002',
)


@register_embedding_function
class OpenAIEmbeddingFunction(EmbeddingFunction[Documents]):
    def __init__(
        self, model_name: str = 'text-embedding-3-small', *,
        base_url: str = 'https://api.openai.com/v1/', api_key: str | None = None,
    ) -> None:
        if api_key is None:
            api_key = os.environ.get('OPENAI_API_KEY', '').strip()
            if not api_key:
                raise ValueError('OPENAI_API_KEY must be configured in .env_backend to use OpenAI embeddings.')
        self._model_name = model_name
        self._batch_size = 100
        self._session = httpx.Client(
            base_url=base_url.rstrip('/') + '/',
            headers={'Authorization': f'Bearer {api_key}'} if api_key else {},
            timeout=60.0,
        )

    @staticmethod
    def name() -> str:
        return 'mygpt-openai'

    def get_config(self) -> dict[str, str]:
        return {'model_name': self._model_name}

    @staticmethod
    def build_from_config(config: dict[str, str]) -> 'OpenAIEmbeddingFunction':
        return OpenAIEmbeddingFunction(model_name=config['model_name'])

    def __call__(self, input: Documents) -> Embeddings:
        return self._embed(input)

    def _embed(self, input: Documents, prefix: str = '') -> Embeddings:
        if not input or any(not isinstance(text, str) or not text.strip() for text in input):
            raise ValueError('OpenAI embeddings require non-empty input text.')
        vectors: Embeddings = []
        for offset in range(0, len(input), self._batch_size):
            batch = [prefix + text for text in input[offset:offset + self._batch_size]]
            response = self._session.post(
                'embeddings',
                json={'model': self._model_name, 'input': batch, 'encoding_format': 'float'},
            )
            response.raise_for_status()
            payload = response.json()
            data = payload.get('data') if isinstance(payload, dict) else None
            if not isinstance(data, list) or len(data) != len(batch):
                raise ValueError('OpenAI returned an unexpected number of embeddings.')
            if any(not isinstance(item, dict) or type(item.get('index')) is not int for item in data):
                raise ValueError('OpenAI returned invalid embedding indices.')
            ordered = sorted(data, key=lambda item: item['index'])
            if [item['index'] for item in ordered] != list(range(len(batch))):
                raise ValueError('OpenAI returned invalid embedding indices.')
            for item in ordered:
                embedding = item.get('embedding')
                if (
                    not isinstance(embedding, list) or not embedding
                    or any(type(value) not in (int, float) or not math.isfinite(value) for value in embedding)
                    or (vectors and len(embedding) != len(vectors[0]))
                ):
                    raise ValueError('OpenAI returned an invalid embedding vector.')
                vectors.append(np.array(embedding, dtype=np.float32))
        return vectors


@register_embedding_function
class OpenAICompatibleEmbeddingFunction(OpenAIEmbeddingFunction):
    def __init__(
        self, model_name: str, document_prefix: str | None = None, query_prefix: str | None = None,
    ) -> None:
        base_url = os.environ.get('EMBEDDING_BASE_URL', '').strip()
        parsed = urlsplit(base_url)
        if (parsed.scheme not in ('http', 'https') or not parsed.hostname
                or parsed.username or parsed.password or parsed.query or parsed.fragment):
            raise ValueError('Set EMBEDDING_BASE_URL to an HTTP(S) API base URL, including /v1.')
        try:
            batch_size = int(os.environ.get('EMBEDDING_BATCH_SIZE', '32'))
        except ValueError:
            raise ValueError('EMBEDDING_BATCH_SIZE must be a positive integer.') from None
        if batch_size <= 0:
            raise ValueError('EMBEDDING_BATCH_SIZE must be a positive integer.')
        super().__init__(
            model_name, base_url=base_url, api_key=os.environ.get('EMBEDDING_API_KEY', '').strip(),
        )
        self._batch_size = batch_size
        self._document_prefix = (
            os.environ.get('EMBEDDING_DOCUMENT_PREFIX', '') if document_prefix is None else document_prefix
        )
        self._query_prefix = os.environ.get('EMBEDDING_QUERY_PREFIX', '') if query_prefix is None else query_prefix

    @staticmethod
    def name() -> str:
        return 'mygpt-openai-compatible'

    def get_config(self) -> dict[str, str]:
        return {
            'model_name': self._model_name,
            'document_prefix': self._document_prefix,
            'query_prefix': self._query_prefix,
        }

    @staticmethod
    def build_from_config(config: dict[str, str]) -> 'OpenAICompatibleEmbeddingFunction':
        return OpenAICompatibleEmbeddingFunction(**config)

    def __call__(self, input: Documents) -> Embeddings:
        return self._embed(input, self._document_prefix)

    def embed_query(self, input: Documents) -> Embeddings:
        return self._embed(input, self._query_prefix)


class HuggingFaceEmbeddingFunction(EmbeddingFunction[Documents]):
    """
    This class is used to get embeddings for a list of texts using the HuggingFace API.
    It requires an API key and a model name. The default model name is "sentence-transformers/all-MiniLM-L6-v2".
    """

    def __init__(
        self, api_key: str, model_name: str = "sentence-transformers/all-MiniLM-L6-v2"
    ):
        """
        Initialize the HuggingFaceEmbeddingFunction.

        Args:
            api_key (str): Your API key for the HuggingFace API.
            model_name (str, optional): The name of the model to use for text embeddings. Defaults to "sentence-transformers/all-MiniLM-L6-v2".
        """
        self._api_url = f"https://api-inference.huggingface.co/pipeline/feature-extraction/{model_name}"
        self._session = httpx.Client(timeout=None)
        self._session.headers.update({"Authorization": f"Bearer {api_key}"})

    def __call__(self, input: Documents) -> Embeddings:
        """
        Get the embeddings for a list of texts.

        Args:
            texts (Documents): A list of texts to get embeddings for.

        Returns:
            Embeddings: The embeddings for the texts.

        Example:
            >>> hugging_face = HuggingFaceEmbeddingFunction(api_key="your_api_key")
            >>> texts = ["Hello, world!", "How are you?"]
            >>> embeddings = hugging_face(texts)
        """
        # Call HuggingFace Embedding API for each document
        return cast(
            Embeddings,
            self._session.post(
                self._api_url,
                json={"inputs": input, "options": {"wait_for_model": True}},
            ).json(),
        )
    
class OllamaEmbeddingFunction(EmbeddingFunction[Documents]):
    """
    This class is used to generate embeddings for a list of texts using the Ollama Embedding API (https://github.com/ollama/ollama/blob/main/docs/api.md#generate-embeddings).
    """

    def __init__(self, url: str, model_name: str) -> None:
        """
        Initialize the Ollama Embedding Function.

        Args:
            url (str): The URL of the Ollama Server.
            model_name (str): The name of the model to use for text embeddings. E.g. "nomic-embed-text" (see https://ollama.com/library for available models).
        """
        self._api_url = f"{url}"
        self._model_name = model_name
        self._session = httpx.Client(timeout=None)

    def __call__(self, input: Union[Documents, str]) -> Embeddings:
        """
        Get the embeddings for a list of texts.

        Args:
            input (Documents): A list of texts to get embeddings for.

        Returns:
            Embeddings: The embeddings for the texts.

        Example:
            >>> ollama_ef = OllamaEmbeddingFunction(url="http://localhost:11434/api/embeddings", model_name="nomic-embed-text")
            >>> texts = ["Hello, world!", "How are you?"]
            >>> embeddings = ollama_ef(texts)
        """
        # Call Ollama Server API for each document
        texts = input if isinstance(input, list) else [input]
        embeddings = [
            self._session.post(
                self._api_url, json={"model": self._model_name, "prompt": text}
            ).json()
            for text in texts
        ]
        return cast(
            Embeddings,
            [
                embedding["embedding"]
                for embedding in embeddings
                if "embedding" in embedding
            ],
        )
    
class RayEmbeddingFunction(EmbeddingFunction[Documents]):
    """
    This class is used to generate embeddings for a list of texts using the Ollama Embedding API (https://github.com/ollama/ollama/blob/main/docs/api.md#generate-embeddings).
    """

    def __init__(self, url: str, model_name: str) -> None:
        """
        Initialize the Ray Embedding Function.

        Args:
            url (str): The URL of the Ray Server.
            model_name (str): The name of the model to use for text embeddings. E.g. "nomic-embed-text" (see https://ollama.com/library for available models).
        """
        self._api_url = f"{url}"
        self._model_name = model_name
        self._session = httpx.Client(timeout=None)

    def __call__(self, input: Union[Documents, str]) -> Embeddings:
        """
        Get the embeddings for a list of texts.

        Args:
            input (Documents): A list of texts to get embeddings for.

        Returns:
            Embeddings: The embeddings for the texts.

        Example:
            >>> ray_ef = RayEmbeddingFunction(url="http://ray_server_url/v2/models/ray_gateway_router/infer", model_name="nomic-embed-text-v1.5")
            >>> texts = ["Hello, world!", "How are you?"]
            >>> embeddings = ray_ef(texts)
        """
        # Call Ray Server API for each document
        texts = input if isinstance(input, list) else [input]
        results = [
            self._session.post(
                self._api_url, json={
                    "inputs":
                        [
                            {"model_name": self._model_name, "inputs": {"text": text}}
                        ]
                }
            ).json()
            for text in texts
        ]
        return cast(
            Embeddings,
            [
                result["outputs"][0]["embeddings"][0]
                for result in results
                if (result and "outputs" in result and
                isinstance(result["outputs"], list) and
                len(result["outputs"]) > 0 and
                "embeddings" in result["outputs"][0])
            ],
        )