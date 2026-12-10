import { fireEvent, render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import { ReactFlowProvider } from '@xyflow/react'
import AddLibrarySettings from '../components/AddLibrarySettings'
import EmbeddingModelNode from '../components/Flow/StageOne/EmbeddingModelNode'
import defaultSettings, { openAIEmbeddingModels, applyModelProvider } from '../utils/DefaultState'
import { fetchAndRegisterOllamaEmbeddingModels } from '../utils/GPTHomeAPI'
import { directChatDataset, rememberModelCatalog, translationModel } from '../utils/ModelCatalog'

describe('Independent Ollama embedding discovery', () => {
	afterEach(() => {
		vi.unstubAllGlobals()
		localStorage.removeItem('access')
		rememberModelCatalog({ provider: 'ollama', models: [] })
	})

	it.each(['openai', 'vllm'])('registers installed Ollama embeddings independently of %s generation', async provider => {
		const settings = { llm_provider: provider, embedding_provider: 'local' }
		const controller = new AbortController()
		localStorage.setItem('access', 'test-only-token')
		rememberModelCatalog({ provider, models: [{ name: 'Qwen/Test-Model', direct_chat_dataset: 'remote_chat' }] })
		const fetch = vi.fn(async (url: string) => {
			if (url.includes('get_ollama_models/?purpose=embedding')) return Response.json({ models: [
				{ name: 'nomic-embed-text:latest', size: 200_000_000, family: 'nomic-bert', quantization_level: 'Q8_0' },
				{ name: 'bert-embedding:latest', size: 100_000_000, details: { family: 'bert', quantization_level: 'F16' } },
				{ name: 'llama3:latest', size: 4_000_000_000, family: 'llama', quantization_level: 'Q4_0' },
			] })
			if (url.includes('add_embedding_models/')) return Response.json({ added: true })
			throw new Error('Unexpected endpoint: ' + url)
		})
		vi.stubGlobal('fetch', fetch)
		expect(await fetchAndRegisterOllamaEmbeddingModels(settings, controller.signal)).toEqual([
			'nomic-embed-text:latest', 'bert-embedding:latest',
		])
		expect(fetch).toHaveBeenCalledTimes(2)
		expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining('/api/add_embedding_models/'), expect.objectContaining({
			signal: controller.signal,
			headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer test-only-token' },
			body: JSON.stringify({ embedding_models: [
				{ name: 'nomic-embed-text:latest', size: '0.20', source: 'ollama' },
				{ name: 'bert-embedding:latest', size: '0.10', source: 'ollama' },
			] }),
		}))
		expect(translationModel('Qwen/Test-Model')).toBe('Qwen/Test-Model')
		expect(directChatDataset('Qwen/Test-Model')).toBe('remote_chat')
	})

	it.each([
		{ embedding_provider: 'openai' },
		{ embedding_provider: 'openai-compatible', embedding_model: 'nomic-ai/nomic-embed-text-v1' },
		{ embedding_provider: 'local', embedding_model: 'nomic-ai/nomic-embed-text-v1' },
	])('does not contact Ollama for hosted/configured embeddings: %j', async settings => {
		const fetch = vi.fn()
		vi.stubGlobal('fetch', fetch)
		expect(await fetchAndRegisterOllamaEmbeddingModels(settings)).toEqual([])
		expect(fetch).not.toHaveBeenCalled()
	})

	it.each(['discovery', 'registration'])('surfaces Ollama embedding %s failures', async failure => {
		const fetch = vi.fn().mockResolvedValueOnce(failure === 'discovery'
			? new Response('', { status: 503 })
			: Response.json({ models: [
				{ name: 'nomic-embed-text:latest', size: 200_000_000, family: 'nomic-bert' },
			] }))
			.mockResolvedValueOnce(Response.json({ added: false }))
		vi.stubGlobal('fetch', fetch)
		await expect(fetchAndRegisterOllamaEmbeddingModels({ embedding_provider: 'local' })).rejects.toThrow(
			failure === 'discovery' ? 'Unable to list' : 'Unable to register',
		)
		expect(fetch).toHaveBeenCalledTimes(failure === 'discovery' ? 1 : 2)
	})
})

describe('OpenAI embedding selection', () => {
	it('keeps the local default without OpenAI models until OpenAI is enabled', () => {
		expect(defaultSettings.selectedEmbeddingModel).toBe('nomic-embed-text:latest')
		for (const model of openAIEmbeddingModels) {
			expect(defaultSettings.embedding_models).not.toContain(model)
		}
	})

	it('offers OpenAI models for Zotero with an existing list and saves the selected name', () => {
		localStorage.clear()
		const settingsCallback = vi.fn()
		render(
			<AddLibrarySettings
				currentSettings={{
					...defaultSettings,
					embedding_provider: 'openai',
					embedding_models: ['nomic-embed-text:latest', 'text-embedding-3-small'],
				}}
				settingsCallback={settingsCallback}
			/>
		)

		fireEvent.click(screen.getByText('Add Zotero library'))
		const options = screen.getAllByRole('option', { name: 'text-embedding-3-large' })
		const select = options[0].closest('select')
		if (!select) throw new Error('Embedding model selector not found')
		expect(Array.from(select.options).filter(option => option.value === 'text-embedding-3-small')).toHaveLength(1)
		expect(Array.from(select.options).map(option => option.value)).toEqual([
			...openAIEmbeddingModels,
		])

		fireEvent.change(select, { target: { value: 'text-embedding-3-large' } })
		expect(settingsCallback).toHaveBeenLastCalledWith(expect.objectContaining({
			selectedEmbeddingModel: 'text-embedding-3-large',
		}))
	})

	it('offers OpenAI models in the advanced document upload node', () => {
		localStorage.clear()
		const settingsCallback = vi.fn()
		render(
			<ReactFlowProvider>
				<EmbeddingModelNode data={{
					title: 'Embedding Model',
					currentSettings: applyModelProvider(defaultSettings, 'ollama', '', 'openai'),
					settingsCallback,
				}} />
			</ReactFlowProvider>
		)
		const select = screen.getByRole('option', { name: 'text-embedding-3-small' }).closest('select')
		if (!select) throw new Error('Embedding model selector not found')
		fireEvent.change(select, { target: { value: 'text-embedding-3-small' } })
		expect(settingsCallback).toHaveBeenLastCalledWith(expect.objectContaining({
			selectedEmbeddingModel: 'text-embedding-3-small',
		}))
	})

	it('restricts advanced uploads to TEI despite a saved Ollama model', () => {
		localStorage.setItem('upEmbeddingModelNodeState', JSON.stringify({
			selectedEmbeddingModel: 'nomic-embed-text:latest', distanceFn: 'l2',
		}))
		const model = 'nomic-ai/nomic-embed-text-v1'
		const settingsCallback = vi.fn()
		render(<ReactFlowProvider>
			<EmbeddingModelNode data={{
				currentSettings: { ...defaultSettings, configuredEmbeddingModel: model },
				settingsCallback,
			}} />
		</ReactFlowProvider>)
		const select = screen.getByRole('option', { name: model }).closest('select')
		if (!select) throw new Error('Embedding model selector not found')
		expect(Array.from(select.options).map(option => option.value)).toEqual([model])
		expect(select).toHaveValue(model)
		expect(settingsCallback).toHaveBeenCalledWith(expect.objectContaining({selectedEmbeddingModel: model}))
		localStorage.clear()
	})
})
