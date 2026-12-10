import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { forkJoin } from 'rxjs';

export interface ServerInfo {
  framework: { name: string; version: string };
  instance: { name: string; version: string };
  userName: string;
  'dtap.stage': string;
}

export interface SecurityItems {
  securityRoles: Array<{ name: string; allowed: boolean }>;
}

export interface Discovery {
  links: Array<{ name: string; roles?: string[] }>;
}

export function consoleBase(pathname: string): string {
  const match = /^(.*)\/iaf\/gui(?:\/|$)/.exec(pathname);
  return (match?.[1] ?? '') + '/iaf/gui/';
}

export function permittedLinks(items: SecurityItems, discovery: Discovery): Set<string> {
  const roles = new Set(
    items.securityRoles.filter((role) => role.allowed).map((role) => role.name),
  );
  return new Set(
    discovery.links
      .filter((link) => link.roles === undefined || link.roles.some((role) => roles.has(role)))
      .map((link) => link.name),
  );
}

@Injectable({ providedIn: 'root' })
export class FrankApi {
  private readonly http = inject(HttpClient);
  readonly permissions = signal<Set<string>>(new Set());
  readonly consoleBase = consoleBase(window.location.pathname);
  readonly apiRoot = this.consoleBase.replace(/gui\/$/, 'api/');

  shell() {
    return forkJoin({
      info: this.http.get<ServerInfo>(this.apiRoot + 'server/info'),
      security: this.http.get<SecurityItems>(this.apiRoot + 'securityitems'),
      links: this.http.get<Discovery>(this.apiRoot, { params: { allowedRoles: true } }),
    });
  }

  logout() {
    return this.http.get(this.apiRoot + 'logout', { responseType: 'text' });
  }
}
