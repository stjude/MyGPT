<div align="center">
	<table>
		<thead>
			<tr><th align="left">Category</th><th align="left">Status &amp; Links</th></tr>
		</thead>
		<tbody>
			<tr>
				<th scope="row" align="left">Continuous Integration</th>
				<td>
					<a href="https://github.com/stjude/MyGPT/actions/workflows/backend-ci.yml"><img src="https://github.com/stjude/MyGPT/actions/workflows/backend-ci.yml/badge.svg" alt="Backend CI"></a>
					<a href="https://github.com/stjude/MyGPT/actions/workflows/frontend-ci.yml"><img src="https://github.com/stjude/MyGPT/actions/workflows/frontend-ci.yml/badge.svg" alt="Frontend CI"></a>
				</td>
			</tr>
			<tr>
				<th scope="row" align="left">Docker Builds</th>
				<td>
					<a href="https://github.com/stjude/MyGPT/actions/workflows/backend-docker-image.yml"><img src="https://github.com/stjude/MyGPT/actions/workflows/backend-docker-image.yml/badge.svg" alt="Build Backend Docker Image"></a>
					<a href="https://github.com/stjude/MyGPT/actions/workflows/frontend-docker-image.yml"><img src="https://github.com/stjude/MyGPT/actions/workflows/frontend-docker-image.yml/badge.svg" alt="Build Frontend Docker Image"></a>
				</td>
			</tr>
			<tr>
				<th scope="row" align="left">Security &amp; Dependencies</th>
				<td>
					<a href="https://github.com/stjude/MyGPT/actions/workflows/github-code-scanning/codeql"><img src="https://github.com/stjude/MyGPT/actions/workflows/github-code-scanning/codeql/badge.svg" alt="CodeQL"></a>
					<a href="https://github.com/stjude/MyGPT/actions/workflows/dependabot/update-graph"><img src="https://github.com/stjude/MyGPT/actions/workflows/dependabot/update-graph/badge.svg" alt="Dependency Graph"></a>
				</td>
			</tr>
			<tr>
				<th scope="row" align="left">Code Review</th>
				<td><a href="https://github.com/stjude/MyGPT/actions/workflows/agents/copilot-pull-request-reviewer"><img src="https://github.com/stjude/MyGPT/actions/workflows/agents/copilot-pull-request-reviewer/badge.svg" alt="Copilot"></a></td>
			</tr>
			<tr>
				<th scope="row" align="left">Citation</th>
				<td>
					<a href="https://doi.org/10.1038/s41467-026-78509-6"><img src="https://img.shields.io/badge/DOI-10.1038%2Fs41467--026--78509--6-blue" alt="Paper DOI: 10.1038/s41467-026-78509-6"></a>
					<a href="https://doi.org/10.5281/zenodo.22165249"><img src="https://zenodo.org/badge/DOI/10.5281/zenodo.22165249.svg" alt="Zenodo DOI: 10.5281/zenodo.22165249"></a>
				</td>
			</tr>
			<tr>
				<th scope="row" align="left">YouTube</th>
				<td><a href="https://www.youtube.com/channel/UC5BhcK09YacZ9cJNOpUTz2w"><img src="https://img.shields.io/badge/YouTube-MyGPT-FF0000?logo=youtube&amp;logoColor=white" alt="MyGPT YouTube channel"></a></td>
			</tr>
			<tr>
				<th scope="row" align="left">License</th>
				<td><a href="./LICENSE.txt"><img src="https://img.shields.io/badge/License-GPL--3.0-blue.svg" alt="GPL-3.0 License"></a></td>
			</tr>
		</tbody>
	</table>
</div>

<!-- make div and show logo in middle -->
<div align="center" style='padding:20px;'>
	<img src='./images/mygpt_logo_color.png' width='200px' alt='MyGPT logo'>
</div>

# MyGPT

ChatGPT has revolutionized creative occupations, but tasks requiring factual backing suffer from generalized models and limitations such as hallucinations and inconsistency. Here, we present MyGPT — an open-source Large Language Model (LLM) pipeline to ask questions for content from a curated list of publications or video/audio lectures. MyGPT minimizes hallucination by providing a context for the question and generates accurate answers with source citing. MyGPT can run on personal devices or cloud infrastructures and can help with complex tasks such as literature review and learning. 

