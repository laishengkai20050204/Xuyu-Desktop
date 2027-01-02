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
export type ExecutionMode = 'cloud' | 'local';

export interface ModelInfo {
  id: string;
  label: string;
  group: string;
  agent: string;
  default?: boolean;
}

export interface VoiceOption {
  id: string;
  name: string;
  description: string;
}

export interface VoicesResponse {
  enabled: boolean;
  model: string;
  default_voice: string;
  voices: VoiceOption[];
}

export type MediaPlayMode = 'list_loop' | 'sequence' | 'single_loop' | 'shuffle';

export interface MediaTrack {
  id: string;
  title: string;
  artist: string;
  duration: number;
  cover_url: string;
  source: string;
  mime: string;
  stream_path: string;
}

export interface MediaCommand {
  seq: number;
  action:
    | 'play'
    | 'enqueue'
    | 'set_playlist'
    | 'enqueue_batch'
    | 'set_mode'
    | 'play_index'
    | 'remove_track'
    | 'clear_queue'
    | 'pause'
    | 'resume'
    | 'stop'
    | 'next'
    | 'prev'
    | 'volume'
    | 'seek'
    | string;
  track?: MediaTrack;
  tracks?: MediaTrack[];
  volume?: number;
  position?: number;
  play_mode?: MediaPlayMode | string;
  index?: number;
  query?: string;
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

// ==================== SDUI (emit_ui) ====================

export interface SDUIChartPoint {
  x: string;
  y: number;
  group?: string | null;
}

export interface SDUICondition {
  eq?: [JSONValue, JSONValue] | null;
  neq?: [JSONValue, JSONValue] | null;
  truthy?: string | null;
  falsy?: string | null;
}

export interface SDUIAction {
  type: string; // set_state | toggle_state | submit | copy | open_url
  key?: string | null;
  patch?: Record<string, JSONValue> | null;
  summary?: string | null;
  text?: string | null;
  url?: string | null;
}

export interface SDUINode {
  id?: string;
  type: string;
  when?: SDUICondition | null;

  // Layout
  spacing?: string | null; // xs | sm | md | lg
  columns?: number | null;
  surface?: string | null; // card | subtle | none
  wrap?: boolean | null;
  children?: SDUINode[] | null;

  // Display
  title?: string | null;
  text?: string | null;
  label?: string | null;
  value?: string | number | null;
  delta?: string | null;
  detail?: string | null;
  style?: string | null;
  tone?: string | null;
  lines?: number | null;

  // Chart
  kind?: string | null; // line | bar | area
  height?: number | null;
  unit?: string | null;
  series?: SDUIChartPoint[] | null;

  // Interactive
  bind?: string | null;
  options?: string[] | null;
  multi?: boolean | null;
  min?: number | null;
  max?: number | null;
  step?: number | null;
  placeholder?: string | null;
  multiline?: boolean | null;

