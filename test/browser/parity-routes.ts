// Pariteitsmatrix (#13): hashroutes van docs/console-parity.md met synthetische testdata.
// Dezelfde hash opent de upstream-console (/iaf/gui-upstream/) en de nieuwe console (/iaf/gui/).
export interface ParityRoute {
  /** Matrixregel (eerste kolom van docs/console-parity.md). */
  row: string;
  hash: string;
}

const logs = encodeURIComponent('/usr/local/tomcat/logs/parity');
const store = 'MessagesDemo/adapters/InvoiceProcessor/receivers/InvoiceQueue';

export const parityRoutes: ParityRoute[] = [
  { row: '/status', hash: 'status?configuration=PaymentsDemo&adapter=PaymentEcho' },
  { row: 'statistics', hash: 'PaymentsDemo/adapter/PaymentEcho/statistics' },
  { row: 'stores/:processState', hash: `${store}/stores/Error` },
  { row: 'stores/…/messages/:messageId', hash: `${store}/stores/Error/messages/1` },
  { row: '/configurations', hash: 'configurations?name=PaymentsDemo' },
  { row: '/configurations/manage', hash: 'configurations/manage' },
  { row: '/configurations/upload', hash: 'configurations/upload' },
  { row: '/configurations/manage/:name', hash: 'configurations/manage/ParityUpload' },
  { row: '/logging', hash: 'logging' },
  { row: '/logging/:directory', hash: `logging/${logs}` },
  { row: '/logging/:directory/:file', hash: `logging/${logs}/parity-demo.log` },
  { row: '/logging/settings', hash: 'logging/settings' },
  { row: '/logging/settings/add', hash: 'logging/settings/add' },
  { row: '/jms/browse-queue', hash: 'jms/browse-queue' },
  { row: '/jms/send-message', hash: 'jms/send-message' },
  { row: '/test-pipeline', hash: 'test-pipeline' },
  { row: '/test-service-listener', hash: 'test-service-listener' },
  { row: '/webservices', hash: 'webservices' },
  { row: '/scheduler', hash: 'scheduler' },
  { row: '/scheduler/new', hash: 'scheduler/new' },
  {
    row: '/scheduler/edit/:group/:name',
    hash: 'scheduler/edit/SchedulerDemo/Parity%20hourly%20ping',
  },
  { row: '/environment-variables', hash: 'environment-variables' },
  { row: '/jdbc/execute-query', hash: 'jdbc/execute-query' },
  { row: '/jdbc/browse-tables', hash: 'jdbc/browse-tables' },
  { row: '/security-items', hash: 'security-items' },
  { row: '/connections', hash: 'connections' },
  { row: '/inlinestores/overview', hash: 'inlinestores/overview' },
  { row: '/monitors', hash: 'monitors?configuration=SchedulerDemo' },
  { row: '/monitors/new', hash: 'monitors/new?configuration=SchedulerDemo' },
  {
    row: '/monitors/:monitor/triggers/new',
    hash: 'monitors/Parity%20receiver%20shutdown/triggers/new?configuration=SchedulerDemo',
  },
  {
    row: '/monitors/:monitor/triggers/:trigger',
    hash: 'monitors/Parity%20receiver%20shutdown/triggers/0?configuration=SchedulerDemo',
  },
  { row: '/ibisstore-summary', hash: 'ibisstore-summary' },
  { row: '/liquibase', hash: 'liquibase' },
  { row: '/testing/larva', hash: 'testing/larva' },
  { row: '/testing/ladybug', hash: 'testing/ladybug' },
  { row: '/customView/:name', hash: 'customView/Frank!Doc' },
  { row: '/websocket-test', hash: 'websocket-test' },
];

export const roles = {
  observer: { username: 'parity-observer', password: 'local-observer-only' },
  dataadmin: { username: 'parity-dataadmin', password: 'local-dataadmin-only' },
  admin: { username: 'parity-admin', password: 'local-admin-only' },
  tester: { username: 'parity-tester', password: 'local-tester-only' },
} as const;

/**
 * Bewuste en geaccordeerde of nog te accorderen verschillen in toegang per rol:
 * `${rol} ${hash}` → reden. Elke afwijking staat ook in docs/pariteitsrapport.md.
 */
export const accessDeviations: Record<string, string> = Object.fromEntries(
  Object.keys(roles).flatMap((role) => [
    [
      `${role} configurations/manage/ParityUpload`,
      'A1: versies lezen volgt de API (iedere rol); upstream vraagt manageConfiguration en browserstate',
    ],
    [
      `${role} customView/Frank!Doc`,
      'A3: custom view laadt op naam; upstream heeft browserstate {view} nodig en weigert een gedeelde link',
    ],
    ...(role === 'tester'
      ? []
      : [
          [
            `${role} test-service-listener`,
            'A2: lijst lezen volgt GET /test-servicelistener (iedere rol); versturen blijft postServiceListener',
          ],
        ]),
  ]),
);