**Research article:** The MyGPT article is published in *Nature Communications*, volume 17, article 11939 (2026). Read the article via DOI [10.1038/s41467-026-78509-6](https://doi.org/10.1038/s41467-026-78509-6). See [Citation](#citation) for citation details.

## Watch the MyGPT Trailer

[![Watch the MyGPT trailer on YouTube](https://img.youtube.com/vi/hOrCZ2f9IGI/hqdefault.jpg)](https://youtu.be/hOrCZ2f9IGI)

[Watch the trailer on YouTube](https://youtu.be/hOrCZ2f9IGI).

## Pipeline

<img src='./images/pipeline.png' width='800px' alt='MyGPT pipeline'>

We have divided the MyGPT pipeline architecture into three sections: 
1. <ins>User interface (UI)</ins>: The UI is the front-end of the pipeline. It is a web application that allows users to interact with the pipeline. The UI is built using ReactJS.
2. <ins>Backend server</ins>: The backend server is responsible for handling requests from the UI and sending them to the LLM server. The backend server is built using Python Django.
3. <ins>LLM provider</ins>: Ollama is the recommended default for generation and embeddings. vLLM and Hugging Face TEI are alternative self-hosted generation and embedding servers, respectively. Hosted OpenAI APIs are an optional paid fallback for users without suitable inference hardware.

## Installation

> [!IMPORTANT]
> **The web app is the recommended way to use MyGPT.** Follow the [personal computer](#personal-computer), [server/VM](#server-or-vm-with-gpu), or [Azure](#cloud-services-azure) installation guide to run MyGPT in your browser.
>
> **Desktop distribution is a work in progress.** Current macOS downloads are not yet Developer ID signed and notarized, so macOS may display an "unidentified developer" or "Apple cannot check it for malicious software" warning and block the app from opening. Company-managed Macs may prohibit overrides entirely. We are working with St. Jude's Apple support team toward signed and notarized releases; no availability date is confirmed. See the [desktop limitations](./electron/README.md#current-limitations-and-signing-status) before downloading.

Before running any Docker Compose workflow, create the ignored runtime environment files from the tracked templates at the repository root:

```bash
cp .env_backend.example .env_backend
cp .env_frontend.example .env_frontend
```

Replace the placeholders in `.env_backend` with secure values and configure public browser settings in `.env_frontend`. These runtime files are injected by Docker Compose, are ignored by Git, and are excluded from Docker build contexts. Never put secrets in `.env_frontend`; variables prefixed with `VITE_` are visible to browser users.

See [Configure backend secrets](./backend/README.md#configure-backend-secrets) to generate `SECRET_KEY` locally and create `HUGGINGFACE_API_KEY` with the appropriate Hugging Face permissions.

With the default `LLM_PROVIDER=ollama`, a non-empty `OPENAI_API_KEY` in `.env_backend` enables hosted OpenAI mode, defaulting to **`gpt-6-luna`** and **`text-embedding-3-small`**. A missing, empty, or whitespace-only key uses local defaults. A separately configured TEI service takes precedence for embedding choices. See [OpenAI setup](./backend/README.md#openai-llms) or the vLLM + TEI option below. Recreate the backend after changing the environment and reload the browser; keys are never sent to the frontend.

Optional [OpenAI embeddings](./backend/README.md#openai-embeddings-optional) use the same backend-only `OPENAI_API_KEY`. Select `text-embedding-3-small`, `text-embedding-3-large`, or `text-embedding-ada-002` when uploading a new library; no model download is needed. OpenAI requests send input text to OpenAI and incur API charges; use only approved data.

MyGPT can be installed on following environments:

- [Desktop Application (macOS / Windows / Linux)](#desktop-application)
- [Personal Computer](#personal-computer)
- [Server/VM with GPU](#server-or-vm-with-gpu)
- [Cloud services (Azure)](#cloud-services-azure)

## Choosing a model provider

**Ollama is MyGPT's preferred LLM provider, the recommended default, and the
easiest way to get started.**

- **Ollama (recommended):** Run both generation and embedding models on your
  own computer or trusted server, with straightforward model downloads and
  management. Start with the installation guides below.
- **vLLM + Hugging Face Text Embeddings Inference (TEI):** An alternative
  self-hosted setup for users who prefer to manage separate generation and
  embedding servers. vLLM serves the LLM; TEI serves embedding models. These
  options do not replace Ollama as the recommended starting point. See the
  [vLLM + TEI setup guide](docs/model-providers.md#quick-start-vllm--hugging-face-tei).
- **OpenAI (optional paid hosted fallback):** Primarily for users without
  hardware suitable for local LLM inference. OpenAI APIs are commercial and
  incur usage charges; they are not a free local-inference option. Prompts,
  retrieved document context, and text submitted for hosted embeddings leave
  your infrastructure and are sent to OpenAI. This does not provide the same
  privacy as fully self-hosted inference; use only data approved for that
  external service and review its data-handling policies.

For setup instructions for all three options, see the [model provider guide](docs/model-providers.md).

### Desktop Application

**Use the web app for now if you need to avoid desktop installation and trust restrictions.** macOS signing and notarization are still in progress, and company-managed laptops may not permit the current desktop app to launch. A future signed release will still be subject to your organization's IT policies.

MyGPT provides a native desktop application with modern window management, local Docker orchestration, and in-app developer settings:

The current source version is **v1.2.1**; its installers become available after the release assets are published. Previously published macOS, Windows, and Linux installers remain available from [GitHub Release v1.1.0](https://github.com/stjude/MyGPT/releases/tag/v1.1.0). See the [desktop download table](./electron/README.md#download-desktop-apps) for direct links, architecture choices, and installer or portable formats. No Node.js or source checkout is needed to run an installed desktop app; local services still require Docker Desktop and Ollama.

* **macOS Local Install:** See [macOS Installation & Setup Guide](./electron/MACOS_INSTALL_GUIDE.md) for quick setup, Ollama models, and Gatekeeper instructions.
* **Remote VM & Cloud Connected Desktop Apps:** See [Remote VM & Cloud Desktop Guide](./electron/REMOTE_CLOUD_DESKTOP_GUIDE.md) to build and distribute lightweight desktop apps connected to remote GPU servers or Azure/AWS/GCP deployments.
* **Packaging & Development:** See [electron/README.md](./electron/README.md) for build, test, and packaging scripts.

### Personal Computer

MyGPT is using Ollama for LLM server, and it requires at least 8GB (16GB for better response time) of RAM and 10GB of disk space.
Also, Ollama is providing direct installation on Mac and Linux only. For Windows users we will use Docker to run Ollama.

To run the pipleine on following environments, follow the instructions:
* Mac
	- [Basic Installation](./installation/macOS/README.md)
	<!-- - Detailed instructions: [![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/drive/1h92XHMT5D_vlmf2oEZ0BRn3ke41Cz9p4?usp=sharing)
	This are instructions with interactive Jupyter notebook on Google colab, it has troubleshooting steps. If you come across any bug or error, please report it in the issues section. You can also modify Jupyter notebook as per your convenience. -->
* Linux
	- [Basic Installation](./installation/linux/README.md)
	<!-- - Detailed instructions: [![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/drive/1feKcAvNwMIZpx7UGOb3UYhw_HFMC_kHP?usp=sharing)
	This are instructions with interactive Jupyter notebook on Google colab, it has troubleshooting steps. If you come across any bug or error, please report it in the issues section. You can also modify Jupyter notebook as per your convenience. -->
* Windows 
	- [Basic Installation](./installation/windows/README.md)
	<!-- - [![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/drive/1r9cGHFwl4VStyb0szC4U-6hidXjtZBDE?usp=sharing) -->

	These instructions are simple and easy to follow. You can also modify bash scripts as per your convenience.

### Server or VM with GPU

MyGPT can be hosted on a server or VM with GPU. For this installation we recommand to host User interface (UI), Backend server and Ollama (LLM server) on 3 seperate VMs. The Ollama VM should have a GPU with CUDA installed on the server/VM.

To run the pipleine on VM/Server, follow the instructions:
* [Linux Server Installation](./installation/vm/README.md)

### Cloud services (Azure)

MyGPT can be hosted on any cloud service but we are providing Azure as an example deploymnet. For this installation we recommand to host User interface (UI), Backend server and Ollama (LLM server) on 3 seperate VMs. The Ollama VM should have a GPU with CUDA installed on the VM.

To run the pipleine on Azure, follow the instructions:
* [Azure Installation](./installation/azure/README.md)

## Dependencies

For a complete list of backend and frontend dependencies, see [dependencies.md](./dependencies.md).

For environment-specific dependencies and prerequisites, refer to the installation guides:

- Mac: [installation/macOS/README.md](./installation/macOS/README.md)
- Linux: [installation/linux/README.md](./installation/linux/README.md)
- Windows: [installation/windows/README.md](./installation/windows/README.md)
- VM/Server: [installation/vm/README.md](./installation/vm/README.md)
- Cloud (Azure): [installation/azure/README.md](./installation/azure/README.md)

## User Interface
MyGPT user interface will allow users to check the publcation library, ask questions, and get answers. The user interface is built using ReactJS.

Here is an example of the user interface with question, answer, and source citing:

<img src='./images/MyGPT_UI.png' width='800px' alt='MyGPT user interface' style='background-color: white; padding: 10px;'>

## Learn MyGPT

Watch the [MyGPT explained YouTube playlist](https://youtube.com/playlist?list=PLb5FoB3aCrfk&si=N5R6N3-zvh9pGW9C) and visit the [MyGPT YouTube channel](https://www.youtube.com/channel/UC5BhcK09YacZ9cJNOpUTz2w) for more videos.

Explore the [MyGPT workshop](https://github.com/stjude-c3d/MyGPT-workshop) for learning materials and hands-on guidance.

## FAQs

Check out the [FAQs](./FAQs.md) for common questions and answers.

## Citation

The research paper describing MyGPT is published in *Nature Communications*:

> Patel J, Downing J, Ferguson H, You T, Malinverni D, Mathew D A S, Chen I, Sluter M, Moorefield B, Parej K, Ragavan M, Morris C, Keerthi D, Becerra Armada D, Meszaros B, Trivedi V, Alam S, Woodard A, Alford D, Pathak S, Li C, Umeton R, Rodriguez-Galindo C, Lam CG, Gottschalk CG, Kalodimos CG, Babu MM. Democratizing reliable knowledge-seeking with MyGPT: A Privacy-First, Open-Source Retrieval-Augmented Generation Platform. *Nature Communications*. 2026;17:11939. DOI: [10.1038/s41467-026-78509-6](https://doi.org/10.1038/s41467-026-78509-6).

In text, cite the paper as **Patel et al. (2026)** or **(Patel et al., 2026)**.

BibTeX:

```bibtex
@article{patel2026mygpt,
	author  = {Patel, Jaimin and Downing, Jude and Ferguson, Hugh and You, Thika and Malinverni, Duccio and Mathew D. A., Steve and Chen, Ines and Sluter, Madison and Moorefield, Beth and Parej, Katalin and Ragavan, Mukundan and Morris, Cindy and Keerthi, Dinesh and Becerra Armada, Desiree and Meszaros, Balint and Trivedi, Vikas and Alam, Shahinur and Woodard, Anthony and Alford, Dan and Pathak, Sagar and Li, Cai and Umeton, Renato and Rodriguez-Galindo, Carlos and Lam, Catherine G. and Gottschalk, Stephen and Kalodimos, Charalampos G. and Babu, M. Madan},
	title   = {Democratizing reliable knowledge-seeking with MyGPT: A Privacy-First, Open-Source Retrieval-Augmented Generation Platform},
	journal = {Nature Communications},
	year    = {2026},
	volume  = {17},
	pages   = {11939},
	doi     = {10.1038/s41467-026-78509-6},
	url     = {https://doi.org/10.1038/s41467-026-78509-6},
	archive = {10.5281/zenodo.22165249},
}
```

## Evaluation datasets and Benchmarks
For all datasets presented in the paper, the scripts used to reproduce the results are available in the GitHub repository at: [MyGPT-evaluations](https://github.com/stjude/MyGPT-evaluations). The BioASQ evaluation corpus used in this study was curated as a collection of PDF documents and has been deposited in GitHub at https://github.com/stjude/MyGPT-evaluations/tree/main/BioASQ/inputs/pdfs. The PubMedQA and Open RAG Benchmark datasets, as well as the kinase literature use case dataset, are based on published articles obtained through institutional subscriptions and licensing agreements. Although the corresponding PDF files cannot be redistributed, the PubMed IDs (PMIDs) and Digital Object Identifiers (DOIs) required to retrieve the source publications are provided in the GitHub repository referenced above. The BMTCT Standard Operating Procedure (SOP) documents are not publicly available as they contain confidential institutional information that is subject to institutional legal and administrative requirements. The authors do not have permission to redistribute these materials. PDF health policy documents analyzed in the multilingual study are publicly available and have been deposited in GitHub at: https://github.com/stjude/MyGPT-evaluations/tree/main/health_policies/inputs.  Reviewer-validated assessments of generated multilingual policy analyses are not publicly available but may be obtained from the corresponding author for academic research purposes, subject to any applicable data-sharing restrictions. Evaluation results for all other experiments presented in the manuscript are provided in  *Supplementary Data 1* in the paper. 

## Developer's Guide

Developers who are interested in using MyGPT API can check the [developer's guide](./development.md).

## Issues

If you come across any bug or error, please report it in the [issues](https://github.com/stjude/MyGPT/issues) section.

For community expectations and private conduct reporting, see the [Code of Conduct](./CODE_OF_CONDUCT.md).
