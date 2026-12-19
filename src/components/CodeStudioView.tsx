import { useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  FileCode2,
  FileText,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { generateAppApi, optimizeCodeApi } from '../api';
import type { CodeOptimizationResult, GeneratedAppResult, GeneratedFile } from '../types';

interface CodeStudioViewProps {
  activeCode: string;
  activeLanguage: string;
  activeFileName: string;
  onCodeChange: (code: string) => void;
  onLanguageChange: (lang: string) => void;
  onFileNameChange: (name: string) => void;
  onSendToDocs: () => void;
  onActivity: (msg: string) => void;
}

const LANGUAGES = ['typescript', 'javascript', 'python', 'rust', 'go', 'sql', 'csharp'];

export function CodeStudioView({
  activeCode,
  activeLanguage,
  activeFileName,
  onCodeChange,
  onLanguageChange,
  onFileNameChange,
  onSendToDocs,
  onActivity,
}: CodeStudioViewProps) {
  const [mode, setMode] = useState<'optimizer' | 'generator'>('optimizer');

  // Optimizer state
  const [focus, setFocus] = useState('Rendimiento algorítmico, seguridad y mantenibilidad');
  const [optimizing, setOptimizing] = useState(false);
  const [optResult, setOptResult] = useState<CodeOptimizationResult | null>(null);
  const [optError, setOptError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Generator state
  const [appPrompt, setAppPrompt] = useState('');
  const [stack, setStack] = useState('TypeScript + React + Node.js');
  const [generating, setGenerating] = useState(false);
  const [generatedApp, setGeneratedApp] = useState<GeneratedAppResult | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [selectedFileIdx, setSelectedFileIdx] = useState(0);

  const handleOptimize = async () => {
    setOptError(null);
    setOptimizing(true);
    try {
      const result = await optimizeCodeApi(activeCode, activeLanguage, focus);
      setOptResult(result);
      onActivity(`Optimización completada: ${result.complexityBefore} → ${result.complexityAfter}`);
    } catch (err) {
      setOptError(err instanceof Error ? err.message : 'No se pudo optimizar el código.');
    } finally {
      setOptimizing(false);
    }
  };

  const handleApplyOptimized = () => {
    if (!optResult) return;
    onCodeChange(optResult.optimizedCode);
    onActivity('Código optimizado aplicado al editor activo.');
  };

  const handleGenerateApp = async () => {
    if (!appPrompt.trim()) {
      setGenError('Describe qué aplicación quieres construir.');
      return;
    }
    setGenError(null);
    setGenerating(true);
    try {
      const result = await generateAppApi(appPrompt.trim(), stack);
      setGeneratedApp(result);
      setSelectedFileIdx(0);
      onActivity(`Aplicación "${result.appName}" generada (${result.files.length} archivos).`);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'No se pudo generar la aplicación.');
    } finally {
      setGenerating(false);
    }
  };

  const loadGeneratedIntoEditor = (file: GeneratedFile) => {
    onFileNameChange(file.path.split('/').pop() || file.path);
    onLanguageChange(file.language.toLowerCase());
    onCodeChange(file.content);
    setMode('optimizer');
  };

  const downloadFile = (name: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  const selectedGenFile = generatedApp?.files[selectedFileIdx] ?? null;

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-[1440px]">
      {/* Mode Switch Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-white/8">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#F8FAFC] text-balance">
            Estudio de código
          </h1>
          <p className="text-sm text-[#94A3B8] mt-1">
            Optimiza algoritmos en tiempo real o genera aplicaciones completas listas para producción.
          </p>
        </div>
        <div className="inline-flex items-center p-1 rounded-lg bg-[#11161D] border border-white/8 shrink-0">
          <button
            type="button"
            onClick={() => setMode('optimizer')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'optimizer'
                ? 'bg-[#D97706] text-[#0B0F14] font-semibold'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Editor y optimizador
          </button>
          <button
            type="button"
            onClick={() => setMode('generator')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'generator'
                ? 'bg-[#D97706] text-[#0B0F14] font-semibold'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Crear aplicación
          </button>
        </div>
      </div>

      {mode === 'optimizer' ? (
        <div className="space-y-5">
          {/* Controls bar */}
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={activeFileName}
              onChange={(e) => onFileNameChange(e.target.value)}
              aria-label="Nombre de archivo"
              className="h-9 px-3 rounded-lg bg-[#11161D] border border-white/10 font-mono text-xs text-[#F8FAFC] w-44 focus:outline-none focus:border-[#E5A00D]"
            />
            <select
              value={activeLanguage}
              onChange={(e) => onLanguageChange(e.target.value)}
              aria-label="Lenguaje de programación"
              className="h-9 px-3 rounded-lg bg-[#11161D] border border-white/10 text-xs text-[#E6EDF3] focus:outline-none focus:border-[#E5A00D]"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              placeholder="Prioridad de optimización..."
              className="flex-1 min-w-[220px] h-9 px-3 rounded-lg bg-[#11161D] border border-white/10 text-xs text-[#E6EDF3] placeholder:text-[#64748B] focus:outline-none focus:border-[#E5A00D]"
            />
            <button
              type="button"
              onClick={onSendToDocs}
              className="h-9 px-3.5 rounded-lg border border-white/12 text-xs font-medium text-[#CBD5E1] hover:bg-white/[0.05] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Documentar</span>
            </button>
            <button
              type="button"
              onClick={handleOptimize}
              disabled={optimizing}
              className="h-9 px-4 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] disabled:opacity-55 text-[#0B0F14] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>{optimizing ? 'Optimizando...' : 'Optimizar código'}</span>
            </button>
          </div>

          {optError && (
            <div className="p-3.5 rounded-lg border border-[#F85149]/40 bg-[#F85149]/10 text-sm text-[#FFA198]">
              {optError}
            </div>
          )}

          {/* Split Editor */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <div className="rounded-xl bg-[#0D1117] border border-white/10 flex flex-col min-h-[420px]">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/8 bg-[#11161D] rounded-t-xl">
                <span className="font-mono text-xs text-[#CBD5E1]">{activeFileName}</span>
                <span className="text-xs text-[#8B949E] tabular-nums">
                  {activeCode.split('\n').length} líneas · Original
                </span>
              </div>
              <textarea
                value={activeCode}
                onChange={(e) => onCodeChange(e.target.value)}
                spellCheck={false}
                className="flex-1 w-full p-4 bg-transparent font-mono text-[13px] leading-relaxed text-[#E6EDF3] resize-none focus:outline-none min-h-[370px]"
              />
            </div>

            <div className="rounded-xl bg-[#0D1117] border border-white/10 flex flex-col min-h-[420px]">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/8 bg-[#11161D] rounded-t-xl">
                <span className="text-xs font-medium text-[#CBD5E1]">Resultado optimizado</span>
                {optResult ? (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => copyText(optResult.optimizedCode)}
                      className="inline-flex items-center gap-1 text-xs text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-[#3FB950]" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? 'Copiado' : 'Copiar'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyOptimized}
                      className="text-xs font-medium text-[#E5A00D] hover:text-[#FDE68A] cursor-pointer"
                    >
                      Aplicar al editor
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-[#6E7681]">Esperando análisis</span>
                )}
              </div>

              {optResult ? (
                <pre className="flex-1 p-4 overflow-auto font-mono text-[13px] leading-relaxed text-[#E6EDF3] max-h-[390px]">
                  <code>{optResult.optimizedCode}</code>
                </pre>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
                  <Wand2 className="w-8 h-8 text-[#475569] mb-3" />
                  <p className="text-sm text-[#94A3B8] max-w-xs">
                    Pulsa <strong className="text-[#E6EDF3]">Optimizar código</strong> para obtener una versión refactorizada con análisis de complejidad y mejoras de seguridad.
                  </p>
                </div>
              )}
            </div>
          </div>

          {optResult && (
            <div className="pt-5 border-t border-white/8 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <p className="text-sm text-[#CBD5E1] max-w-3xl">{optResult.summary}</p>
                <div className="flex items-center gap-2 text-xs font-mono shrink-0 text-[#94A3B8]">
                  <span>Antes: {optResult.complexityBefore}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#E5A00D]" />
                  <span className="text-[#3FB950]">Después: {optResult.complexityAfter}</span>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-white/10">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="bg-[#11161D] border-b border-white/8 text-xs text-[#8B949E]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium w-36">Categoría</th>
                      <th className="px-4 py-2.5 font-medium w-64">Mejora</th>
                      <th className="px-4 py-2.5 font-medium">Impacto técnico</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8">
                    {optResult.improvements.map((imp, idx) => (
                      <tr key={idx} className="hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5 text-xs font-medium text-[#E5A00D]">{imp.category}</td>
                        <td className="px-4 py-2.5 text-[#F1F5F9] font-medium">{imp.title}</td>
                        <td className="px-4 py-2.5 text-[#94A3B8]">{imp.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="rounded-xl bg-[#11161D] border border-white/10 p-5 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
              <div className="lg:col-span-3">
                <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                  Describe la aplicación o módulo que deseas construir
                </label>
                <textarea
                  rows={3}
                  value={appPrompt}
                  onChange={(e) => setAppPrompt(e.target.value)}
                  placeholder="Ej: Un servicio de colas de tareas distribuidas con reintentos exponenciales, idempotencia, API REST tipada y pruebas unitarias."
                  className="w-full p-3 rounded-lg bg-[#0B0F14] border border-white/12 text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#E5A00D]"
                />
              </div>
              <div className="flex flex-col justify-between gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                    Stack tecnológico
                  </label>
                  <input
                    type="text"
                    value={stack}
                    onChange={(e) => setStack(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-[#0B0F14] border border-white/12 text-xs text-[#E6EDF3] focus:outline-none focus:border-[#E5A00D]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleGenerateApp}
                  disabled={generating}
                  className="h-10 rounded-lg bg-[#D97706] hover:bg-[#E5A00D] disabled:opacity-55 text-[#0B0F14] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{generating ? 'Generando...' : 'Generar aplicación'}</span>
                </button>
              </div>
            </div>
            {genError && (
              <p className="text-sm text-[#FFA198]">{genError}</p>
            )}
          </div>

          {generatedApp ? (
            <div className="space-y-5">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 pb-4 border-b border-white/8">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#F8FAFC]">
                    {generatedApp.appName}
                  </h2>
                  <p className="text-sm text-[#94A3B8] mt-1">{generatedApp.summary}</p>
                </div>
                <p className="text-xs text-[#8B949E] shrink-0">
                  {generatedApp.stack.join(' · ')}
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-4 space-y-2">
                  <p className="text-xs font-medium text-[#8B949E] px-1">
                    Archivos generados ({generatedApp.files.length})
                  </p>
                  {generatedApp.files.map((file, idx) => (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedFileIdx(idx)}
                      className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                        idx === selectedFileIdx
                          ? 'bg-[#D97706]/12 border-[#D97706]/40 text-[#F8FAFC]'
                          : 'bg-[#11161D] border-white/8 text-[#CBD5E1] hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-mono text-xs mb-1">
                        <FileCode2 className="w-3.5 h-3.5 text-[#E5A00D] shrink-0" />
                        <span className="truncate">{file.path}</span>
                      </div>
                      <p className="text-xs text-[#8B949E] line-clamp-2">{file.description}</p>
                    </button>
                  ))}

                  <div className="pt-4 mt-4 border-t border-white/8">
                    <p className="text-xs font-medium text-[#8B949E] mb-2">Notas de arquitectura</p>
                    <ul className="space-y-1.5 text-xs text-[#94A3B8] list-disc pl-4">
                      {generatedApp.architectureNotes.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="lg:col-span-8 rounded-xl bg-[#0D1117] border border-white/10 overflow-hidden flex flex-col">
                  {selectedGenFile && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-white/8 bg-[#11161D]">
                        <span className="font-mono text-xs text-[#F1F5F9]">
                          {selectedGenFile.path}
                        </span>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => loadGeneratedIntoEditor(selectedGenFile)}
                            className="text-xs font-medium text-[#E5A00D] hover:text-[#FDE68A] cursor-pointer"
                          >
                            Abrir en editor
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadFile(
                                selectedGenFile.path.split('/').pop() || 'archivo.txt',
                                selectedGenFile.content
                              )
                            }
                            className="inline-flex items-center gap-1 text-xs text-[#CBD5E1] hover:text-[#F8FAFC] cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Descargar</span>
                          </button>
                        </div>
                      </div>
                      <pre className="p-4 overflow-auto font-mono text-[13px] leading-relaxed text-[#E6EDF3] max-h-[520px]">
                        <code>{selectedGenFile.content}</code>
                      </pre>
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="py-16 text-center rounded-xl border border-dashed border-white/12">
              <FileCode2 className="w-8 h-8 text-[#475569] mx-auto mb-3" />
              <p className="text-sm text-[#94A3B8]">
                Describe tu sistema arriba para generar estructura, código tipado y notas de arquitectura.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
