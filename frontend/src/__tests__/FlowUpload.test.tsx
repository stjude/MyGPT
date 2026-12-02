import { useState, type ComponentType, type MouseEvent } from 'react'
import { vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Node } from '@xyflow/react'
import FlowUpload from '../components/FlowUpload'

vi.mock('@xyflow/react', async (importOriginal) => {
	const original = await importOriginal<typeof import('@xyflow/react')>()
	return {
		...original,
		Handle: () => null,
		Controls: () => null,
		ReactFlow: ({ nodes, nodeTypes, onNodeClick }: {
			nodes: Node[]
			nodeTypes: Record<string, ComponentType<{ data: Record<string, unknown> }>>
			onNodeClick: (event: MouseEvent<HTMLButtonElement>, node: Node) => void
		}) => (
			<>
				{nodes.filter(node => node.type === 'uploadNode').map(node => {
					const UploadNode = nodeTypes.uploadNode
					return <UploadNode key={node.id} data={node.data} />
				})}
				<button onClick={event => {
					const node = nodes.find(node => node.type === 'uploadButtonNode')
					if (!node) throw new Error('Upload button node not found')
					onNodeClick(event, node)
				}}>Upload documents</button>
			</>
		),
	}
})

function FlowUploadHarness() {
	const [settings, setSettings] = useState({
		libraryName: 'Test library',
		docs: [{ title: 'paper', file: new File(['document'], 'paper.pdf') }],
		languageOfDocs: 'English',
	})
	return <FlowUpload currentSettings={settings} settingsCallback={setSettings} />
}

const completedUpload = () => new Response(new ReadableStream({
	start(controller) {
		controller.enqueue(new TextEncoder().encode('{"type":"done"}\n'))
		controller.close()
	},
}))

describe('FlowUpload completion state', () => {
	beforeEach(() => localStorage.clear())
	afterEach(() => {
		cleanup()
		vi.unstubAllGlobals()
		vi.restoreAllMocks()
	})

	it('clears validation after success and restores it only on the next upload attempt', async () => {
		const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(completedUpload())
		vi.stubGlobal('fetch', fetchMock)
		vi.spyOn(console, 'error').mockImplementation(() => {})
		render(<FlowUploadHarness />)

		fireEvent.click(screen.getByRole('button', { name: 'Upload documents' }))
		expect(await screen.findByText('Library uploaded successfully')).toBeInTheDocument()
		await waitFor(() => expect(screen.getByPlaceholderText('Enter library name')).toHaveValue(''))
		expect(screen.getByText('No files selected')).toBeInTheDocument()
		expect(screen.queryByText('* Library name cannot be empty.')).not.toBeInTheDocument()
		expect(screen.queryByText('* Please select at least one document.')).not.toBeInTheDocument()

		fireEvent.click(screen.getByRole('button', { name: 'Upload documents' }))
		expect(screen.queryByText('Library uploaded successfully')).not.toBeInTheDocument()
		expect(screen.getByText('* Library name cannot be empty.')).toBeInTheDocument()
		expect(screen.getByText('* Please select at least one document.')).toBeInTheDocument()
		expect(fetchMock).toHaveBeenCalledTimes(1)
	})

	it('clears a prior upload error when a retry succeeds', async () => {
		vi.stubGlobal('fetch', vi.fn<typeof fetch>()
			.mockResolvedValueOnce(new Response(null, { status: 500 }))
			.mockResolvedValueOnce(completedUpload()))
		vi.spyOn(console, 'error').mockImplementation(() => {})
		render(<FlowUploadHarness />)

		fireEvent.click(screen.getByRole('button', { name: 'Upload documents' }))
		expect(await screen.findByText('Error uploading documents')).toBeInTheDocument()
		fireEvent.click(screen.getByRole('button', { name: 'Upload documents' }))
		expect(await screen.findByText('Library uploaded successfully')).toBeInTheDocument()
		expect(screen.queryByText('Error uploading documents')).not.toBeInTheDocument()
		expect(screen.queryByText('* Library name cannot be empty.')).not.toBeInTheDocument()
		expect(screen.queryByText('* Please select at least one document.')).not.toBeInTheDocument()
	})
})
