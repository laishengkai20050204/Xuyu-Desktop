export type JSONPrimitive = string | number | boolean | null;
export type JSONValue = JSONPrimitive | JSONValue[] | { [key: string]: JSONValue };

export interface UserProfile {
  id: string;
  username?: string | null;
  name: string;
  role: string; // admin | member
  tools_mode: string; // full | safe
  has_password?: boolean | null;
}

export type ThinkingEffort = 'low' | 'medium' | 'high';
export type AppearanceMode = 'system' | 'light' | 'dark';

export interface ModelInfo {
  id: string;
  label: string;
  group: string;
  agent: string;
  default?: boolean;
}

export interface FileMeta {
  width?: number;
  height?: number;
  title?: string;
  height_hint?: number;
}

export interface FileAttachment {
  id: string;
  kind: string; // image | svg | html | pdf | audio | video | file
  title?: string | null;
  name: string;
  mime: string;
  size: number;
  url: string;
  meta?: FileMeta | null;
  scope?: string | null; // session | account
  mode?: string | null; // static | synced | prompt
  status?: string | null; // open | submitted
  state?: Record<string, JSONValue> | null;
  state_rev?: number | null;
  content_rev?: number | null;
  description?: string | null;
  submit_label?: string | null;
}

export interface FormField {
  id: string;
  type: string; // single_choice | multi_choice | text | toggle | slider
  label: string;
  options?: string[] | null;
  allow_custom?: boolean | null;
  placeholder?: string | null;
  min?: number | null;
  max?: number | null;
  step?: number | null;
  unit?: string | null;
  default?: JSONValue | null;
  required?: boolean | null;
}

export interface CardItem {
  label: string;
  value?: string | null;
  detail?: string | null;
  tone?: string | null;
  checked?: boolean | null;
}

export interface LiveDocBlock {
  id: string;
  kind: string; // heading | paragraph | list | quote | code | table | divider
  text: string;
  raw: string;
  level?: number | null;
  lang?: string | null;
}

export interface LiveDocPayload {
  markdown: string;
  blocks: LiveDocBlock[];
  word_count?: number;
  section_count?: number;
}

export interface ArtifactCard {
  id: string;
  type: string; // sdui | doc | form | metrics | key_value | checklist
  scope?: string | null;
  mode?: string | null;
  status?: string | null;
  title: string;
  description?: string | null;
  submit_label?: string | null;
  items?: CardItem[];
  fields?: FormField[] | null;
  ui?: Record<string, JSONValue> | null;
  doc?: LiveDocPayload | null;
  state?: Record<string, JSONValue> | null;
  state_rev?: number | null;
  content_rev?: number | null;
}

export interface AccountArtifact {
  id: string;
  scope: string;
  kind: string;
  mode: string;
  title: string;
  description: string;
  icon: string;
  status: string;
  state: Record<string, JSONValue>;
  state_rev: number;
  content_rev: number;
  conv_id: string;
  created_at: number;
  updated_at: number;
  file?: FileAttachment | null;
  card?: ArtifactCard | null;
}

export interface TraceItem {
  id: string;
  kind: string; // thinking | step | note
  text?: string | null;
  name?: string | null;
  detail?: string | null;
  input?: string | null;
  sub?: boolean | null;
  parent_id?: string | null;
  result?: string | null;
  failed?: boolean | null;
  running?: boolean | null;
}

export interface ToolStep {
  id: string;
  name: string;
  detail: string;
  input: string;
  sub?: boolean;
  parent_id?: string | null;
  result?: string | null;
  failed?: boolean;
  running?: boolean;
}

export interface MessageStats {
  duration_ms?: number | null;
  turns?: number | null;
  cost_usd?: number | null;
  model?: string | null;
  input_tokens?: number | null;
  cached_input_tokens?: number | null;
  output_tokens?: number | null;
  reasoning_tokens?: number | null;
  cost_estimated?: boolean | null;
}

