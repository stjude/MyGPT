# MyGPT Backend

The backend is a Django and Django REST Framework application. It serves the MyGPT API, stores datasets and conversation records in PostgreSQL, and connects to OpenAI, Ollama, and the vector database for retrieval and model operations.

## Requirements

- Docker Desktop with Docker Compose
- A repository-root `.env_backend` file, created from `.env_backend.example`
- A repository-root `.env_frontend` file for the full application Compose setup
- An accessible model provider: Ollama (default), hosted OpenAI, or
  [vLLM with Hugging Face TEI](../docs/model-providers.md#quick-start-vllm--hugging-face-tei).
  No Ollama server is required when generation and embeddings use vLLM and TEI.

Create the ignored environment files from the repository root if they do not already exist:

```bash
cp .env_backend.example .env_backend
cp .env_frontend.example .env_frontend
```

Set secure database and Django values in `.env_backend`. Do not commit either environment file, and do not put secrets in `.env_frontend`; `VITE_` values are exposed to browser clients.

For the Ollama provider, set `OLLAMA_SERVER` in `.env_backend` to the server URL reachable from the
backend container, for example `OLLAMA_SERVER=https://your-ollama-server.example.org`.
The backend uses this URL for model listing, generation, and embeddings; a
frontend URL setting does not override it. The root Compose configuration reads
this value from `.env_backend`. After changing it, apply the new value with
`docker compose up -d --no-deps --force-recreate backend`; a container restart
alone does not reload environment files.

## Configure backend secrets

After copying `.env_backend.example`, open the repository-root `.env_backend` in a text editor and replace the placeholders:

- **`SECRET_KEY`** is a Django signing secret, not an API token. Generate it locally rather than using a third-party key-generation website. With Python 3 installed, run this on macOS or Linux:

  ```bash
  python3 -c "import secrets; print(secrets.token_urlsafe(50))"
  ```

  On Windows, run:

  ```cmd
  py -3 -c "import secrets; print(secrets.token_urlsafe(50))"
  ```

  Copy the output into `SECRET_KEY=<generated-key>`. Use a unique key for each deployment, keep it private, and retain it across container restarts.

- **`HUGGINGFACE_API_KEY`** is a Hugging Face user access token. Sign in at [Hugging Face access tokens](https://huggingface.co/settings/tokens), select **New token**, and give it a name such as `MyGPT`. A **Read** token is sufficient for downloading models your account can access. For hosted embedding inference, create a **Fine-grained** token with **Make calls to Inference Providers** permission, as required by the [feature-extraction API](https://huggingface.co/docs/inference-providers/tasks/feature-extraction). Grant model read access only where needed; repository write permission is not needed. Copy the token into `HUGGINGFACE_API_KEY=<your-token>`. For gated models, your account must also obtain access on the model's page. This token is used for Hugging Face embeddings, not local Ollama models.

Keep both values only in `.env_backend`, never in `.env_frontend`, screenshots, or shared messages. Also replace the default `POSTGRES_PASSWORD` with a strong, unique database password before deploying. Save the file before starting containers; if containers are already running, recreate them to apply changed environment values.

## OpenAI embeddings (optional)

When `OPENAI_API_KEY` is non-empty, the model pickers show only OpenAI LLMs and embeddings. This setup is the same on macOS, Windows, Linux, and server deployments.

1. Create a secret key at [OpenAI API keys](https://platform.openai.com/api-keys). Enable API billing and grant permission to create embeddings. A ChatGPT subscription does not include API usage.
2. Set `OPENAI_API_KEY=<your-key>` in the root `.env_backend` file (see `.env_backend.example`). Leave it blank only if both your LLM and embeddings are local. Never put this key in `.env_frontend`, a `VITE_` variable, or source control.
3. Build the updated backend and frontend, then recreate the containers to load the code and environment changes:

   ```bash
   docker compose up -d --build backend frontend
   ```

4. In **Upload Documents > Advanced**, select `text-embedding-3-small` (1536 dimensions), `text-embedding-3-large` (3072 dimensions), or `text-embedding-ada-002` (1536 dimensions) in the **Embedding Model** node, then upload the new library. These models are also available when adding a Zotero library. No Ollama download is needed. The backend automatically registers and calibrates the model on first use; this can take longer than subsequent requests.

**Privacy and cost:** Selecting an OpenAI embedding model sends document chunks, retrieval questions, answer text used for scoring, and initial calibration examples to `https://api.openai.com/v1/embeddings`. These are paid API calls and require outbound HTTPS access. Only use this option with data approved for that service. Configure chunk sizes within the selected model's token limits; provider authentication, quota, and input-limit errors are not replaced with local embeddings.

Create a new library and upload its documents to change embedding models. Existing vectors cannot be mixed with vectors from another model, even when their dimensions match. Existing local-library embeddings and the default Ollama model are unchanged. Custom OpenAI embedding model names can also be registered through `api/add_embedding_models/` with `source: "openai"`; cutoff calibration uses the existing backend pipeline rather than fixed guessed values.

## OpenAI-compatible embeddings (TEI or vLLM)

For installation commands, API checks, and uploading documents with no Ollama
dependency, follow the
[vLLM + Hugging Face TEI setup guide](../docs/model-providers.md#quick-start-vllm--hugging-face-tei).

Generation and embeddings can use separate servers. For vLLM generation on port
8001 and TEI serving `nomic-ai/nomic-embed-text-v1` on port 8002, set these values
in the root `.env_backend`:

```dotenv
LLM_PROVIDER=vllm
LLM_BASE_URL=http://host.docker.internal:8001/v1
LLM_API_KEY=
LLM_MAX_OUTPUT_TOKENS=8192
OPENAI_API_KEY=
EMBEDDING_BASE_URL=http://host.docker.internal:8002/v1
EMBEDDING_MODEL=nomic-ai/nomic-embed-text-v1
EMBEDDING_API_KEY=
EMBEDDING_BATCH_SIZE=32
EMBEDDING_DOCUMENT_PREFIX="search_document: "
EMBEDDING_QUERY_PREFIX="search_query: "
```

These hostnames are for Docker Desktop; use `127.0.0.1` for a backend running
directly on the host. Both servers must be reachable from the backend.
Recreate it after changing the environment:

```bash
docker compose up -d --no-deps --force-recreate backend
```

The backend sends `model`, `input` (an array of strings), and
`encoding_format: "float"` to **`POST /v1/embeddings`**, following the
[OpenAI Embeddings API](https://platform.openai.com/docs/api-reference/embeddings/create)
exposed by [TEI](https://huggingface.co/docs/text-embeddings-inference/main/en/quick_tour).
It does not use TEI's native `/embed` route. `EMBEDDING_API_KEY` is optional for
unauthenticated local servers; the hosted `OPENAI_API_KEY` is never sent to this
endpoint. Batch size defaults to 32 to match TEI's default client batch limit.
Errors propagate rather than falling back to hosted Hugging Face or OpenAI.

Select the exact `EMBEDDING_MODEL` name when creating a **new** library (the upload
API accepts it in the `embedding_model` field). The backend advertises this model
to the frontend, which selects it for simple, advanced, Zotero, and video uploads.
Saved Ollama selections are replaced in upload settings. When this service is
configured, requests for any other embedding model are rejected before indexing;
the backend does not fall back to Ollama, hosted Hugging Face, or local models.
Omitting the model in an upload API request uses the configured model.
Both `EMBEDDING_BASE_URL` and `EMBEDDING_MODEL` must be set together.
The configured name is routed to
the compatible endpoint before the legacy Hugging Face route, and is registered
and calibrated on first use. Alternatively, register a model through
`api/add_embedding_models/` with `source: "openai-compatible"`.
Without this endpoint configuration, other embedding models retain their
existing provider routes. Existing libraries built with a different embedding
model must be re-uploaded into new libraries to use the configured service.

Nomic requires different prefixes for documents and queries. The settings above
preserve the significant trailing space; Chroma uses the document prefix for
indexing and the query prefix for retrieval. Prefixes and model names are saved
with collection configuration, but endpoint URLs and credentials are read from
the backend environment, not stored in collections. Leave prefixes empty for
models that do not require them.

Do not point an existing library at different weights, pooling, normalization,
or prefixes, even if the dimensions match. Re-index into a new library instead.
This configuration does not migrate existing vectors or change saved library
model selections. Only send data approved for the configured endpoint.

## OpenAI LLMs

With the default `LLM_PROVIDER=ollama` and a non-empty **`OPENAI_API_KEY`**, MyGPT automatically selects hosted OpenAI generation. The only LLM currently offered in this profile is **`gpt-6-luna`** (the default), and embedding choices are **`text-embedding-3-small`** (the default), **`text-embedding-3-large`**, and **`text-embedding-ada-002`**. Ollama generation-model discovery and download controls are skipped/hidden in this mode. Explicit Ollama embedding downloads remain independent of the generation provider; they use `OLLAMA_SERVER`, not OpenAI/vLLM. When a TEI/compatible embedding endpoint is configured, embedding download controls are hidden and its models are managed outside MyGPT. The backend calls the OpenAI **Responses API** at `https://api.openai.com/v1/responses`, using the same backend-only key as embeddings.

An explicit `LLM_PROVIDER=vllm` or `openai` overrides this hosted generation
profile even with a retained `OPENAI_API_KEY`. The frontend discovers the
compatible server's models, including OpenAI-named IDs, without replacing them
with hosted defaults. Embeddings still follow their own configuration:
`EMBEDDING_MODEL` for TEI/compatible embeddings, or the existing hosted/local
embedding profile when that endpoint is not configured.

`api/frontend_settings/` always returns independent `llm_provider` and
`embedding_provider` fields. Hosted Responses mode is reported as
`llm_provider=openai-responses`; explicit compatible Chat Completions uses
`openai` or `vllm`. `openai-responses` is metadata, not an accepted
`LLM_PROVIDER` environment value. The embedding provider is `openai-compatible`
for a configured TEI/compatible endpoint, `openai` for hosted embeddings, or
`local` for local/Ollama choices. `api/llm_provider/` reports the same resolved
generation mode and pull capability.

1. Create a key at [OpenAI API keys](https://platform.openai.com/api-keys), enable API billing, and allow Responses API access. Your project must have access to the selected model; the configured model name does not guarantee availability.
2. Set `OPENAI_API_KEY=<your-key>` in the root `.env_backend`.
3. No frontend secret or OpenAI provider setting is needed. The backend exposes non-secret provider/model configuration through `api/frontend_settings/`, never the key.
4. Rebuild and recreate the backend and frontend with `docker compose up -d --build backend frontend`, then reload the browser. Saved selections from the other provider are reset to compatible defaults.

Direct chat, library-grounded generation, no-context comparison answers, translation, and MCP function-call follow-ups use the selected OpenAI LLM. Streaming is translated into the same newline-delimited events used by the UI.

Without an explicit compatible generation provider, a missing, empty, or whitespace-only key makes the UI show local/Ollama model choices, default to `llama3:latest` and `nomic-embed-text:latest`, and hide hosted OpenAI choices. `VITE_DEFAULT_LLM` can override the local LLM default with an Ollama model name; OpenAI names in that variable do not enable OpenAI mode. `gpt-oss:20b` remains an Ollama model. A non-empty but invalid key still selects the hosted profile and reports API errors; it does not silently fall back to another provider. Configured TEI/compatible embeddings take precedence over either embedding default.

Switch providers by updating `OPENAI_API_KEY`, recreating the backend (`docker compose up -d --no-deps --force-recreate backend`), and reloading the browser. Existing libraries retain their original embedding model and vectors: switching the UI provider does not migrate libraries. Re-upload into a new library to change its embedding provider; an existing local library still requires its original local embedding service.

The existing endpoint names remain compatible: `api/ollama_generate/` and `api/ollama_chat/` automatically route `gpt-6-luna` to OpenAI. API clients can use another OpenAI model with the explicit `openai:` prefix, for example `"model": "openai:your-model-id"`; this prefix is stripped before contacting OpenAI. Generation accepts `prompt` and `system`; chat accepts `messages` and `new_conversation`. Both support `stream: false` as well as streaming.

Ollama-specific `top_k`, `top_p`, `temperature`, and `think` settings are not forwarded to OpenAI, because model support differs. Internal reasoning text is not exposed as UI thinking output. API errors, refusals, and incomplete streams are reported explicitly and are not saved as successful answers or retried with another provider.

For all providers, chat and generation failures return generic client-facing errors.
Embedding-model validation failures in settings, document uploads, and Zotero,
demo, or video library creation also use fixed public messages.
Detailed exceptions and tracebacks remain in backend logs; use
`docker compose logs backend` to investigate configuration or provider failures.

**Privacy and cost:** OpenAI LLM use sends prompts, selected document context, chat history, and any tool results to OpenAI. Comparison-answer generation and translation can make additional paid requests. Only use approved data. Requests set `store: false`; this is not a guarantee of zero provider retention, so review your organization's OpenAI data policies. To use the local UI mode instead, clear `OPENAI_API_KEY` and recreate the backend.

## Run Locally

From the repository root, build and start the database and backend:

```bash
docker compose build backend
docker compose up -d db backend
```

The backend waits for the database health check, applies migrations, collects static files, and starts Django on port `8000` by default. View logs with:

```bash
docker compose logs -f backend
```

Stop the services with `docker compose down`. This leaves the database volume intact.

### Persistent backend logs

The backend writes INFO-and-above Python/Django logs to both the console and
`backend/logs/backend.log` (`/code/logs/backend.log` inside the container).
Errors logged with `logger.exception(...)` include their full traceback in these
logs, while API responses retain their public-safe messages. Django request/server
logs are included; arbitrary `print()` output and other containers' logs are not.
The ChromaDB `Adding documents` progress bar is logged at intervals of about five
seconds and remains visible in the terminal.
Cross-encoder loading start/completion and aggregate reranking progress are
logged to both destinations. Per-source `Batches` progress bars are disabled;
third-party weight-loading bars still write to the console rather than the file.
Application diagnostics from document, dataset, vector, video, and Zotero
processing are also logged to both destinations.

Files rotate at 10 MiB, retaining five backups named `backend.log.1` through
`backend.log.5` in addition to the active file (normally about 60 MiB total).
Older backups are removed automatically. The main Compose configuration mounts
`./backend` at `/code`, so these files survive container recreation. Image-only
deployments must mount a persistent volume at `/code/logs`.

To follow the file from the main Compose deployment:

```bash
docker compose exec backend tail -f /code/logs/backend.log
```

Set `DJANGO_LOG_DIR` in the backend environment to use a different writable
directory. A missing or empty value uses the default above. If you change it in
`.env_backend`, recreate the backend to apply it:

```bash
docker compose up -d --no-deps --force-recreate backend
```

New log directories are created with owner-only permissions. Existing
directories keep their permissions; restrict them appropriately. Startup fails
explicitly if the directory or log file cannot be created or opened.
Logs may contain sensitive details, including filenames, generated image
descriptions, upstream responses, document content, or credentials; do not
expose them through HTTP or share them unredacted.
The default directory is excluded from Git and Docker build contexts; ensure
custom directories are excluded too.

File rotation assumes a single writer. For multiple backend workers or replicas,
use separate log directories or a centralized console-log collector.

## API Overview

With the backend running, browse the API root and generated documentation:

- API root: [http://localhost:8000/api/](http://localhost:8000/api/)
- Swagger UI: [http://localhost:8000/api/docs/](http://localhost:8000/api/docs/)
- OpenAPI schema: [http://localhost:8000/api/schema/](http://localhost:8000/api/schema/)

The API includes dataset and document management, conversations and answers, model and embedding configuration, secure media, authentication, and Ollama generation/chat/model-management endpoints. Many endpoints expect JSON POST bodies; consult the OpenAPI schema for request and response fields.

For document chat, `save_answer` returns both equation-based and ML-based
hallucination indices. The live UI displays the mode selected when the answer
was submitted. `get_question_details` also returns the library's current
`HI_by_equation` setting, which chat history uses to choose between the saved
indices. The mode is not stored per answer, so changing the library setting
changes which metric is displayed for existing history.

### Relevance score ranges

Min-max normalized source scores are bounded to 0-1 before weighting or ML
prediction; answer semantic and keyword percentages are therefore bounded to
0-100. Raw distances and BM25 scores are retained separately. Values outside
the configured calibration range saturate at the nearest endpoint rather than
extrapolating into negative or oversized percentages. Negative composite
weights are still supported and apply to these bounded components. Changing
weights does not change embedding distances or their calibration.

Existing saved answers are not recalculated by this change. Regenerate an
answer to replace its source scores and produce new answer metrics. If many
scores saturate, check that the answer distance cutoffs match the library's
embedding model and distance metric.

## Tests

To test an Ollama server directly (bypassing Django), run this from the
repository root. It requires `curl` and `jq` and prints the answer and total
request time:

```bash
bash scripts/test_ollama_direct.sh https://your-ollama-server.example.org llama3:latest
```

The only arguments are server URL and model, defaulting to
`http://localhost:11434` and `llama3`. The GPCR activation-pathways question and
its supplied context are fixed in the script so each server/model test uses
the same input.
The script calls `/api/generate` with streaming disabled and exits nonzero on
HTTP errors, invalid responses, or missing answers.

The backend tests live in `testdb/test_apis_data.py`, `testdb/test_apis_conversations.py`, and `testdb/test_apis_integrations.py`. They use Django `TestCase` and mock external services such as Ollama, YouTube, and embedding utilities.

Run all backend tests from the repository root while the Compose backend and database are running:

```bash
docker compose exec backend python3 manage.py test testdb
```

The same tests can be run with pytest:

```bash
docker compose exec backend python3 -m pytest testdb
```

Run one test module or class when iterating:

```bash
docker compose exec backend python3 manage.py test testdb.test_apis_data
docker compose exec backend python3 manage.py test testdb.test_apis_conversations.ConversationAndAnswerAPITests
docker compose exec backend python3 -m pytest testdb/test_apis_integrations.py -q
```

Both runners create a separate test database and leave the development database untouched. Django may emit timezone warnings while applying legacy migrations; these warnings do not indicate test failures.