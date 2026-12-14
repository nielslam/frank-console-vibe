import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { FrankApi, consoleBase, permittedLinks } from './frank-api';
import { routes } from './app.routes';

describe('Frank!Console shell', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter(routes)],
    }),
  );

  it('renders the keyboard skip link and Frank identity', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('.skip-link')?.textContent).toContain('Skip to content');
    expect(root.querySelector('[role="status"]')?.textContent).toContain('Frank!Console');
  });

  it('preserves a deployment context and uses separate security and discovery requests', () => {
    expect(consoleBase('/portal/iaf/gui/')).toBe('/portal/iaf/gui/');
    const api = TestBed.inject(FrankApi);
    const http = TestBed.inject(HttpTestingController);
    api.shell().subscribe();
    http.expectOne(api.apiRoot + 'server/info').flush({});
    http.expectOne(api.apiRoot + 'securityitems').flush({ securityRoles: [] });
    http.expectOne(api.apiRoot + '?allowedRoles=true').flush({ links: [] });
    http.verify();
  });

  it('uses the explicit roles in server discovery for visibility', () => {
    const links = permittedLinks(
      { securityRoles: [{ name: 'IbisObserver', allowed: true }] },
      {
        links: [
          { name: 'public' },
          { name: 'read', roles: ['IbisObserver'] },
          { name: 'admin', roles: ['IbisAdmin'] },
        ],
      },
    );
    expect([...links]).toEqual(['public', 'read']);
  });
});