export interface RunProgress {
  label: string;
  step_count: number;
  elapsed_ms: number;
}

export interface ChatMessage {
  id: string;
  clientID?: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  status: string;
  model?: string | null;
  run_id?: string | null;
  created_at: number;
  attachments: FileAttachment[];
  artifacts: FileAttachment[];
  cards: ArtifactCard[];
  steps: ToolStep[];
  trace: TraceItem[];
  thinking: string;
  stats?: MessageStats | null;
  error?: string | null;
  progress?: RunProgress | null;
}

export interface Conversation {
  id: string;
  title: string;
  model?: string | null;
  updated_at: number;
  running: boolean;
  pinned: boolean;
  project_id?: string | null;
  preview: string;
  messages?: ChatMessage[];
  loaded?: boolean;
}

export interface SearchHitItem {
  message_id: string;
  ord: number;
  role: string;
  snippet: string;
  created_at: number;
}

export interface ConversationSearchResult {
  conv_id: string;
  title: string;
  updated_at: number;
  pinned: boolean;
  title_hit: boolean;
  hits: SearchHitItem[];
}

export interface WorkspaceFileItem {
  path: string;
  name: string;
  folder: string; // outbox | scratch | inbox
  size: number;
  mime: string;
  kind: string;
  modified_at: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  instructions?: string;
  conversation_count?: number;
  updated_at?: number;
}

export interface PendingUpload {
  id: string;
  filename: string;
  size: number;
  isImage: boolean;
  previewUrl?: string;
  status: 'uploading' | 'ready' | 'failed';
  file?: FileAttachment;
  error?: string;
}

export type RightPanelTab = 'preview' | 'workspace' | 'sidechat';

export type PreviewTarget =
  | { type: 'artifact-file'; file: FileAttachment }
  | { type: 'artifact-card'; card: ArtifactCard }
  | { type: 'workspace-file'; convId: string; item: WorkspaceFileItem };

export function userDisplayName(user: UserProfile | null): string {
  if (!user) return '未登录';
  const t = (user.name || '').trim();
  return t || user.username || user.id;
}

export function userAvatarLetter(user: UserProfile | null): string {
  const s = userDisplayName(user);
  return s.slice(0, 1).toUpperCase() || '絮';
}

export function userBadgeText(user: UserProfile | null): string {
  if (!user) return '';
  if (user.role === 'admin') {
    return user.tools_mode === 'full' ? '管理员 · 完整权限' : '管理员 · 安全模式';
  }
  return user.tools_mode === 'full' ? '完整权限' : '安全工作区';
}

export function isSVGFile(file: FileAttachment): boolean {
  return file.kind === 'svg' || file.name.toLowerCase().endsWith('.svg');
}

export function isImageFile(file: FileAttachment): boolean {
  return file.kind === 'image' && !isSVGFile(file);
}

export function isHTMLFile(file: FileAttachment): boolean {
  return file.kind === 'html' || /\.html?$/i.test(file.name);
}

export function isInteractiveHTML(file: FileAttachment): boolean {
  return isHTMLFile(file) && (file.mode === 'synced' || file.mode === 'prompt' || !file.mode);
}

export function displayFileTitle(file: FileAttachment): string {
  const t = (file.title || '').trim();
  return t || file.name;
}

export function effectiveTrace(msg: ChatMessage): TraceItem[] {
  if (msg.trace && msg.trace.length > 0) return msg.trace;
  const out: TraceItem[] = [];
  const t = (msg.thinking || '').trim();
  if (t) {
    out.push({ id: 'k_fallback', kind: 'thinking', text: t });
  }
  for (const s of msg.steps || []) {
    out.push({
      id: s.id,
      kind: 'step',
      name: s.name,
      detail: s.detail,
      input: s.input,
      sub: s.sub,
      parent_id: s.parent_id,
      result: s.result,
      failed: s.failed,
      running: s.running,
    });
  }
  return out;
}
