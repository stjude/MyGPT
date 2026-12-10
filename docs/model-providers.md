# Model providers

MyGPT supports Ollama (default), OpenAI Chat Completions-compatible endpoints,
and vLLM for generation, direct chat, model discovery, and streaming. Embeddings
can independently use Hugging Face Text Embeddings Inference (TEI) through the
OpenAI Embeddings API.

## Quick start: vLLM + Hugging Face TEI

This setup uses two model servers, with no Ollama dependency for generation or
embeddings:

| Purpose | Server | Model | OpenAI-compatible endpoint |
| --- | --- | --- | --- |
| Generation | vLLM, port 8001 | `openai/gpt-oss-20b` | `/v1/chat/completions` |
| Embeddings | TEI, port 8002 | `nomic-ai/nomic-embed-text-v1` | `/v1/embeddings` |

The commands below assume both model servers run on the same host as MyGPT's
Docker Compose stack. Model downloads require internet access and sufficient
disk space; generation also requires hardware and memory supported by the
chosen vLLM backend. Allow memory for both servers and concurrent requests.
The model servers below listen on all interfaces so containers can reach them.
Keep them on a trusted network, restrict inbound access, and use authenticated
HTTPS when deploying remotely.

### 1. Start vLLM on port 8001

**Apple Silicon macOS:** Install
[vLLM Metal](https://github.com/vllm-project/vllm-metal#installation)
(macOS 15 or later). Run its Homebrew executable outside other Python virtual
environments:

```bash
brew tap vllm-project/vllm-metal https://github.com/vllm-project/vllm-metal
brew install vllm-project/vllm-metal/vllm-metal
vllm serve openai/gpt-oss-20b --host 0.0.0.0 --port 8001
```

Model/checkpoint support depends on the installed Metal release; consult its
[supported models](https://docs.vllm.ai/projects/vllm-metal/en/latest/supported_models/).
If a different checkpoint or served alias is used, select the exact ID returned
by `/v1/models` in MyGPT.

**Linux with an NVIDIA GPU:** Follow the
[vLLM installation guide](https://docs.vllm.ai/en/stable/getting_started/quickstart/)
for compatible drivers and hardware. For example, using a separate environment
with [uv](https://docs.astral.sh/uv/):

```bash
uv venv --python 3.12 .venv-vllm
source .venv-vllm/bin/activate
uv pip install vllm --torch-backend=auto
vllm serve openai/gpt-oss-20b --host 0.0.0.0 --port 8001
```

Keep the server running in its terminal while starting TEI in another terminal.

### 2. Start TEI on port 8002

**macOS with Homebrew:**

```bash
brew install text-embeddings-inference
text-embeddings-router \
  --model-id nomic-ai/nomic-embed-text-v1 \
  --hostname 0.0.0.0 \
  --port 8002
```

**Linux with a supported NVIDIA GPU:** Install the NVIDIA Container Toolkit and
choose an image compatible with your GPU from the
[TEI supported hardware guide](https://huggingface.co/docs/text-embeddings-inference/main/en/supported_models).
For hardware supported by the CUDA image:

```bash
docker run --rm --gpus all --name mygpt-tei \
  -p 8002:80 \
  -v mygpt-tei-cache:/data \
  ghcr.io/huggingface/text-embeddings-inference:cuda-1.10 \
  --model-id nomic-ai/nomic-embed-text-v1
```

The named volume retains downloaded weights between runs. For CPU deployments,
use the appropriate CPU image from the TEI guide and omit `--gpus all`.
On macOS, use the native Homebrew server rather than this NVIDIA Docker command.
TEI supports NomicBERT independently of vLLM Metal's pooling-model support.

### 3. Check both OpenAI-compatible APIs

Wait for both servers to finish loading their models, then run on the host:

```bash
curl --fail-with-body http://127.0.0.1:8001/v1/models

curl --fail-with-body http://127.0.0.1:8001/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "openai/gpt-oss-20b",
    "messages": [{"role": "user", "content": "Say hello in one sentence."}],
    "max_tokens": 8192
  }'

curl --fail-with-body http://127.0.0.1:8002/v1/embeddings \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "nomic-ai/nomic-embed-text-v1",
    "input": ["search_document: Plants convert light into chemical energy."],
    "encoding_format": "float"
  }'
```

The model list must include the generation model's exact ID. The chat response
should have `choices[0].message.content`; the embedding response should have
`data[0].embedding`, containing 768 numbers for this Nomic model. MyGPT uses
TEI's OpenAI-compatible `/v1/embeddings`, **not** its native `/embed` route.
See the [TEI quick tour](https://huggingface.co/docs/text-embeddings-inference/main/en/quick_tour)
and [OpenAI Embeddings API](https://platform.openai.com/docs/api-reference/embeddings/create).

### 4. Configure MyGPT's backend

Create the ignored runtime environment files from the repository-root templates
if they do not already exist. Preserve existing files and secrets; see
[backend configuration](../backend/README.md#configure-backend-secrets).
Edit these entries in the root `.env_backend`:

```dotenv
LLM_PROVIDER=vllm
LLM_BASE_URL=http://host.docker.internal:8001/v1
LLM_API_KEY=
LLM_MAX_OUTPUT_TOKENS=8192
LLM_TIMEOUT_SECONDS=120
LLM_TOKEN_PARAMETER=max_tokens
LLM_SEND_SAMPLING=true
LLM_EXTRA_BODY={}
OPENAI_API_KEY=

EMBEDDING_BASE_URL=http://host.docker.internal:8002/v1
EMBEDDING_MODEL=nomic-ai/nomic-embed-text-v1
EMBEDDING_API_KEY=
EMBEDDING_BATCH_SIZE=32
EMBEDDING_DOCUMENT_PREFIX="search_document: "
EMBEDDING_QUERY_PREFIX="search_query: "
```

- Keep `OPENAI_API_KEY` blank for this local-only setup. A retained key does not
  override explicit `LLM_PROVIDER=vllm` or `openai`, but can enable hosted OpenAI
  embeddings if no TEI/compatible embedding endpoint is configured. Use
  `LLM_API_KEY` or `EMBEDDING_API_KEY` only when the corresponding server
  requires authentication.
- `host.docker.internal` reaches host services from Docker Desktop. The root
  Compose file also supplies a host-gateway mapping for Linux. If Django runs
  directly on the host, use `127.0.0.1` instead. For remote servers or services
  on a shared Docker network, use their backend-reachable hostnames.
- Do not use `localhost` to reach host model servers from inside the backend
  container: it refers to that container. Both base URLs must include `/v1`.
- Preserve the quoted trailing spaces in Nomic's prefixes. MyGPT adds the
  document prefix during indexing and the query prefix during retrieval;
  do not manually prefix uploaded document contents.
- Keep batch size at or below TEI's configured client batch limit (32 by
  default). Reasoning and visible answer tokens share the generation output
  budget; see [output limits](#output-limits-for-reasoning-models).
- Do not put backend API keys or these provider settings in `VITE_` variables.
  Leave the other Django/database settings intact. Rerankers and document
  processing retain their separate configuration.

### 5. Start MyGPT and upload a new library

From the repository root, build and start the application services:

```bash
docker compose up -d --build backend frontend
```

Compose starts their database/document-processing dependencies. Do not use a
bare `docker compose up` for this setup: the root Compose file also defines an
optional Ollama service. If only environment values changed on an existing
deployment, apply them with:

```bash
docker compose up -d --no-deps --force-recreate backend
```

A simple container restart does not reload environment files.

1. Reload the updated frontend at `http://localhost:3000`.
2. Select **`openai/gpt-oss-20b`** in Settings, not Ollama's `gpt-oss:20b`.
3. Create a **new library**. Simple, advanced, Zotero, and video uploads use the
   configured **`nomic-ai/nomic-embed-text-v1`** embedding model.
4. Upload documents and wait for indexing. The backend registers/calibrates the
   embedding model on first use, which can take longer than subsequent uploads.
5. Ask a question. Generation uses vLLM; document and query embeddings use TEI.
   The frontend discovers models/status through MyGPT's backend, not Ollama.

You can inspect `http://localhost:8000/api/frontend_settings/` to confirm
`settings.llm_provider` is `vllm` and `settings.embedding_model` is the Nomic ID.
When the embedding service is configured, other embedding model requests are
rejected rather than sent to Ollama, hosted Hugging Face, or local embedding
models. Missing/unreachable services cause errors, not provider fallback.

Existing libraries retain their original vectors. Re-upload into a new library
to change models, weights, prefixes, pooling, or normalization; equal vector
dimensions do not make different embeddings interchangeable.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| Generation returns HTTP 404 | Include `/v1` in `LLM_BASE_URL` and select the exact ID from vLLM's `/v1/models`, including its namespace. |
| `Model type nomic_bert not supported` in vLLM Metal | Serve Nomic with TEI on port 8002 instead of that Metal release's pooling runner. |
| Token-limit/truncated response | Increase `LLM_MAX_OUTPUT_TOKENS` within the server's context limit, or shorten the input. Reasoning tokens count too. |
| Upload rejects an old Ollama embedding model | Rebuild/reload the frontend and start a new library with the advertised TEI model. |
| Connection refused or timeout | Check service readiness, listening interface, firewall, and reachability from the backend container, not just the host. |
| TEI rejects a batch or long input | Match `EMBEDDING_BATCH_SIZE` and upload chunk sizes to the TEI/model limits. |
| Settings do not change after editing the environment | Recreate the backend; restarting alone does not reload the environment file. |

## Other OpenAI-compatible generation servers

Configure the backend process or ignored `.env_backend` file and recreate the
backend container after changing its environment:

```dotenv
LLM_PROVIDER=openai
LLM_BASE_URL=http://model-server:8000/v1
LLM_API_KEY=
LLM_MAX_OUTPUT_TOKENS=2048
LLM_TIMEOUT_SECONDS=120
```

Use `LLM_PROVIDER=openai` for other compatible servers. For OpenAI's hosted API,
set `LLM_BASE_URL=https://api.openai.com/v1` and supply your API key. The URL must
include the API prefix: MyGPT appends `/models` and `/chat/completions`. Model IDs
such as `Qwen/Qwen3-32B` are supported. An empty key permits unauthenticated local
servers; use HTTPS for remote servers. Credentials stay on the backend.
Use the exact model ID returned by the server's `/v1/models` endpoint:
`openai/gpt-oss-20b` and Ollama's `gpt-oss:20b` are not interchangeable.
The Settings model list is discovered through the configured backend, not a
separate Ollama server.
An explicit `LLM_PROVIDER=openai` or `vllm` takes precedence for all model IDs,
including OpenAI-named models, even when `OPENAI_API_KEY` is retained. The
frontend uses the backend-resolved `settings.llm_provider`:
it discovers the configured server's catalog rather than forcing `gpt-6-luna`,
and keeps served IDs such as `gpt-6-luna` and `openai:custom-model` unchanged.
An empty or failed catalog refresh does not select a model from another provider.
Question submission is disabled until discovery succeeds and a model is available;
reopen Settings to retry the model list.

The `api/frontend_settings/` response always includes two independent fields:

| Field | Values | Meaning |
| --- | --- | --- |
| `llm_provider` | `ollama`, `openai`, `vllm`, `openai-responses` | Resolved generation mode |
| `embedding_provider` | `local`, `openai`, `openai-compatible` | Local/Ollama, hosted OpenAI, or configured TEI/compatible embeddings |

`llm_provider=openai` means compatible Chat Completions. `openai-responses`
identifies the existing hosted Responses mode selected by `OPENAI_API_KEY` when
`LLM_PROVIDER` is `ollama` (the default); it is response metadata, not an accepted
`LLM_PROVIDER` environment value. `api/llm_provider/` reports the same resolved
generation mode and whether generation-model pulls are supported.

Embedding selection is independent: a configured `EMBEDDING_BASE_URL` and
`EMBEDDING_MODEL` select `embedding_provider=openai-compatible`, and the response
includes `embedding_model`. Without that endpoint, a non-empty `OPENAI_API_KEY`
selects hosted `openai` embeddings; otherwise `local` retains local/Ollama choices.
Changing only the generation provider does not change embedding selections.
With the default `ollama` provider, OpenAI-named
models continue to use the existing Responses API and `OPENAI_API_KEY`.

Optional model-specific settings:

| Variable | Default | Purpose |
| --- | --- | --- |
| `LLM_TOKEN_PARAMETER` | `max_tokens` | Set to `max_completion_tokens` when required by the model |
| `LLM_SEND_SAMPLING` | `true` | Set to `false` for models that reject sampling controls |
| `LLM_EXTRA_BODY` | `{}` | Only `reasoning_effort` and `chat_template_kwargs` are accepted; for compatible Qwen templates, `{"chat_template_kwargs":{"enable_thinking":false}}` disables reasoning |

`temperature` and `top_p` are forwarded; `top_k` is vLLM-only. Ollama's `think`
field is not forwarded. Returned reasoning is separated from answer text.
Settings hide generation-model downloads for remote generation providers. The
frontend consumes separate generation and embedding provider settings;
the backend remains authoritative for request routing.
Remote translation uses the selected model instead of `translategemma:latest`.

### Model downloads

vLLM and TEI models are selected, downloaded, and served by the deployment
operator outside MyGPT. MyGPT never tries to install models on those servers.
If embeddings use Ollama, the embedding download workflow explicitly uses
`OLLAMA_SERVER` for discovery and pulls, independently of `LLM_PROVIDER`.
Its requests use `?purpose=embedding` on `api/get_ollama_models/` and
`api/ollama_pull_model/`; generation discovery continues to use the configured
generation provider. Downloaded embeddings are registered with `source: "ollama"`,
not as generation models. When TEI/another compatible embedding endpoint is
configured, embedding download controls are hidden.

With local/Ollama embeddings, installed embedding models are also discovered and
registered independently of generation at startup, including with OpenAI/vLLM
generation. This uses the embedding-scoped catalog and preserves Ollama as the
embedding source; it does not download models. TEI/compatible and hosted OpenAI
embedding configurations skip this Ollama discovery.

## Output limits for reasoning models

The default `LLM_MAX_OUTPUT_TOKENS=2048` includes reasoning as well as visible
answer tokens. For local `openai/gpt-oss-20b`, start with
`LLM_MAX_OUTPUT_TOKENS=8192`, leaving room for the prompt and document context
within the server's context limit. Recreate the backend after editing its
environment file: `docker compose up -d --no-deps backend`.

Document Q&A intentionally generates two answers: one grounded in retrieved
context and a comparison answer without it. Each request has its own output
budget. A `length` finish reason indicates a token limit, not a content filter
or a failed second connection. MyGPT reports an error rather than saving a
truncated answer as complete. Increase the output budget or shorten the input
as appropriate; increasing the budget does not resolve content filtering.

If a direct-chat stream fails, its partial text is not saved or included in
completed conversation history. Use **Retry answer** to retry that question
with the completed history, or **Start a new Chat** to discard the conversation,
including a failed first turn. Retry may run the selected MCP tools again.

Embeddings can independently use TEI or another OpenAI-compatible server; see
[embedding configuration](../backend/README.md#openai-compatible-embeddings-tei-or-vllm).
Rerankers retain their existing configuration. Document context is
sent to the chosen generation server. This integration does not add provider
fallback or automatic context trimming. Tool/vision support depends
on the model; existing non-streaming tool selection preserves tool-call IDs.

## Tests

Run `python -m pytest testdb` from `backend`, and `npm test` / `npm run build` from
`frontend`. Tests cover both profiles, JSON/SSE, namespaced IDs, tool calls,
UTF-8 boundaries, and errors without exposing upstream credentials or prompts.
To test a live server, set the provider variables above, `LLM_TEST_MODEL` to a
served model, and `MYGPT_LIVE_PROVIDER_TEST=1`, then run
`python -m pytest testdb/test_llm_provider_live.py -v`. This opt-in test uses
synthetic text and a temporary database; it is skipped in ordinary CI.
