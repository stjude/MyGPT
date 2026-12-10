export const openAIEmbeddingModels = [
	'text-embedding-3-small',
	'text-embedding-3-large',
	'text-embedding-ada-002',
]

export const openAILlms = ['gpt-6-luna']
export const isOpenAIModel = (model: string) => openAILlms.includes(model) || model.startsWith('openai:')
export const usesOpenAIResponses = (settings: { llm_provider?: string }) =>
	settings.llm_provider === 'openai-responses'
const configuredLlm = import.meta.env.VITE_DEFAULT_LLM || ''
const defaultLlm = configuredLlm && !isOpenAIModel(configuredLlm) ? configuredLlm : 'llama3:latest'

const defaultSettings = {
	showSettings: false,
	showUpload: false,
	showLogin: false,
	loggedin: false,
	darkMode: false,
	showFAQ: false,
	settingsPanels: [ 
		{key:'datasets', text:'Document libraries'},
		{key: 'chatsettings', text: 'Chat settings'},
		{key:'llms', text:'LLMs'},
		// {key:'llm_parameters', text:'Prompt and LLM parameters'},
		// {key:'embedding_models', text:'Embedding Models'},
		// {key:'relevance_score', text:'Relevance score parameters'},
		{key: 'mcp', text: 'Model Context Protocol (MCP)'},
		{key: 'developer_api', text: 'Developer / API'},
	],
	selectedPanel: 'datasets',
	llm_provider: 'ollama',
	embedding_provider: 'local',
	llms: [defaultLlm],
    defaultLlm,
	selectedLlm: defaultLlm,
    datasets: ['None'],
	defaultDataset: 'None',
    selectedDataset: 'None',
	DatasetLanguage: 'english',
	fetchDatasets: true,
	datasetsUpdated: false,
    defaultEmbeddingModel: 'nomic-embed-text:latest',
	selectedEmbeddingModel: 'nomic-embed-text:latest',
	configuredEmbeddingModel: '',
	embedding_models: [
		'multi-qa-MiniLM-L6-cos-v1',
		'all-MiniLM-L6-v2',
		'all-MiniLM-L12-v2',
		'all-mpnet-base-v2', 
		'multi-qa-mpnet-base-dot-v1',
		'paraphrase-albert-small-v2',
		'snowflake-arctic-embed:latest',
		'nomic-embed-text:latest',
		'nomic-embed-text:v1.5',
		'qwen3-embedding:latest',
		'nomic-embed-text-v2-moe:latest',
		// 'nomic-ai/nomic-embed-text-v1',
		// 'hf.co/nomic-ai/nomic-embed-text-v2-moe-GGUF:Q4_K_M',
		// 'hf.co/nomic-ai/nomic-embed-text-v1.5-GGUF:latest',
		'bge-m3:latest',
		'mxbai-embed-large:latest',
		'granite-embedding:latest'
	],
    system_prompt: '###INSTRUCTIONS#### \n Use following information to answer the question in less than 200 words, try not to use any other information other than provided context. if the information is not in the context, then tell user that information is not found in the documents. \n ### CONTEXT ####',
	direct_chat_system_prompt: 'Answer the question in less than 200 words.',
	maximum_chunks_count: 15,
	no_chunk_cutoff: false,
	fetchPapers: false,
	temperature: 0.4,
	top_k: 20,
	top_p: 0.7,
	relevance_score_cutoff: {
		question_best: 0.2,
		question_worst: 1.7,
		answer_best: 0.12,
		answer_worst: 1.42,
		Qsem_a: 4,
        Qkey_b: -4,
        Qrank_c: -1,
        Asem_x: 5,
        Akey_y: -2,
        Arank_z: 0,
        QRS_p: 1,
        ARS_q: 2,
		HI_by_equation: false,
	},
	LLM_server_API_specs: 'ollama', // 'openai', 'ollama', 'sjray'
	use_default_qrs: true,
	use_default_ars: true,
	use_default_hi: true,
	restriction_without_login: false,
	answerWithoutContext: false,
	MCP_tools: [],
	disclaimer_text: `
	<p>
		This website is intended solely for authorized reviewers of “Accelerating Scientific Insights with MyGPT” submitted to [Journal Name]. The purpose of this website is to provide a demonstration of the MyGPT software described in the article, allowing reviewers to evaluate its features and capabilities.
		</br>
		</br>
		By accessing this website, you acknowledge that:
		</br>
		</br>
		<ol style="list-style-type: decimal; padding-left: 30px;">
			<li>You are an authorized reviewer of “Accelerating Scientific Insights with MyGPT” and have been provided login credentials by the authors.</li>
			<li>Your access to this website is strictly limited to review purposes only, and you will not use or disclose any information obtained from this website for any other purpose.</li>
			<li>You will maintain the confidentiality of all information and materials accessed through this website, including any proprietary or confidential information related to MyGPT.</li>
		</ol>
		
		</br>		
		Upon completion of the review process, all uploaded documents, questions provided by reviewers, and answers generated during the review process will be removed from the Website. The Website will be reset to its original state, and no information or materials will be retained or used for any purpose other than facilitating the review process.
		</br>
		</br>
		By logging in and accessing this website, you agree to be bound by these terms and conditions. If you are not an authorized reviewer or do not agree with these terms, please do not access this website.
		</br>
		</br>
		<b>Important:</b> This website is intended for review and should not be used for other purposes. The MyGPT application described in the article is subject to the GNU General Public License v3.0 . Any unauthorized use of the software or its features is strictly prohibited.
		
		</p>`
  }

  export default defaultSettings;

