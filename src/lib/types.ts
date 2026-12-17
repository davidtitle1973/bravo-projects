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
  custom: Record<string, unknown>;
  updated_at: string;
  clients?: Client | null;
}

export interface Financials {
  project_id: string;
  contract_value: number | null;
  budget_cost: number | null;
  actual_cost: number | null;
  invoiced: number | null;
  paid: number | null;
  deposit_due: string | null;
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
  projects?: { name: string } | null;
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
  finance: 'Finance',
  producer: 'Producer',
  member: 'Team member',
  freelancer: 'Freelancer',
};
