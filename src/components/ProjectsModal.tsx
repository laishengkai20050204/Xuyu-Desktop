import React, { useEffect, useState } from 'react';
import {
  Brain,
  FileText,
  FolderOpen,
  Loader2,
  MessageSquarePlus,
  Pin,
  PinOff,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import type {
  ProjectDetailResponse,
  ProjectKnowledgeFile,
  ProjectMemoryItem,
} from '../types/xuyu';
import { formatBytes } from '../utils/format';

type DetailTab = 'overview' | 'files' | 'memories';

export const ProjectsModal: React.FC = () => {
  const open = useChatStore((s) => s.projectsOpen);
  const close = useChatStore((s) => s.closeProjects);
  const projects = useChatStore((s) => s.projects);
  const refreshProjects = useChatStore((s) => s.refreshProjects);
  const startNewConversation = useChatStore((s) => s.startNewConversation);
  const showToast = useChatStore((s) => s.showToast);
  const getAPICtx = useSettingsStore((s) => s.getAPICtx);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [tab, setTab] = useState<DetailTab>('overview');

  // Create form
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  // Overview edit state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  // Knowledge file form
  const [fileTitle, setFileTitle] = useState('');
  const [fileContent, setFileContent] = useState('');
  const [showAddFile, setShowAddFile] = useState(false);
  const [previewFile, setPreviewFile] = useState<ProjectKnowledgeFile | null>(null);

  // Memory form
  const [memInput, setMemInput] = useState('');

  useEffect(() => {
    if (!open) return;
    void refreshProjects();
  }, [open, refreshProjects]);

  useEffect(() => {
    if (!open) return;
    if (!selectedId && projects.length > 0 && !creating) {
      setSelectedId(projects[0].id);
    }
  }, [open, projects, selectedId, creating]);

  useEffect(() => {
    if (!open || !selectedId) {
      setDetail(null);
      return;
    }
    let alive = true;
    setLoadingDetail(true);
    setPreviewFile(null);
    xuyuAPI
      .getProject(getAPICtx(), selectedId)
      .then((res) => {
        if (!alive) return;
        setDetail(res);
        setName(res.project.name);
        setDescription(res.project.description || '');
        setInstructions(res.project.instructions || '');
        setMemoryEnabled(res.project.memory_enabled);
      })
      .catch((e) => alive && showToast((e as Error).message, 'error'))
      .finally(() => alive && setLoadingDetail(false));
    return () => {
      alive = false;
    };
  }, [open, selectedId, getAPICtx, showToast]);

  if (!open) return null;

  const reloadDetail = async (id: string) => {
    const res = await xuyuAPI.getProject(getAPICtx(), id);
    setDetail(res);
    void refreshProjects();
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const p = await xuyuAPI.createProject(getAPICtx(), {
        name: newName.trim(),
        description: newDesc.trim(),
      });
      setNewName('');
      setNewDesc('');
      setCreating(false);
      await refreshProjects();
      setSelectedId(p.id);
      setTab('overview');
      showToast('项目已创建', 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleSaveOverview = async () => {
    if (!selectedId || !name.trim()) return;
    setSaving(true);
    try {
      await xuyuAPI.updateProject(getAPICtx(), selectedId, {
        name: name.trim(),
        description: description.trim(),
        instructions: instructions.trim(),
        memory_enabled: memoryEnabled,
      });
      await reloadDetail(selectedId);
      showToast('项目设置已保存', 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async () => {
    if (!detail) return;
    try {
      await xuyuAPI.updateProject(getAPICtx(), detail.project.id, {
        pinned: !detail.project.pinned,
      });
      await reloadDetail(detail.project.id);
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleDeleteProject = async () => {
    if (!detail) return;
    if (!window.confirm(`确定删除项目「${detail.project.name}」吗？（不会删除对话本身）`)) return;
    try {
      await xuyuAPI.deleteProject(getAPICtx(), detail.project.id);
      setSelectedId(null);
      setDetail(null);
      await refreshProjects();
      showToast('项目已删除', 'info');
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleAddFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !fileTitle.trim() || !fileContent.trim()) return;
    try {
      await xuyuAPI.addProjectFile(getAPICtx(), selectedId, {
        title: fileTitle.trim(),
        content: fileContent,
        mime: fileTitle.endsWith('.md') ? 'text/markdown' : 'text/plain',
      });
      setFileTitle('');
      setFileContent('');
      setShowAddFile(false);
      await reloadDetail(selectedId);
      showToast('知识文件已添加', 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleUploadLocalText = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedId) return;
    try {
      const text = await file.text();
      await xuyuAPI.addProjectFile(getAPICtx(), selectedId, {
        title: file.name,
        content: text,
        mime: file.type || 'text/plain',
      });
      await reloadDetail(selectedId);
      showToast(`已导入 ${file.name}`, 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !memInput.trim()) return;
    try {
      await xuyuAPI.addProjectMemory(getAPICtx(), selectedId, memInput.trim(), false);
      setMemInput('');
      await reloadDetail(selectedId);
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleToggleMemPin = async (m: ProjectMemoryItem) => {
    if (!selectedId) return;
    try {
      await xuyuAPI.updateProjectMemory(getAPICtx(), selectedId, m.id, { pinned: !m.pinned });
      await reloadDetail(selectedId);
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const files = detail?.files || [];
  const memories = detail?.memories || [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--overlay)' }}
      onClick={close}
    >
      <div
        className="animate-modal-in flex h-[600px] w-full max-w-[840px] overflow-hidden rounded-2xl border"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--hairline)',
          boxShadow: 'var(--shadow-lg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Project List */}
        <div
          className="flex w-[240px] shrink-0 flex-col border-r"
          style={{ backgroundColor: 'var(--sidebar)', borderColor: 'var(--hairline)' }}
        >
          <div className="flex items-center justify-between px-3.5 py-3">
            <span className="text-[14px] font-semibold" style={{ color: 'var(--ink)' }}>
              项目空间
            </span>
            <button
              type="button"
              onClick={() => {
                setCreating(true);
                setSelectedId(null);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--sidebar-active)]"
              style={{ color: 'var(--ink)' }}
              title="新建项目"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 space-y-0.5">
            {projects.length === 0 ? (
              <div className="px-3 py-10 text-center text-[12px]" style={{ color: 'var(--tertiary-ink)' }}>
                暂无项目，点击右上角创建
              </div>
            ) : (
              projects.map((p) => {
                const active = selectedId === p.id && !creating;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setCreating(false);
                      setSelectedId(p.id);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--sidebar-active)' : 'transparent',
                      color: active ? 'var(--ink)' : 'var(--secondary-ink)',
                    }}
                  >
                    <FolderOpen className="h-4 w-4 shrink-0 opacity-70" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 text-[13px] font-medium">
                        <span className="truncate">{p.name}</span>
                        {p.pinned && <Pin className="h-2.5 w-2.5 shrink-0 opacity-60" />}
                      </div>
                      <div className="text-[10.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                        {p.conv_count ?? 0} 对话 · {p.file_count ?? 0} 资料
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Detail */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div
            className="flex h-12 shrink-0 items-center justify-between border-b px-5"
            style={{ borderColor: 'var(--hairline)' }}
          >
            {creating ? (
              <span className="text-[14px] font-semibold" style={{ color: 'var(--ink)' }}>
                新建项目
              </span>
            ) : detail ? (
              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate text-[14px] font-semibold" style={{ color: 'var(--ink)' }}>
                  {detail.project.name}
                </span>
                <button
                  type="button"
                  onClick={() => void handleTogglePin()}
                  className="flex h-6.5 w-6.5 items-center justify-center rounded hover:bg-[var(--surface-subtle)]"
                  style={{ color: detail.project.pinned ? 'var(--ink)' : 'var(--tertiary-ink)' }}
                  title={detail.project.pinned ? '取消置顶' : '置顶项目'}
                >
                  {detail.project.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                </button>
              </div>
            ) : (
              <span className="text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
                选择或创建项目
              </span>
            )}
            <div className="flex items-center gap-1.5">
              {detail && !creating && (
                <button
                  type="button"
                  onClick={() => {
                    startNewConversation(detail.project.id);
                    close();
                  }}
                  className="flex h-7.5 items-center gap-1 rounded-lg px-2.5 text-[12px] font-medium"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  在此新建对话
                </button>
              )}
              <button
                type="button"
                onClick={close}
                className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--tertiary-ink)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {creating ? (
            <form onSubmit={handleCreate} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
                  项目名称
                </label>
                <input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="例如：论文写作、AlphaVector 研究…"
                  className="h-9.5 w-full rounded-lg border px-3 text-[13.5px] outline-none focus:border-[var(--border-focus)]"
                  style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
                  简介（可选）
                </label>
                <input
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="简短说明这个项目的目标"
                  className="h-9.5 w-full rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-focus)]"
                  style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="rounded-lg border px-3.5 py-1.5 text-[12.5px]"
                  style={{ borderColor: 'var(--hairline)', color: 'var(--secondary-ink)' }}
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={!newName.trim()}
                  className="rounded-lg px-4 py-1.5 text-[12.5px] font-medium disabled:opacity-40"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                >
                  创建项目
                </button>
              </div>
            </form>
          ) : loadingDetail ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
              <Loader2 className="h-4 w-4 animate-spin" />
              加载项目…
            </div>
          ) : detail ? (
            <>
              {/* Sub-tabs */}
              <div className="flex gap-1 border-b px-4 py-2" style={{ borderColor: 'var(--hairline)' }}>
                {(
                  [
                    { id: 'overview', label: '概览与指令', icon: <FolderOpen className="h-3.5 w-3.5" /> },
                    { id: 'files', label: `知识文件 (${files.length})`, icon: <FileText className="h-3.5 w-3.5" /> },
                    { id: 'memories', label: `项目记忆 (${memories.length})`, icon: <Brain className="h-3.5 w-3.5" /> },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className="flex h-7.5 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium transition-colors"
                    style={{
                      backgroundColor: tab === t.id ? 'var(--sidebar-active)' : 'transparent',
                      color: tab === t.id ? 'var(--ink)' : 'var(--secondary-ink)',
                    }}
                  >
                    {t.icon}
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-5">
                {tab === 'overview' && (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[12px] font-medium" style={{ color: 'var(--secondary-ink)' }}>
                        项目名称
                      </label>
                      <input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="h-9 w-full rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-focus)]"
                        style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[12px] font-medium" style={{ color: 'var(--secondary-ink)' }}>
                        项目简介
                      </label>
                      <input
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        className="h-9 w-full rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-focus)]"
                        style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[12px] font-medium" style={{ color: 'var(--secondary-ink)' }}>
                        专属系统指令（对该项目内所有对话生效）
                      </label>
                      <textarea
                        rows={6}
                        value={instructions}
                        onChange={(e) => setInstructions(e.target.value)}
                        placeholder="写下项目背景、回答规范、输出格式要求…"
                        className="w-full resize-y rounded-xl border p-3 text-[13px] leading-relaxed outline-none focus:border-[var(--border-focus)]"
                        style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                      />
                    </div>
                    <label className="flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-[13px]" style={{ borderColor: 'var(--hairline)' }}>
                      <span style={{ color: 'var(--ink)' }}>启用项目独立记忆</span>
                      <input
                        type="checkbox"
                        checked={memoryEnabled}
                        onChange={(e) => setMemoryEnabled(e.target.checked)}
                        className="h-4 w-4 accent-[var(--accent)]"
                      />
                    </label>
                    <div className="flex items-center justify-between pt-2">
                      <button
                        type="button"
                        onClick={() => void handleDeleteProject()}
                        className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] hover:bg-[var(--destructive-soft)]"
                        style={{ color: 'var(--destructive)' }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除项目
                      </button>
                      <button
                        type="button"
                        disabled={saving || !name.trim()}
                        onClick={() => void handleSaveOverview()}
                        className="flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-[12.5px] font-medium disabled:opacity-45"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                      >
                        <Save className="h-3.5 w-3.5" />
                        {saving ? '保存中…' : '保存更改'}
                      </button>
                    </div>
                  </div>
                )}

                {tab === 'files' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px]" style={{ color: 'var(--secondary-ink)' }}>
                        项目内所有对话都会自动引用这些背景资料
                      </span>
                      <div className="flex items-center gap-1.5">
                        <label
                          className="flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[12px] hover:bg-[var(--surface-subtle)]"
                          style={{ borderColor: 'var(--hairline)', color: 'var(--ink)' }}
                        >
                          <Upload className="h-3.5 w-3.5" />
                          导入文本
                          <input
                            type="file"
                            hidden
                            accept=".txt,.md,.json,.csv,.py,.js,.ts,.yaml,.yml"
                            onChange={(e) => void handleUploadLocalText(e)}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowAddFile((v) => !v)}
                          className="flex h-7.5 items-center gap-1 rounded-lg px-2.5 text-[12px] font-medium"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          新建笔记
                        </button>
                      </div>
                    </div>

                    {showAddFile && (
                      <form onSubmit={handleAddFile} className="space-y-2 rounded-xl border p-3" style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}>
                        <input
                          value={fileTitle}
                          onChange={(e) => setFileTitle(e.target.value)}
                          placeholder="资料标题（如：接口规范.md）"
                          className="h-8.5 w-full rounded-lg border px-2.5 text-[12.5px] outline-none"
                          style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                        />
                        <textarea
                          rows={4}
                          value={fileContent}
                          onChange={(e) => setFileContent(e.target.value)}
                          placeholder="粘贴文本或 Markdown 内容…"
                          className="w-full resize-y rounded-lg border p-2.5 text-[12.5px] outline-none"
                          style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                        />
                        <div className="flex justify-end gap-1.5">
                          <button type="button" onClick={() => setShowAddFile(false)} className="rounded px-2.5 py-1 text-[12px]" style={{ color: 'var(--secondary-ink)' }}>
                            取消
                          </button>
                          <button type="submit" disabled={!fileTitle.trim() || !fileContent.trim()} className="rounded-md px-3 py-1 text-[12px] font-medium disabled:opacity-40" style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}>
                            保存
                          </button>
                        </div>
                      </form>
                    )}

                    {previewFile && (
                      <div className="rounded-xl border p-3" style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-focus)' }}>
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-[12.5px] font-semibold" style={{ color: 'var(--ink)' }}>
                            {previewFile.title}
                          </span>
                          <button type="button" onClick={() => setPreviewFile(null)} className="p-0.5 opacity-60 hover:opacity-100">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <pre className="m-0 max-h-48 overflow-auto whitespace-pre-wrap font-mono-code text-[11.5px]" style={{ color: 'var(--secondary-ink)' }}>
                          {previewFile.content}
                        </pre>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      {files.length === 0 ? (
                        <div className="py-12 text-center text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                          还没有知识文件
                        </div>
                      ) : (
                        files.map((f) => (
                          <div
                            key={f.id}
                            onClick={() => setPreviewFile(f)}
                            className="flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 transition-colors hover:bg-[var(--surface-subtle)]"
                            style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--bg)' }}
                          >
                            <FileText className="h-4 w-4 shrink-0 opacity-65" />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                                {f.title}
                              </div>
                              <div className="text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
                                {formatBytes(f.size)}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                await xuyuAPI.deleteProjectFile(getAPICtx(), detail.project.id, f.id);
                                if (previewFile?.id === f.id) setPreviewFile(null);
                                await reloadDetail(detail.project.id);
                              }}
                              className="flex h-6.5 w-6.5 items-center justify-center rounded hover:bg-[var(--destructive-soft)]"
                              style={{ color: 'var(--destructive)' }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {tab === 'memories' && (
                  <div className="space-y-3">
                    <form onSubmit={handleAddMemory} className="flex gap-2">
                      <input
                        value={memInput}
                        onChange={(e) => setMemInput(e.target.value)}
                        placeholder="添加一条仅属于此项目的长期记忆…"
                        className="h-9 flex-1 rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-focus)]"
                        style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                      />
                      <button
                        type="submit"
                        disabled={!memInput.trim()}
                        className="h-9 rounded-lg px-3.5 text-[12.5px] font-medium disabled:opacity-40"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                      >
                        添加
                      </button>
                    </form>

                    {memories.length > 0 && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm('确定清空此项目的所有记忆吗？')) return;
                            await xuyuAPI.clearProjectMemories(getAPICtx(), detail.project.id);
                            await reloadDetail(detail.project.id);
                          }}
                          className="text-[11.5px] hover:underline"
                          style={{ color: 'var(--destructive)' }}
                        >
                          清空项目记忆
                        </button>
                      </div>
                    )}

                    <div className="space-y-2">
                      {memories.length === 0 ? (
                        <div className="py-12 text-center text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                          还没有项目记忆
                        </div>
                      ) : (
                        memories.map((m) => (
                          <div
                            key={m.id}
                            className="flex items-start gap-2.5 rounded-xl border px-3 py-2.5"
                            style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--bg)' }}
                          >
                            <span className="flex-1 text-[13px] leading-relaxed" style={{ color: 'var(--ink)' }}>
                              {m.content}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleToggleMemPin(m)}
                              className="p-1 opacity-60 hover:opacity-100"
                              style={{ color: m.pinned ? 'var(--ink)' : 'var(--tertiary-ink)' }}
                            >
                              {m.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await xuyuAPI.deleteProjectMemory(getAPICtx(), detail.project.id, m.id);
                                await reloadDetail(detail.project.id);
                              }}
                              className="p-1 opacity-60 hover:opacity-100"
                              style={{ color: 'var(--destructive)' }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
              点击左上角 + 创建你的第一个项目空间
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