export const getEmbeddingModels = (settings: { embedding_provider?: string; embedding_models?: string[]; configuredEmbeddingModel?: string }) =>
	settings.configuredEmbeddingModel
		? [settings.configuredEmbeddingModel]
		: settings.embedding_provider === 'openai'
		? [...openAIEmbeddingModels]
		: (settings.embedding_models || defaultSettings.embedding_models).filter(model => !openAIEmbeddingModels.includes(model))

export const applyModelProvider = (
	settings: typeof defaultSettings, llmProvider: string,
	configuredEmbeddingModel = settings.configuredEmbeddingModel, embeddingProvider = settings.embedding_provider,
): typeof defaultSettings => {
	const openai = usesOpenAIResponses({ llm_provider: llmProvider })
	const compatible = llmProvider === 'openai' || llmProvider === 'vllm'
	const llms = openai ? [...openAILlms] : (Array.isArray(settings.llms) ? settings.llms : [settings.llms])
		.filter(model => compatible || !isOpenAIModel(model))
	const fallbackLlm = openai ? openAILlms[0] : compatible ? (llms[0] || '') : defaultLlm
	const availableEmbeddings = getEmbeddingModels({
		embedding_provider: embeddingProvider,
		embedding_models: settings.embedding_models,
		configuredEmbeddingModel,
	})
	const embeddingModels = availableEmbeddings.length ? availableEmbeddings : [...defaultSettings.embedding_models]
	const fallbackEmbedding = configuredEmbeddingModel || (embeddingProvider === 'openai' ? openAIEmbeddingModels[0] : defaultSettings.defaultEmbeddingModel)
	return {
		...settings,
		llm_provider: llmProvider,
		embedding_provider: embeddingProvider,
		llms: llms.length || compatible ? llms : [fallbackLlm],
		defaultLlm: fallbackLlm,
		selectedLlm: (openai || compatible ? llms.includes(settings.selectedLlm) : Boolean(settings.selectedLlm) && !isOpenAIModel(settings.selectedLlm)) ? settings.selectedLlm : fallbackLlm,
		embedding_models: embeddingModels,
		configuredEmbeddingModel,
		defaultEmbeddingModel: fallbackEmbedding,
		selectedEmbeddingModel: embeddingModels.includes(settings.selectedEmbeddingModel) ? settings.selectedEmbeddingModel : fallbackEmbedding,
		LLM_server_API_specs: compatible ? llmProvider : openai ? 'openai' : 'ollama',
	}
}
	
