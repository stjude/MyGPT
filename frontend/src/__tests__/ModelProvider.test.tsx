import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { vi } from 'vitest'
import { TextDecoder, TextEncoder } from 'node:util'
import { ReactFlowProvider } from '@xyflow/react'
import LLMSettings from '../components/LLMSettings'
import EmbeddingSettings from '../components/EmbeddingSettings'
import EmbeddingModelNode from '../components/Flow/StageOne/EmbeddingModelNode'
import defaultSettings, { applyModelProvider, openAIEmbeddingModels } from '../utils/DefaultState'

describe('Provider-specific model controls', () => {
	afterEach(() => vi.unstubAllGlobals())

	it.each(['openai-responses', 'ollama'])('filters stale LLM choices and download controls in %s mode', provider => {
		const settings = applyModelProvider(defaultSettings, provider)
		render(<LLMSettings
			llms={['gpt-6-luna', 'llama3:latest']}
			llm={settings.selectedLlm}
			selectedLlm={settings.selectedLlm}
			currentSettings={settings}
			settingsCallback={vi.fn()}
		/>)
		if (provider === 'openai-responses') {
			expect(screen.getByText('gpt-6-luna')).toBeInTheDocument()
			expect(screen.queryByText('llama3:latest')).not.toBeInTheDocument()
			expect(screen.queryByText(/ready to download/i)).not.toBeInTheDocument()
		} else {
			expect(screen.queryByText('gpt-6-luna')).not.toBeInTheDocument()
			expect(screen.getByText('llama3:latest')).toBeInTheDocument()
		}
	})

	it.each(['openai', 'vllm'])('keeps served OpenAI-named choices visible for explicit %s', provider => {
		const models = ['openai:gpt-custom', 'gpt-6-luna', 'local-llm']
		const settings = applyModelProvider({
			...defaultSettings, llms: models, selectedLlm: models[0],
		}, provider, '', 'openai')
		render(<LLMSettings
			llms={settings.llms} llm={settings.selectedLlm} selectedLlm={settings.selectedLlm}
			currentSettings={settings} settingsCallback={vi.fn()}
		/>)
		for (const model of models) expect(screen.getByText(model)).toBeInTheDocument()
		expect(screen.queryByText(/ready to download/i)).not.toBeInTheDocument()
	})

	it('keeps hosted embedding choices while allowing independent Ollama downloads', () => {
		const settings = applyModelProvider(defaultSettings, 'openai-responses', '', 'openai')
		render(<EmbeddingSettings
			embeddingModels={['nomic-embed-text:latest', ...openAIEmbeddingModels]}
			embeddingModel={settings.selectedEmbeddingModel}
			selectedEmbeddingModel={settings.selectedEmbeddingModel}
			currentSettings={settings}
			settingsCallback={vi.fn()}
		/>)
		for (const model of openAIEmbeddingModels) expect(screen.getByText(model)).toBeInTheDocument()
		expect(screen.queryByText('nomic-embed-text:latest')).not.toBeInTheDocument()
		expect(screen.getByText(/Ollama embedding models ready to download/i)).toBeInTheDocument()
	})

	it.each(['openai', 'vllm'])('uses Ollama-only discovery and registers downloaded embeddings with %s generation', async provider => {
		vi.stubGlobal('TextDecoder', TextDecoder)
		const reader = {
			read: vi.fn().mockResolvedValueOnce({
				done: false, value: new TextEncoder().encode('{"status":"completed","done":true}\n'),
			}).mockResolvedValue({done: true}),
		}
		const fetch = vi.fn(async (url: string) => {
			if (url.includes('get_ollama_models/?purpose=embedding')) return {
				ok: true, json: async () => ({models: [{name: 'nomic-embed-text:latest', size: 200_000_000}]}),
			}
			if (url.includes('ollama_pull_model/?purpose=embedding')) return {ok: true, body: {getReader: () => reader}}
			if (url.includes('add_embedding_models/')) return {ok: true, json: async () => ({added: true})}
			throw new Error('Unexpected endpoint: ' + url)
		})
		vi.stubGlobal('fetch', fetch)
		const settingsCallback = vi.fn()
		const available = Object.freeze(['all-MiniLM-L6-v2'])
		render(<EmbeddingSettings
			embeddingModels={available}
			embeddingModel="all-MiniLM-L6-v2"
			selectedEmbeddingModel="all-MiniLM-L6-v2"
			currentSettings={Object.freeze({...defaultSettings, llm_provider: provider})}
			settingsCallback={settingsCallback}
		/>)
		fireEvent.click(screen.getAllByRole('button', {name: 'Download'})[0])
		await waitFor(() => expect(settingsCallback).toHaveBeenCalledWith(expect.objectContaining({
			embedding_models: ['all-MiniLM-L6-v2', 'nomic-embed-text:latest'],
			selectedEmbeddingModel: 'nomic-embed-text:latest',
		})))
		expect(fetch.mock.calls.filter(([url]) => url.includes('get_ollama_models/?purpose=embedding'))).toHaveLength(2)
		expect(fetch).toHaveBeenCalledWith(expect.stringContaining('add_embedding_models/'), expect.objectContaining({
			body: JSON.stringify({embedding_models: [{name: 'nomic-embed-text:latest', size: '0.20', source: 'ollama'}]}),
		}))
	})

	it('does not offer downloads or probe Ollama when TEI embeddings are configured', () => {
		const fetch = vi.fn()
		vi.stubGlobal('fetch', fetch)
		const model = 'nomic-ai/nomic-embed-text-v1'
		const settings = applyModelProvider(defaultSettings, 'vllm', model)
		render(<EmbeddingSettings
			embeddingModels={settings.embedding_models}
			embeddingModel={model}
			selectedEmbeddingModel={model}
			currentSettings={settings}
			settingsCallback={vi.fn()}
		/>)
		expect(screen.getByText(model)).toBeInTheDocument()
		expect(screen.queryByRole('button', {name: 'Download'})).not.toBeInTheDocument()
		expect(fetch).not.toHaveBeenCalled()
	})

	it('replaces a stale saved Ollama embedding with the OpenAI default', () => {
		localStorage.setItem('upEmbeddingModelNodeState', JSON.stringify({
			selectedEmbeddingModel: 'nomic-embed-text:latest', distanceFn: 'l2',
		}))
		const settingsCallback = vi.fn()
		render(<ReactFlowProvider>
			<EmbeddingModelNode data={{
				title: 'Embedding Model',
				currentSettings: applyModelProvider(defaultSettings, 'ollama', '', 'openai'),
				settingsCallback,
			}} />
		</ReactFlowProvider>)
		expect(screen.queryByRole('option', { name: 'nomic-embed-text:latest' })).not.toBeInTheDocument()
		expect(settingsCallback).toHaveBeenLastCalledWith(expect.objectContaining({
			selectedEmbeddingModel: 'text-embedding-3-small',
		}))
		localStorage.removeItem('upEmbeddingModelNodeState')
	})
})
