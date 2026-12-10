import { afterEach, describe, expect, it, vi } from 'vitest'
import { readModelResponse } from '../utils/ModelResponse'
import { fetchAndRegisterOllamaModels } from '../utils/GPTHomeAPI'
import { fetchAndRegisterOllamaModels as fetchSettingsModels } from '../utils/SettingsAPI'
import { OllamaChatStreamWithToolSupport } from '../utils/OllamaChat'
import { rememberModelCatalog, translationModel } from '../utils/ModelCatalog'
import defaultSettings, { isOpenAIModel, applyModelProvider, openAIEmbeddingModels } from '../utils/DefaultState'

afterEach(() => {
	vi.unstubAllGlobals()
	vi.restoreAllMocks()
})

const streamResponse = (chunks: string[]) => new Response(new ReadableStream({
	start(controller) {
		const encoder = new TextEncoder()
		chunks.forEach(chunk => controller.enqueue(encoder.encode(chunk)))
		controller.close()
	},
}))

describe('OpenAI model responses', () => {
	it('keeps gpt-oss on Ollama and recognizes explicit OpenAI names', () => {
		expect(isOpenAIModel('gpt-6-luna')).toBe(true)
		expect(isOpenAIModel('openai:gpt-custom')).toBe(true)
		expect(isOpenAIModel('gpt-oss:20b')).toBe(false)
	})

	it('reads deltas split across network chunks and accepts a final line without a newline', async () => {
		const setAnswer = vi.fn()
		const setThought = vi.fn()
		const response = streamResponse([
			'{"type":"thinking","content":"Reasoning"}\n{"type":"res',
			'ponse","content":"Hello "}\n{"type":"response","content":"world"}\n',
			'{"type":"done","done":true}',
		])
		const result = await readModelResponse(response, true, setAnswer, setThought)
		expect(result).toEqual({ content: 'Hello world', thought: 'Reasoning', answerReceived: true })
		expect(setAnswer).toHaveBeenLastCalledWith('Hello world')
		expect(setThought).toHaveBeenCalledWith('Reasoning')
	})

	it('does not interpret an error with done=true as successful completion', async () => {
		const response = streamResponse(['{"error":true,"error_message":"Model not found","done":true}\n'])
		await expect(readModelResponse(response, true, vi.fn(), null)).rejects.toThrow('Model not found')
	})

	it('rejects a truncated stream even if a partial answer was received', async () => {
		const response = streamResponse(['{"type":"response","content":"partial"}\n'])
		await expect(readModelResponse(response, true, vi.fn(), null)).rejects.toThrow('before completion')
	})

	it('surfaces missing credentials before attempting to read a stream', async () => {
		const response = Response.json({ error: true, error_message: 'Configure OPENAI_API_KEY' }, { status: 400 })
		await expect(readModelResponse(response, true, vi.fn(), null)).rejects.toThrow('OPENAI_API_KEY')
	})

	it('keeps non-streaming generate and chat response shapes compatible', async () => {
		for (const payload of [{ response: 'Answer', thinking: '' }, { content: 'Answer', thinking: '' }]) {
			const setAnswer = vi.fn()
			const result = await readModelResponse(Response.json(payload), false, setAnswer, null)
			expect(result.answerReceived).toBe(true)
			expect(setAnswer).toHaveBeenCalledWith('Answer')
		}
	})

	it('does not contact Ollama when OpenAI is enabled', async () => {
		const fetch = vi.fn().mockResolvedValue(Response.json({ settings: { llm_provider: 'openai-responses' } }))
		vi.stubGlobal('fetch', fetch)
		rememberModelCatalog({ provider: 'ollama', models: [] })
		expect(await fetchAndRegisterOllamaModels({ llm_provider: 'openai-responses' })).toEqual(['gpt-6-luna'])
		expect(translationModel('gpt-6-luna')).toBe('gpt-6-luna')
		expect(fetch).not.toHaveBeenCalled()
		expect(await fetchSettingsModels(null, false)).toEqual({
			llms: ['gpt-6-luna'], llm: 'gpt-6-luna',
		})
		expect(fetch).toHaveBeenCalledTimes(1)
	})

	it.each([
		['vllm', 'openai'], ['openai', 'openai'],
		['vllm', 'local'], ['openai', 'local'],
	])('discovers exact served IDs for %s with %s embeddings in both helpers', async (provider, embeddingProvider) => {
		const models = ['gpt-6-luna', 'openai:gpt-custom', 'openai/gpt-oss-20b']
		const settings = {embedding_provider: embeddingProvider, llm_provider: provider}
		const fetch = vi.fn(async (url: string) => {
			if (url.includes('frontend_settings')) return Response.json({settings})
			if (url.includes('get_ollama_models')) return Response.json({
				provider, models: models.map(name => ({name, size: 0, quantization_level: 'unknown'})),
			})
			if (url.includes('add_ollama_models')) return Response.json({added: true})
			throw new Error('Unexpected endpoint: ' + url)
		})
		vi.stubGlobal('fetch', fetch)
		expect(await fetchAndRegisterOllamaModels(settings)).toEqual(models)
		expect(await fetchSettingsModels(null, false)).toEqual({llms: models, llm: models[0]})
		expect(fetch.mock.calls.filter(([url]) => url.includes('get_ollama_models'))).toHaveLength(2)
		expect(translationModel('openai:gpt-custom')).toBe('openai:gpt-custom')
	})

	it('does not show OpenAI models when Ollama mode is offline', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {})
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Ollama offline')))
		expect(await fetchAndRegisterOllamaModels({ llm_provider: 'ollama' })).toEqual([])
	})

	it('does not invent a generation model when an explicit server catalog is empty', () => {
		const settings = applyModelProvider({
			...defaultSettings, llms: [], selectedLlm: 'gpt-6-luna',
		}, 'vllm', '', 'openai')
		expect(settings.llms).toEqual([])
		expect(settings.selectedLlm).toBe('')
		expect(settings.embedding_models).toEqual(openAIEmbeddingModels)
	})

	it('resets incompatible selections when both providers change', () => {
		const cloud = applyModelProvider(defaultSettings, 'openai-responses', '', 'openai')
		expect(cloud.llms).toEqual(['gpt-6-luna'])
		expect(cloud.selectedLlm).toBe('gpt-6-luna')
		expect(cloud.selectedEmbeddingModel).toBe('text-embedding-3-small')
		expect(cloud.embedding_models).toEqual(openAIEmbeddingModels)
		const local = applyModelProvider(cloud, 'ollama', '', 'local')
		expect(local.selectedLlm).not.toBe('gpt-6-luna')
		expect(local.selectedEmbeddingModel).toBe('nomic-embed-text:latest')
		expect(local.embedding_models.some(model => openAIEmbeddingModels.includes(model))).toBe(false)
		expect(local.LLM_server_API_specs).toBe('ollama')
	})

	it('keeps embedding configuration unchanged when only generation changes', () => {
		const cloud = applyModelProvider(defaultSettings, 'openai-responses', '', 'openai')
		const compatible = applyModelProvider(cloud, 'vllm')
		expect(compatible.embedding_provider).toBe('openai')
		expect(compatible.embedding_models).toEqual(cloud.embedding_models)
		expect(compatible.selectedEmbeddingModel).toBe(cloud.selectedEmbeddingModel)
	})

	it('preserves local model selections and custom embedding choices in Ollama mode', () => {
		const settings = {
			...defaultSettings, llms: ['gpt-oss:20b'], selectedLlm: 'gpt-oss:20b',
			embedding_models: ['custom-local-embedding'], selectedEmbeddingModel: 'custom-local-embedding',
		}
		const local = applyModelProvider(settings, 'ollama')
		expect(local.selectedLlm).toBe('gpt-oss:20b')
		expect(local.embedding_models).toEqual(['custom-local-embedding'])
		expect(local.selectedEmbeddingModel).toBe('custom-local-embedding')
	})

	it('preserves function call IDs and encrypted output through the tool follow-up', async () => {
		const output = [
			{ type: 'reasoning', encrypted_content: 'opaque' },
			{ type: 'function_call', name: 'lookup', arguments: '{"q":"GPCR"}', call_id: 'call_1' },
		]
		const fetch = vi.fn()
			.mockResolvedValueOnce(Response.json({
				content: '', openai_output: output,
				tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'lookup', arguments: '{"q":"GPCR"}' } }],
			}))
			.mockResolvedValueOnce(streamResponse([
				'{"type":"response","content":"Final answer"}\n{"type":"done","done":true}\n',
			]))
		vi.stubGlobal('fetch', fetch)
		const client = { callTool: vi.fn().mockResolvedValue({ content: [{ type: 'text', text: 'Found' }] }) }
		const result = await OllamaChatStreamWithToolSupport(
			JSON.stringify({ model: 'gpt-6-luna', messages: [{ role: 'user', content: 'Question' }] }),
			vi.fn(), [{ name: 'lookup' }], client, true, false, null,
		)
		expect(result).toEqual({ content: 'Final answer', answerReceived: true })
		const followUp = JSON.parse(fetch.mock.calls[1][1].body)
		expect(followUp.new_conversation).toBe(false)
		expect(followUp.messages[1].openai_output).toEqual(output)
		expect(followUp.messages[2].tool_call_id).toBe('call_1')
		expect(client.callTool).toHaveBeenCalledWith({ name: 'lookup', arguments: { q: 'GPCR' } })
	})

	it.each([{ toolCalls: [] }, { toolCalls: undefined }, { toolCalls: null }])('returns an empty successful preflight result when tool_calls=$toolCalls', async ({ toolCalls }) => {
		const fetch = vi.fn().mockResolvedValue(Response.json({
			content: 'Ungrounded answer', thinking: 'Model reasoning', tool_calls: toolCalls,
		}))
		vi.stubGlobal('fetch', fetch)
		const setAnswer = vi.fn()
		const setThought = vi.fn()
		const client = { callTool: vi.fn() }
		const result = await OllamaChatStreamWithToolSupport(
			'{}', setAnswer, [{ name: 'lookup' }], client, false, true, setThought,
		)
		expect(result).toEqual({ content: '', answerReceived: true })
		expect(setAnswer).not.toHaveBeenCalled()
		expect(setThought).not.toHaveBeenCalled()
		expect(client.callTool).not.toHaveBeenCalled()
		expect(fetch).toHaveBeenCalledTimes(1)
	})

	it('displays a normal model answer when no tool call is needed', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
			content: 'No tool needed', thinking: 'Model reasoning', tool_calls: [],
		})))
		const setAnswer = vi.fn()
		const setThought = vi.fn()
		const result = await OllamaChatStreamWithToolSupport('{}', setAnswer, [], {}, true, false, setThought)
		expect(result).toEqual({ content: 'No tool needed', answerReceived: true })
		expect(setAnswer).toHaveBeenCalledTimes(1)
		expect(setAnswer).toHaveBeenCalledWith('No tool needed')
		expect(setThought).toHaveBeenCalledWith('Model reasoning')
	})
})
