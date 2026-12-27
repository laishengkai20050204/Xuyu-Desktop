import type { Conversation, MessageStats } from '../types/xuyu';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

export function formatStatsSummary(stats?: MessageStats | null): string | null {
  if (!stats) return null;
  const parts: string[] = [];
  if (stats.duration_ms && stats.duration_ms > 0) {
    parts.push(`${(stats.duration_ms / 1000).toFixed(1)}s`);
  }
  if (stats.turns && stats.turns > 0) {
    parts.push(`${stats.turns} 轮`);
  }
  if (stats.cost_usd && stats.cost_usd > 0.00001) {
    const prefix = stats.cost_estimated ? '≈$' : '$';
    const c = stats.cost_usd;
    parts.push(c < 0.01 ? `${prefix}${c.toFixed(4)}` : c < 1 ? `${prefix}${c.toFixed(3)}` : `${prefix}${c.toFixed(2)}`);
  }
  return parts.length ? parts.join(' · ') : null;
}

export function formatRelativeTime(ts: number): string {
  const now = Date.now() / 1000;
  const diff = Math.max(0, now - ts);
  if (diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  const d = new Date(ts * 1000);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${mm}/${dd}`;
}

export interface ConversationGroup {
  label: string;
  items: Conversation[];
}

export function groupConversations(convs: Conversation[]): ConversationGroup[] {
  const pinned: Conversation[] = [];
  const today: Conversation[] = [];
  const yesterday: Conversation[] = [];
  const week: Conversation[] = [];
  const earlier: Conversation[] = [];

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000;
  const startOfYesterday = startOfToday - 86400;
  const startOfWeek = startOfToday - 6 * 86400;

  const sorted = [...convs].sort((a, b) => b.updated_at - a.updated_at);
  for (const c of sorted) {
    if (c.pinned) {
      pinned.push(c);
    } else if (c.updated_at >= startOfToday) {
      today.push(c);
    } else if (c.updated_at >= startOfYesterday) {
      yesterday.push(c);
    } else if (c.updated_at >= startOfWeek) {
      week.push(c);
    } else {
      earlier.push(c);
    }
  }

  const out: ConversationGroup[] = [];
  if (pinned.length) out.push({ label: '置顶', items: pinned });
  if (today.length) out.push({ label: '今天', items: today });
  if (yesterday.length) out.push({ label: '昨天', items: yesterday });
  if (week.length) out.push({ label: '近 7 天', items: week });
  if (earlier.length) out.push({ label: '更早', items: earlier });
  return out;
}

/**
 * Normalize \[...\] and \(...\) LaTeX delimiters to $$...$$ and $...$ outside code blocks
 * so remark-math renders backend math expressions cleanly.
 */
export function normalizeMathDelimiters(md: string): string {
  if (!md || (!md.includes('\\[') && !md.includes('\\('))) return md;
  const lines = md.split('\n');
  let inFence = false;
  const out: string[] = [];
  for (const line of lines) {
    if (/^\s*```/.test(line) || /^\s*~~~/.test(line)) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    // Split by inline code spans so we don't touch backticks
    const parts = line.split(/(`[^`]*`)/g);
    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 1) continue;
      parts[i] = parts[i]
        .replace(/\\\[([\s\S]*?)\\\]/g, (_, expr: string) => `$$${expr}$$`)
        .replace(/\\\(([\s\S]*?)\\\)/g, (_, expr: string) => `$${expr}$`);
    }
    out.push(parts.join(''));
  }
  return out
    .join('\n')
    .replace(/\\\[([\s\S]+?)\\\]/g, (match, expr: string, offset: number, whole: string) => {
      // Handle multi-line display math blocks safely
      const before = whole.slice(0, offset);
      const fences = (before.match(/```/g) || []).length;
      if (fences % 2 === 1) return match;
      return `\n$$\n${expr.trim()}\n$$\n`;
    });
}
