import { useState, useEffect } from 'react';
import {
    Handle,
    Position,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import defaultSettings from '../../../utils/DefaultState'
import { fetchAndRegisterOllamaModels } from '../../../utils/GPTHomeAPI'

const stateKey = 'seLLMNodeState';
const LLMNode = ({ data }: any) => {
    const [collapsed, setCollapsed] = useState(false);

    const [llmOptions, setLlmOptions] = useState<string[]>(data.currentSettings.llms || defaultSettings.llms);

    useEffect(() => {
        const abortController = new AbortController();
        
        const fetchOllamaLLMs = async () => {
            try {
                const ollamaLlms = await fetchAndRegisterOllamaModels(data.currentSettings, abortController.signal);
                setLlmOptions(ollamaLlms);
            } catch (error) {
                if (error instanceof Error && error.name === 'AbortError') return;
                console.error('Failed to fetch Ollama models:', error);
            }
        };
        
        fetchOllamaLLMs();
        
        return () => abortController.abort();
    }, [data.currentSettings]);

    const getInitialUploadNodeData = () => {
        try {
            const saved = localStorage.getItem(stateKey)
            if (saved) {
                const parsed = JSON.parse(saved)
                if (llmOptions.includes(parsed.selectedLlm)) return parsed
            }
        } catch (error) {
            console.error('Failed to parse uploadNodeData from localStorage:', error)
        }

        return {
            selectedLlm: data.currentSettings.defaultLlm || defaultSettings.defaultLlm
        }
    }

    const initialData = getInitialUploadNodeData()
    const [selectedLlm, setSelectedLlm] = useState(initialData.selectedLlm)

    useEffect(() => {
        if (llmOptions.length && !llmOptions.includes(selectedLlm)) {
            setSelectedLlm(llmOptions.includes(data.currentSettings.defaultLlm) ? data.currentSettings.defaultLlm : llmOptions[0])
        }
    }, [llmOptions, selectedLlm, data.currentSettings.defaultLlm])

    useEffect(() => {
        // localStorage.setItem(
        //     stateKey,
        //     JSON.stringify({
        //         selectedLlm: selectedLlm,
        //     })
        // )
        data.setChatSettings((prev: any) => ({
            ...prev,
            llm: selectedLlm,
        }))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedLlm])

    const labelStyle: React.CSSProperties = {
        fontSize: 13,
        width: 100,
        flexShrink: 0,
        whiteSpace: 'nowrap',
        color: 'var(--flow-text)',
    };

    const rowStyle: React.CSSProperties = {
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        marginBottom: 12,
    };

    const inputStyle: React.CSSProperties = {
        flex: 1,
        padding: '6px 8px',
        fontSize: 13,
        border: '1px solid var(--flow-border)',
        borderRadius: 6,
        height: 30,
        boxSizing: 'border-box',
        backgroundColor: 'var(--flow-input)',
        color: 'var(--flow-text)',
    };

    return (
        <div
            style={{
                width: 330,
                border: '1px solid var(--flow-border)',
                borderRadius: 10,
                background: 'var(--flow-surface)',
                boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
                overflow: 'hidden',
            }}
        >
            {/* HEADER */}
            <div
                style={{
                    padding: '6px 10px',
                    fontWeight: 600,
                    background: 'rgb(103, 127, 139)',
                    color: '#fff',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                }}
            >
                <span>{data.title}</span>

                {/* Collapse Button */}
                <button
                    onClick={() => setCollapsed((prev) => !prev)}
                    style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#fff',
                        fontSize: 14,
                        cursor: 'pointer',
                    }}
                >
                    {collapsed ? '➕' : '➖'}
                </button>
            </div>

            {!collapsed && (
                <div style={{ padding: 12 }}>
                    {/* Available LLMs */}
                    <div style={rowStyle}>
                        <div style={labelStyle}>Available LLMs</div>
                        <select style={inputStyle} value={selectedLlm} onChange={(e) => setSelectedLlm(e.target.value)}>
                            {llmOptions.map((option) => (
                                <option key={option} value={option}>
                                    {option}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Chunk Size */}
                    {/* <div style={rowStyle}>
                        <div style={labelStyle}>Chunk Size</div>
                        <select style={inputStyle} defaultValue="100">
                            <option value="100">100</option>
                            <option value="200">200</option>
                            <option value="300">300</option>
                        </select>
                    </div> */}

                </div>
            )}

            <Handle type="target" position={Position.Left} style={{ top: 15, left: -10, transform: 'none', background: 'none', border: 'none' }}  />
            <Handle type="source" position={Position.Right} />
        </div>
    );
};

export default LLMNode;
