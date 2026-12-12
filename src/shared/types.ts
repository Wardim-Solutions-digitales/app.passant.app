/** JSON shapes exchanged between the Worker API and the dashboard. */

export interface SiteInfo {
  id: number;
  domain: string;
  timezone: string;
}

export interface Me {
  /** True until the first-run wizard has created the owner. */
  needsSetup: boolean;
  user: { email: string } | null;
  sites: SiteInfo[];
}

export interface SetupInput {
  email: string;
  password: string;
  domain: string;
  timezone: string;
}
