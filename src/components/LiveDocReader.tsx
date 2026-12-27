import React, { useMemo, useState } from 'react';
import {
  Check,
  Download,
  MessageSquarePlus,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { saveBytesToDisk } from '../api/fileCache';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import type { ArtifactCard, JSONValue, LiveDocAnnotation, LiveDocBlock } from '../types/xuyu';
import { MarkdownRenderer } from './MarkdownRenderer';

interface LiveDocReaderProps {
  card: ArtifactCard;
}

function getEdits(state?: Record<string, JSONValue> | null): Record<string, string> {
  const raw = state?.edits;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

function getAnnotations(state?: Record<string, JSONValue> | null): LiveDocAnnotation[] {
  const raw = state?.annotations;
  if (!Array.isArray(raw)) return [];
  const out: LiveDocAnnotation[] = [];
  for (const item of raw) {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, JSONValue>;
      if (typeof rec.id === 'string' && typeof rec.block_id === 'string' && typeof rec.text === 'string') {
        out.push({
          id: rec.id,
          block_id: rec.block_id,
          text: rec.text,
          created_at: typeof rec.created_at === 'number' ? rec.created_at : Date.now() / 1000,
        });
      }
    }
  }
  return out;
}

export const LiveDocReader: React.FC<LiveDocReaderProps> = ({ card }) => {
  const baseURL = useSettingsStore((s) => s.baseURL);
  const token = useSettingsStore((s) => s.token);
  const syncArtifactState = useChatStore((s) => s.syncArtifactState);
  const submitArtifact = useChatStore((s) => s.submitArtifact);
  const showToast = useChatStore((s) => s.showToast);

  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [annotatingBlockId, setAnnotatingBlockId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [exporting, setExporting] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const edits = useMemo(() => getEdits(card.state), [card.state]);
  const annotations = useMemo(() => getAnnotations(card.state), [card.state]);
  const blocks: LiveDocBlock[] = card.doc?.blocks || [];

  const editCount = Object.keys(edits).length;
  const noteCount = annotations.length;
  const hasChanges = editCount > 0 || noteCount > 0;

  const commitBlockEdit = (block: LiveDocBlock) => {
    const trimmed = editDraft.trim();
    const nextEdits = { ...edits };
    if (!trimmed || trimmed === (block.raw || block.text).trim()) {
      delete nextEdits[block.id];
    } else {
      nextEdits[block.id] = trimmed;
    }
    syncArtifactState(card.id, {
      ...(card.state || {}),
      edits: nextEdits,
      annotations: annotations as unknown as JSONValue,
    });
    setEditingBlockId(null);
  };

  const revertBlockEdit = (blockId: string) => {
    const nextEdits = { ...edits };
    delete nextEdits[blockId];
    syncArtifactState(card.id, {
      ...(card.state || {}),
      edits: nextEdits,
      annotations: annotations as unknown as JSONValue,
    });
  };

  const addAnnotation = (blockId: string) => {
    const txt = noteDraft.trim();
    if (!txt) return;
    const nextAnn: LiveDocAnnotation[] = [
      ...annotations,
      {
        id: `a_${Date.now().toString(36)}`,
        block_id: blockId,
        text: txt,
        created_at: Date.now() / 1000,
      },
    ];
    syncArtifactState(card.id, {
      ...(card.state || {}),
      edits,
      annotations: nextAnn as unknown as JSONValue,
    });
    setNoteDraft('');
    setAnnotatingBlockId(null);
  };

  const deleteAnnotation = (annId: string) => {
    const nextAnn = annotations.filter((a) => a.id !== annId);
    syncArtifactState(card.id, {
      ...(card.state || {}),
      edits,
      annotations: nextAnn as unknown as JSONValue,
    });
  };

  const handleExport = async (fmt: 'docx' | 'pdf' | 'md') => {
    setExporting(fmt);
    try {
      const { bytes, filename, contentType } = await xuyuAPI.exportLiveDoc(
        { baseURL, token },
        card.id,
        fmt,
      );
      const saved = await saveBytesToDisk(bytes, filename, contentType);
      if (saved) showToast(`已导出 ${filename}`, 'success');
    } catch (e) {
      showToast((e as Error).message, 'error');
    } finally {
      setExporting(null);
    }
  };

  const handleSubmitRevision = async () => {
    if (!hasChanges) return;
    setSubmitting(true);
    try {
      const lines: string[] = [`[活文档修订请求 · ${card.title}]`];
      if (editCount > 0) {
        lines.push(`已轻编辑 ${editCount} 个段落块：`);
        for (const [bid, content] of Object.entries(edits)) {
          lines.push(`- (${bid}) ${content.slice(0, 140)}${content.length > 140 ? '…' : ''}`);
        }
      }
      if (noteCount > 0) {
        lines.push(`新增批注 ${noteCount} 条：`);
        for (const ann of annotations) {
          lines.push(`- (${ann.block_id}) ${ann.text}`);
        }
      }
      lines.push('请结合上述修改与批注，使用 emit_doc 原地修订这篇活文档（保留 artifact_id）。');
      await submitArtifact(
        card.id,
        {
          ...(card.state || {}),
          edits,
          annotations: annotations as unknown as JSONValue,
        },
        lines.join('\n'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      {/* Header Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
        style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--surface-subtle)' }}
      >
        <div className="min-w-0">
          <div className="truncate text-[13.5px] font-semibold" style={{ color: 'var(--ink)' }}>
            {card.title}
          </div>
          <div className="text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
            约 {card.doc?.word_count || (card.doc?.markdown || '').length} 字 · {blocks.length} 段
            {editCount > 0 ? ` · 已改 ${editCount}` : ''}
            {noteCount > 0 ? ` · 批注 ${noteCount}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {(['md', 'pdf', 'docx'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              disabled={exporting !== null}
              onClick={() => void handleExport(fmt)}
              className="flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors hover:bg-[var(--surface)] disabled:opacity-50"
              style={{
                borderColor: 'var(--hairline)',
                backgroundColor: fmt === 'docx' ? 'var(--accent)' : 'transparent',
                color: fmt === 'docx' ? 'var(--on-accent)' : 'var(--secondary-ink)',
              }}
            >
              <Download className="h-3 w-3" />
              {exporting === fmt ? '导出中' : fmt === 'docx' ? 'Word' : fmt.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {/* Blocks Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-3">
        {blocks.length === 0 ? (
          <MarkdownRenderer content={card.doc?.markdown || ''} />
        ) : (
          blocks.map((block) => {
            const isEdited = block.id in edits;
            const effectiveMd = isEdited ? edits[block.id] : block.raw || block.text;
            const blockNotes = annotations.filter((a) => a.block_id === block.id);
            const isEditing = editingBlockId === block.id;
            const isAnnotating = annotatingBlockId === block.id;

            return (
              <div
                key={block.id}
                className="group relative rounded-xl border border-transparent px-2.5 py-2 transition-colors hover:border-[var(--hairline)] hover:bg-[var(--surface-subtle)]/40"
                style={{
                  borderColor: isEdited ? 'var(--border-focus)' : undefined,
                }}
              >
                {/* Block Hover Actions */}
                {!isEditing && (
                  <div className="absolute top-1.5 right-1.5 z-10 hidden items-center gap-0.5 rounded-lg border p-0.5 group-hover:flex"
                    style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--hairline)' }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBlockId(block.id);
                        setEditDraft(effectiveMd);
                      }}
                      title="轻编辑此段"
                      className="flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--surface-subtle)]"
                      style={{ color: 'var(--secondary-ink)' }}
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAnnotatingBlockId(isAnnotating ? null : block.id);
                        setNoteDraft('');
                      }}
                      title="添加批注"
                      className="flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--surface-subtle)]"
                      style={{ color: 'var(--secondary-ink)' }}
                    >
                      <MessageSquarePlus className="h-3 w-3" />
                    </button>
                    {isEdited && (
                      <button
                        type="button"
                        onClick={() => revertBlockEdit(block.id)}
                        title="还原此段"
                        className="flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--surface-subtle)]"
                        style={{ color: 'var(--warning)' }}
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )}

                {isEditing ? (
                  <div className="space-y-2">
                    <textarea
                      autoFocus
                      rows={Math.min(10, Math.max(3, editDraft.split('\n').length + 1))}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      className="w-full resize-y rounded-lg border p-2.5 font-mono-code text-[12.5px] leading-relaxed outline-none focus:border-[var(--border-focus)]"
                      style={{
                        backgroundColor: 'var(--surface)',
                        color: 'var(--ink)',
                        borderColor: 'var(--border-focus)',
                      }}
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingBlockId(null)}
                        className="flex items-center gap-1 rounded-md border px-2 py-1 text-[11.5px]"
                        style={{ borderColor: 'var(--hairline)', color: 'var(--secondary-ink)' }}
                      >
                        <X className="h-3 w-3" />
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => commitBlockEdit(block)}
                        className="flex items-center gap-1 rounded-md px-2.5 py-1 text-[11.5px] font-medium"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                      >
                        <Check className="h-3 w-3" />
                        保存段落
                      </button>
                    </div>
                  </div>
                ) : (
                  <MarkdownRenderer content={effectiveMd} />
                )}

                {isEdited && !isEditing && (
                  <div className="mt-1 text-[10.5px]" style={{ color: 'var(--warning)' }}>
                    已修改（待同步修订）
                  </div>
                )}

                {/* Existing Annotations */}
                {blockNotes.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {blockNotes.map((ann) => (
                      <div
                        key={ann.id}
                        className="flex items-start gap-2 rounded-lg border-l-2 px-2.5 py-1.5 text-[12px]"
                        style={{
                          backgroundColor: 'var(--warning-soft)',
                          borderColor: 'var(--warning)',
                          color: 'var(--ink)',
                        }}
                      >
                        <span className="flex-1 whitespace-pre-wrap">{ann.text}</span>
                        <button
                          type="button"
                          onClick={() => deleteAnnotation(ann.id)}
                          className="shrink-0 opacity-50 hover:opacity-100"
                          style={{ color: 'var(--destructive)' }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Add Annotation Input */}
                {isAnnotating && (
                  <div className="mt-2 flex items-center gap-1.5">
                    <input
                      autoFocus
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') addAnnotation(block.id);
                        if (e.key === 'Escape') setAnnotatingBlockId(null);
                      }}
                      placeholder="输入对此段的批注或修改意见…"
                      className="h-8 flex-1 rounded-lg border px-2.5 text-[12px] outline-none focus:border-[var(--border-focus)]"
                      style={{
                        backgroundColor: 'var(--surface)',
                        color: 'var(--ink)',
                        borderColor: 'var(--hairline)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => addAnnotation(block.id)}
                      className="h-8 rounded-lg px-2.5 text-[12px] font-medium"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                    >
                      添加
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer Submit Bar */}
      {hasChanges && (
        <div
          className="flex items-center justify-between gap-2 border-t px-4 py-2.5"
          style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--sidebar)' }}
        >
          <span className="text-[12px]" style={{ color: 'var(--secondary-ink)' }}>
            {editCount} 处编辑 · {noteCount} 条批注
          </span>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmitRevision()}
            className="flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium transition-opacity disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? '正在提交…' : '提交批注并让 AI 修订'}
          </button>
        </div>
      )}
    </div>
  );
};
