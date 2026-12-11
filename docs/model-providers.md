# Model providers

**Ollama is MyGPT's preferred LLM provider, the recommended default, and the
easiest way to get started.** It can serve both generation and embedding models
on your own computer or trusted server. See the
[main installation guides](../README.md#installation) for the recommended setup.

## Choosing between self-hosted and hosted inference

| Option | Recommended use | Cost and privacy |
| --- | --- | --- |
| **[Option 1: Ollama (preferred/default)](#option-1-ollama-recommended)** | The simplest self-hosted setup, with generation and embedding model management in one service. | No hosted OpenAI API usage charges. Model inference runs on the computer/server where you deploy Ollama. |
| **[Option 2: vLLM + Hugging Face TEI](#option-2-vllm--hugging-face-tei)** | An alternative self-hosted setup for users who want to manage separate LLM and embedding servers. | No OpenAI account or paid OpenAI API access is required. Inference runs on the servers you configure and manage. |
| **[Option 3: OpenAI (optional hosted fallback)](#option-3-hosted-openai-paid)** | Primarily for users who do not have hardware suitable for local LLM inference. | Commercial, usage-billed APIs, not a free local-inference option. Inputs are sent to OpenAI rather than kept entirely within your infrastructure. |

Ollama remains the recommended starting point; adding vLLM and TEI support does
not change that recommendation. Self-hosting requires hardware and memory
appropriate for the selected models, has compute/electricity or cloud costs,
and remains subject to each model's license.

**Privacy:** Hosted OpenAI generation sends prompts, retrieved document context,
conversation history, and any supplied tool results to OpenAI; hosted embeddings
send document/query text. It is not a privacy-preserving substitute for keeping
inference entirely on your own infrastructure. Use only approved data and review
your organization's requirements and the provider's data-handling policies.
Self-hosting is not an automatic privacy guarantee either: secure the services
and check any external endpoints or tools enabled in your deployment.

**API compatibility is not hosting:** vLLM's Chat Completions API and TEI's
OpenAI Embeddings API use OpenAI-compatible request/response formats. Running
these services yourself does not send their inference requests to OpenAI or
incur OpenAI API charges. Generation and embedding providers can be configured
independently, so check both when choosing a privacy or cost profile.

## Option 1: Ollama (recommended)

[Ollama](https://github.com/ollama/ollama) is the easiest way to run MyGPT with
both generation and embeddings on your own hardware. Choose models that fit
your available memory; larger models require more resources.

### 1. Install Ollama and download models

For the complete MyGPT setup, including Ollama installation, follow the guide
for your platform:

- [macOS installation](../installation/macOS/README.md)
- [Linux installation](../installation/linux/README.md)
- [Windows installation](../installation/windows/README.md)
- [Linux server/VM installation](../installation/vm/README.md)

The [Ollama repository](https://github.com/ollama/ollama#readme) also provides
official installation and usage instructions. Start the Ollama application or
service. If it is not already running, run `ollama serve` in a separate
terminal. For a host installation with the `ollama` CLI available, download an
LLM and an embedding model, for example:

```bash
ollama pull llama3:latest
ollama pull nomic-embed-text:latest
ollama list
```

For Docker-based Ollama, use the platform guide's container commands instead
of these host CLI commands. You can choose other models supported by your
hardware. Downloading model weights requires internet access; these commands
do not call the paid OpenAI API.

### 2. Configure MyGPT for Ollama

Follow the installation guide to create the repository-root `.env_backend` and
`.env_frontend` files if they do not already exist. Preserve existing database
and Django secrets; see [backend configuration](../backend/README.md#configure-backend-secrets).
For host-installed Ollama with MyGPT running in Docker Desktop, set these entries
in `.env_backend`:

```dotenv
LLM_PROVIDER=ollama
OLLAMA_SERVER=http://host.docker.internal:11434
OPENAI_API_KEY=
EMBEDDING_BASE_URL=
EMBEDDING_MODEL=
EMBEDDING_API_KEY=
```

Leave `OPENAI_API_KEY` blank to avoid enabling hosted OpenAI mode. Clear a
previous TEI/compatible embedding endpoint and model to return to local/Ollama
embedding choices.

`OLLAMA_SERVER` must be reachable from the backend, not just the browser. Use
`http://127.0.0.1:11434` for a backend running directly on the same host, or
`http://ollama:11434` when using the root Compose Ollama service on the same
Docker network. For Linux host networking, listening interfaces, and remote
servers, follow the platform guide and restrict model-server access to trusted
clients. The frontend Ollama URL does not override the backend's provider URL.

### 3. Start MyGPT and select the models

For the host-installed Ollama example above, start the application services
from the repository root:

```bash
docker compose up -d --build backend frontend
```

If only backend environment values changed on an existing deployment, apply
them with `docker compose up -d --no-deps --force-recreate backend`.

Open or reload `http://localhost:3000`, select the installed LLM (for example
`llama3:latest`) in Settings, and create a new library using
`nomic-embed-text:latest` for embeddings. You can also use direct chat without
uploading documents. The backend discovers installed Ollama embedding models
independently of generation. MyGPT's embedding download controls download from
Ollama only.

Existing libraries retain their original embedding model and vectors. Create
a new library and re-upload its documents when changing embedding models.

<a id="quick-start-vllm--hugging-face-tei"></a>

## Option 2: vLLM + Hugging Face TEI

This alternative self-hosted setup uses two model servers, with no Ollama or
hosted OpenAI dependency for generation or embeddings:

| Purpose | Server | Model | OpenAI-compatible endpoint |
| --- | --- | --- | --- |
| Generation | vLLM, port 8001 | `openai/gpt-oss-20b` | `/v1/chat/completions` |
| Embeddings | TEI, port 8002 | `nomic-ai/nomic-embed-text-v1` | `/v1/embeddings` |

Reference: [Hugging Face Text Embeddings Inference documentation](https://huggingface.co/docs/text-embeddings-inference/main/en/index).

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

### Other OpenAI-compatible generation servers

Configure the backend process or ignored `.env_backend` file and recreate the
backend container after changing its environment:

```dotenv
LLM_PROVIDER=openai
LLM_BASE_URL=http://model-server:8000/v1
LLM_API_KEY=
LLM_MAX_OUTPUT_TOKENS=2048
LLM_TIMEOUT_SECONDS=120
```

Use `LLM_PROVIDER=openai` for other Chat Completions-compatible servers; despite
the name, this does not automatically enable MyGPT's hosted OpenAI Responses
mode. For that setup, follow [Option 3](#option-3-hosted-openai-paid) instead.
The URL must include the API prefix: MyGPT appends `/models` and
`/chat/completions`. Model IDs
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

## Option 3: Hosted OpenAI (paid)

Use this optional hosted setup primarily when you do not have hardware suitable
for local inference. No Ollama, vLLM, or TEI model server is required when both
generation and embeddings use OpenAI, but MyGPT's application services still
need to run. This follows the backend's
[OpenAI LLM setup](../backend/README.md#openai-llms) and
[OpenAI embedding setup](../backend/README.md#openai-embeddings-optional).

### 1. Create an OpenAI API key and enable billing

1. Sign in to the [OpenAI developer platform](https://platform.openai.com/) and
   select or create the project you will use for MyGPT.
2. Enable API billing for your account/project. **A ChatGPT subscription does
   not include API usage.** OpenAI generation and embeddings incur API charges.
3. Open [API keys](https://platform.openai.com/api-keys) and create a secret key
   for that project. Grant the permissions needed for Responses API and
   embedding requests, and ensure the project has access to the selected models.
4. Copy the key directly into the backend environment file described below.
   Keep it private; do not put it in screenshots, shared messages, source control,
   `.env_frontend`, or any `VITE_` variable. Follow your organization's secret
   management policy.

### 2. Configure the backend for hosted OpenAI

Create the repository-root runtime environment files from their templates only
if they do not already exist, and preserve your database and Django secrets.
For hosted OpenAI generation and hosted OpenAI embeddings, update `.env_backend`:

```dotenv
LLM_PROVIDER=ollama
LLM_BASE_URL=
LLM_API_KEY=
OPENAI_API_KEY=<your-openai-api-key>

EMBEDDING_BASE_URL=
EMBEDDING_MODEL=
EMBEDDING_API_KEY=
```

**Why `LLM_PROVIDER=ollama` here?** This retains MyGPT's default dispatcher:
a non-empty `OPENAI_API_KEY` enables the existing hosted OpenAI profile, which
uses the **Responses API** at `https://api.openai.com/v1/responses`. Hosted
embedding requests use `https://api.openai.com/v1/embeddings` with the same key.
The hosted requests are not sent to Ollama. You do not need to set
`LLM_PROVIDER=openai` or configure `LLM_BASE_URL` for this profile; an explicit
`openai` or `vllm` value selects the separate compatible-server adapter instead.
`openai-responses` is returned metadata, not an accepted `LLM_PROVIDER` value.

The empty `EMBEDDING_*` service settings above remove a previous TEI/compatible
endpoint so the UI offers hosted OpenAI embedding models. If you intentionally
want hosted OpenAI generation with TEI embeddings, retain the TEI settings from
Option 2 instead; generation and embeddings are independent.

### 3. Apply the configuration and use MyGPT

From the repository root, build and start the updated application:

```bash
docker compose up -d --build backend frontend
```

If only environment values changed, recreate the backend with
`docker compose up -d --no-deps --force-recreate backend`. Restarting a container
alone does not reload the environment file.

1. Reload the browser at `http://localhost:3000`.
2. The hosted profile currently offers `gpt-6-luna` as its default LLM. Your
   OpenAI project must have access to that model; its presence in MyGPT's UI
   does not guarantee account availability.
3. For document chat, create a **new library** and select an OpenAI embedding
   model: `text-embedding-3-small` (default, 1536 dimensions),
   `text-embedding-3-large` (3072 dimensions), or `text-embedding-ada-002`
   (1536 dimensions). These choices are also available for Zotero uploads.
   No local model download is needed. First-use registration/calibration can
   make the initial upload slower.
4. Upload documents and ask a question, or use direct chat without documents.

You can inspect `http://localhost:8000/api/frontend_settings/` to verify
`settings.llm_provider` is `openai-responses` and `settings.embedding_provider`
is `openai` for this all-hosted configuration. The response never includes
your API key. Authentication, billing/quota, model-access, and incomplete-stream
errors are surfaced rather than silently retried with another provider.

**Cost and privacy:** Prompts, retrieved document context, conversation history,
and supplied tool results are sent to OpenAI. Hosted embeddings also send
document chunks, retrieval questions, scoring text, and calibration examples.
Comparison answers and translation can make additional paid requests. Responses
requests use `store: false`, but this is not a guarantee of zero provider
retention. Use only approved data and review OpenAI's data-handling policies.

Existing libraries keep their original embeddings and may still require their
original local embedding service. Re-upload into a new library to switch to
OpenAI embeddings; do not mix vectors from different models. To return to
Ollama, follow Option 1, clear `OPENAI_API_KEY`, recreate the backend, and reload
the browser.

## Provider routing and shared settings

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