  // Button
  icon?: string | null;
  action?: SDUIAction | null;
}

// ==================== LiveDoc ====================

export interface LiveDocBlock {
  id: string;
  kind: string; // heading | paragraph | list | quote | code | table | divider
  text: string;
  raw: string;
  level?: number | null;
  lang?: string | null;
}

export interface LiveDocAnnotation {
  id: string;
  block_id: string;
  text: string;
  created_at: number;
}

export interface LiveDocPayload {
  markdown: string;
  blocks: LiveDocBlock[];
  word_count?: number;
  section_count?: number;
  version?: number;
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
  ui?: SDUINode | null;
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

export interface SubagentRecord {
  id: string;
  stepId: string;
  turnIndex: number;
  userMessageId: string;
  turnDate: number;
  title: string;
  role?: string;
  model?: string;
  prompt?: string;
  result?: string;
  running: boolean;
  failed: boolean;
  children: ToolStep[];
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
  execution_mode?: ExecutionMode;
  local_cwd?: string;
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

// ==================== Projects ====================

export interface ProjectSummary {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  instructions?: string;
  pinned?: boolean;
  memory_enabled?: boolean;
  conv_count?: number;
  file_count?: number;
  memory_count?: number;
  conversation_count?: number;
  created_at?: number;
  updated_at?: number;
}

export interface ProjectItem {
  id: string;
  name: string;
  description: string;
  instructions: string;
  icon: string;
  pinned: boolean;
  memory_enabled: boolean;
  created_at: number;
  updated_at: number;
  conv_count: number;
  file_count: number;
  memory_count: number;
}

export interface ProjectKnowledgeFile {
  id: string;
  project_id: string;
  title: string;
  content: string;
  mime: string;
  size: number;
  created_at: number;
  updated_at: number;
}

export interface ProjectMemoryItem {
  id: string;
  project_id: string;
  content: string;
  pinned: boolean;
  source: string;
  created_at: number;
  updated_at: number;
}

export interface ProjectDetailResponse {
  project: ProjectItem;
  files: ProjectKnowledgeFile[];
  memories?: ProjectMemoryItem[];
}

// ==================== Memories ====================

export type MemoryCategory = 'preference' | 'profile' | 'project' | 'rule';

export interface MemoryItem {
  id: string;
  category: MemoryCategory | string;
  content: string;
  pinned: boolean;
  source: string;
  source_conv_id?: string | null;
  created_at?: number | null;
  updated_at?: number | null;
}

export interface MemorySettings {
  enabled: boolean;
  auto_save: boolean;
}

export interface MemoryListResponse {
  data: MemoryItem[];
  settings: MemorySettings;
}

// ==================== Skills ====================

export interface SkillItem {
  name: string;
  description: string;
  aliases: string[];
  source: string; // builtin | global | user
  requires_full: boolean;
  enabled: boolean;
  editable: boolean;
  resources: string[];
}

export interface SkillDetailItem extends SkillItem {
  content: string;
}

// ==================== MCP ====================

export interface MCPOAuthStatus {
  status: string; // authorized | expired | none
  has_refresh_token: boolean;
  expires_at?: number | null;
  authorized_at?: number | null;
  client_id: string;
  scope: string;
  has_client_secret: boolean;
}

export interface MCPServerItem {
  id: string;
  name: string;
  transport: string; // http | sse | stdio
  url: string;
  headers: Record<string, string>;
  command: string;
  args: string[];
  env: Record<string, string>;
  enabled: boolean;
  allowed: boolean;
  oauth?: MCPOAuthStatus | null;
}

export interface MCPToolSummary {
  name: string;
  description: string;
}

export interface MCPTestResult {
  ok: boolean;
  elapsed_ms: number;
  tool_count: number;
  tools: MCPToolSummary[];
}

export interface MCPImportResult {
  imported: string[];
  skipped: string[];
  data: MCPServerItem[];
}

// ==================== Schedules ====================

export interface ScheduledTaskItem {
  id: string;
  name: string;
  prompt: string;
  schedule_kind: string; // daily | interval | once
  time_spec: string;
  model: string;
  enabled: boolean;
  last_run_at?: number | null;
  next_run_at?: number | null;
  last_conv_id: string;
  last_status?: string | null;
}

export interface ScheduleRunItem {
  id: string;
  schedule_id: string;
  conv_id: string;
  conv_title: string;
  run_id: string;
  trigger_type: string;
  status: string;
  error: string;
  created_at?: number | null;
  finished_at?: number | null;
}

// ==================== Cloud Browser ====================

export interface BrowserTabItem {
  id: string;
  title: string;
  url: string;
}

export interface BrowserStateDTO {
  available: boolean;
  error?: string | null;
  tabs?: BrowserTabItem[] | null;
  active_tab_id?: string | null;
  url?: string | null;
  title?: string | null;
  width?: number | null;
  height?: number | null;
  seq?: number | null;
}

export type BrowserFrameResult =
  | {
      notModified: true;
      url: string | null;
      title: string | null;
      tabId: string | null;
      seq: number;
      width: number;
      height: number;
    }
  | {
      notModified: false;
      bytes: Uint8Array;
      contentType: string;
      url: string | null;
      title: string | null;
      tabId: string | null;
      seq: number;
      width: number;
      height: number;
    };

// ==================== Usage ====================

export interface UsageBucket {
  cost_usd: number;
  calls: number;
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
}

export interface UsageModelItem {
  model: string;
  cost_usd: number;
  calls: number;
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
}

export interface UsageSourceItem {
  source: string;
  label: string;
  cost_usd: number;
  calls: number;
  input_tokens: number;
  output_tokens: number;
}

export interface UsageDailyItem {
  date: string;
  cost_usd: number;
  calls: number;
}

export interface UsageRecentItem {
  id: string;
  source: string;
  source_label: string;
  model: string;
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  estimated: boolean;
  conv_id: string;
  created_at: number;
}

export interface WeeklyQuota {
  limit_usd: number;
  used_usd: number;
  remaining_usd: number;
  used_ratio: number;
  enforced: boolean;
  exceeded: boolean;
  week_start: number;
  reset_at: number;
  calls: number;
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
}

export interface UsageSummaryResponse {
  usd_to_cny: number;
  pricing_group?: string | null;
  weekly_quota?: WeeklyQuota | null;
  today: UsageBucket;
  last_7d: UsageBucket;
  last_30d: UsageBucket;
  all_time: UsageBucket;
  by_model: UsageModelItem[];
  by_source: UsageSourceItem[];
  daily: UsageDailyItem[];
  recent: UsageRecentItem[];
}

// ==================== Notifications ====================

export interface NotificationSettings {
  bark_enabled: boolean;
  bark_url: string;
  bark_group: string;
  bark_min_seconds: number;
}

// ==================== UI State Types ====================

export interface PendingUpload {
  id: string;
  filename: string;
  size: number;
  isImage: boolean;
  previewUrl?: string;
  status: 'uploading' | 'ready' | 'failed';
  file?: FileAttachment;
  error?: string;
  progress?: number;
  loadedBytes?: number;
  speedBps?: number;
}

export interface ActiveDownload {
  id: string;
  filename: string;
  loaded: number;
  total: number;
  progress: number;
  speedBps: number;
}

export interface PendingLocalRef {
  id: string;
  path: string;
  name: string;
  size: number;
  isDir: boolean;
  mime: string;
}

export type RightPanelTab = 'preview' | 'workspace' | 'sidechat' | 'subagents';

export type MainView = 'chat' | 'browser';

export type SettingsTab =
  | 'account'
  | 'appearance'
  | 'artifacts'
  | 'memories'
  | 'skills'
  | 'mcp'
  | 'schedules'
  | 'usage'
  | 'notifications';

export type PreviewTarget =
  | { type: 'artifact-file'; file: FileAttachment }
  | { type: 'artifact-card'; card: ArtifactCard }
  | { type: 'workspace-file'; convId: string; item: WorkspaceFileItem }
  | { type: 'local-file'; path: string; defaultCwd?: string; title?: string };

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
