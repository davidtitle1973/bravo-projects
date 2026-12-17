export type Role = 'admin' | 'finance' | 'producer' | 'member' | 'freelancer';
export type ProjectStatus = 'booked' | 'in_production' | 'install' | 'live' | 'wrap' | 'complete' | 'on_hold';
export type TaskStatus = 'todo' | 'doing' | 'blocked' | 'done';

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: Role;
  active: boolean;
  notify_email?: boolean;
  notify_slack?: boolean;
  slack_user_id?: string | null;
}

export interface Client {
  id: string;
  name: string;
}

export interface Project {
  id: string;
  name: string;
  client_id: string | null;
  agency_partner: string | null;
  status: ProjectStatus;
  producer_id: string | null;
  venue: string | null;
  city: string | null;
  start_date: string | null;
  load_in_date: string | null;
  show_start: string | null;
  show_end: string | null;
  strike_date: string | null;
  drive_folder_url: string | null;
  hubspot_deal_id: string | null;
  summary: string | null;
  overview: string | null;
  custom: Record<string, unknown>;
  updated_at: string;
  clients?: Client | null;
}

export interface Task {
  id: string;
  project_id: string;
  parent_id: string | null;
  title: string;
  notes: string | null;
  assignee_id: string | null;
  due_date: string | null;
  status: TaskStatus;
  priority: number;
  sort_order: number;
  completed_at: string | null;
  created_by?: string | null;
  projects?: { name: string } | null;
}

export interface Comment {
  id: string;
  project_id: string;
  task_id: string | null;
  author_id: string;
  body: string;
  mentions: string[];
  created_at: string;
  edited_at: string | null;
}

export interface Attachment {
  id: string;
  project_id: string;
  task_id: string | null;
  path: string;
  name: string;
  size_bytes: number | null;
  mime_type: string | null;
  uploaded_by: string;
  created_at: string;
}

export interface SavedView {
  id: string;
  user_id: string;
  page: 'projects' | 'schedule' | 'tasks';
  name: string;
  config: Record<string, unknown>;
  shared: boolean;
  sort_order: number;
  created_at: string;
}

export interface Notification {
  id: string;
  user_id: string;
  kind: 'mention' | 'assigned' | 'due_soon' | 'overdue' | 'update_on_my_task' | 'status';
  project_id: string | null;
  task_id: string | null;
  comment_id: string | null;
  actor_id: string | null;
  title: string;
  body: string | null;
  read_at: string | null;
  created_at: string;
}

export interface Activity {
  id: number;
  table_name: string;
  row_id: string;
  action: string;
  changes: Record<string, unknown> | null;
  actor_id: string | null;
  at: string;
}

export const STATUS_LABEL: Record<ProjectStatus, string> = {
  booked: 'Booked',
  in_production: 'In production',
  install: 'Install',
  live: 'Live',
  wrap: 'Wrap',
  complete: 'Complete',
  on_hold: 'On hold',
};

export const STATUS_ORDER: ProjectStatus[] = ['live', 'install', 'in_production', 'booked', 'wrap', 'on_hold', 'complete'];

export const ROLE_LABEL: Record<Role, string> = {
  admin: 'Admin',
  finance: 'Finance (retired)',
  producer: 'Producer',
  member: 'Team member',
  freelancer: 'Freelancer',
};
